import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchWorld } from './services/world'
import { fetchSimulation, startSimulation, pauseSimulation, tickSimulation, resetSimulation } from './services/simulation'
import { fetchRisk } from './services/risk'
import { fetchEvents } from './services/events'
import { checkApiHealth } from './services/health'
import { planRoute as requestRoutePlan, reroute as requestReroute, RouteApiError } from './services/routes'
import type { Point, RerouteRequest, RerouteResponse, RiskMap, RouteMetrics, RoutePlanResponse, SimulationState, ThreatEvent, ThreatEventSnapshot, World } from './types'
import DemoScenarioCard from './components/DemoScenarioCard'
import { DEMO_ORIGINAL_PATH, DEMO_REVISED_ROUTE, DEMO_SCENARIO_DESTINATION, DEMO_SCENARIO_SEED, DEMO_THREAT, DEMO_ROUTE_METRICS } from './demoScenario'

const TerrainMap3D = lazy(() => import('./components/TerrainMap3D'))
type LiveContext = { worldSeed: number | null; spiceFieldIndex: number; tick: number | null; x: number | null; y: number | null; water: number | null }

function samePoint(a: Point, b: Point) { return a.x === b.x && a.y === b.y }
function eventTouchesRoute(event: ThreatEvent, path: readonly Point[]) {
  return path.some(point => (point.x - event.x) ** 2 + (point.y - event.y) ** 2 <= 4)
}
function reasonText(result: RerouteResponse) {
  switch (result.reason) {
    case 'safer_event_exposure_route_found': return 'A safer feasible route was found with lower active event exposure.'
    case 'no_feasible_route_with_lower_event_exposure': return 'No safer feasible alternative was found. The original route remains active.'
    case 'insufficient_water_for_any_route': return 'A lower exposure route exists, but the current water reserve cannot reach it. The original route remains active.'
    case 'destination_unreachable': return 'The selected destination is unreachable from the current harvester position.'
    case 'no_active_event_within_relevance_radius': return 'No active event is within 2 cells of the original route.'
  }
}
function routeFromMetrics(metrics: RouteMetrics, response: RerouteResponse): RoutePlanResponse {
  return {
    status: 'success', world_seed: response.world_seed, simulation_tick: response.simulation_tick,
    start: response.start, destination: response.destination, path: metrics.path,
    steps: metrics.steps, terrain_cost: metrics.terrain_cost, risk_penalty: metrics.risk_penalty,
    total_cost: metrics.total_cost, estimated_water: metrics.estimated_water,
    available_water: response.available_water, minimum_required_water: metrics.estimated_water,
    path_risk: [], data_source: response.data_source,
  }
}

export default function App() {
  const [world, setWorld] = useState<World | null>(null)
  const [simulation, setSimulation] = useState<SimulationState | null>(null)
  const [risk, setRisk] = useState<RiskMap | null>(null)
  const [eventSnapshot, setEventSnapshot] = useState<ThreatEventSnapshot | null>(null)
  const [routePlan, setRoutePlan] = useState<RoutePlanResponse | null>(null)
  const [comparisonPath, setComparisonPath] = useState<Point[] | null>(null)
  const [rerouteDecision, setRerouteDecision] = useState<RerouteResponse | null>(null)
  const [triggeringEvents, setTriggeringEvents] = useState<ThreatEvent[]>([])
  const [rerouteError, setRerouteError] = useState<{ kind: 'stale' | 'invalid_destination' | 'error'; message: string } | null>(null)
  const [worldError, setWorldError] = useState('')
  const [simulationError, setSimulationError] = useState('')
  const [riskError, setRiskError] = useState('')
  const [riskLoading, setRiskLoading] = useState(false)
  const [eventsLoading, setEventsLoading] = useState(false)
  const [eventsError, setEventsError] = useState('')
  const [routeError, setRouteError] = useState('')
  const [busy, setBusy] = useState(false)
  const [routeLoading, setRouteLoading] = useState(false)
  const [rerouteLoading, setRerouteLoading] = useState(false)
  const [demoScenarioActive, setDemoScenarioActive] = useState(false)
  const [apiStatus, setApiStatus] = useState<'checking' | 'connected' | 'error' | 'disconnected'>('checking')
  const [cameraResetKey, setCameraResetKey] = useState(0)
  const [locations, setLocations] = useState(true)
  const [showRisk, setShowRisk] = useState(false)
  const [showRoute, setShowRoute] = useState(true)
  const [selectedSpiceField, setSelectedSpiceField] = useState(0)
  const rerouteSequence = useRef(0)
  const apiFailureSeen = useRef(false)
  const apiReachableSeen = useRef(false)
  const requestedSeed = Number(new URLSearchParams(window.location.search).get('seed') ?? 42)
  const seed = Number.isInteger(requestedSeed) ? requestedSeed : 42
  const harvester = simulation?.harvester
  const demoScenarioAvailable = Boolean(
    world?.seed === DEMO_SCENARIO_SEED
    && harvester?.x === 0 && harvester?.y === 0
    && world.spice_fields[1]?.x === DEMO_SCENARIO_DESTINATION.x
    && world.spice_fields[1]?.y === DEMO_SCENARIO_DESTINATION.y,
  )

  const reportApiIssue = useCallback(() => {
    apiFailureSeen.current = true
    setApiStatus('error')
  }, [])
  const reportApiReachable = useCallback(() => {
    apiReachableSeen.current = true
    if (!apiFailureSeen.current) setApiStatus('connected')
  }, [])
  const enterDemoScenario = () => {
    setCameraResetKey(value => value + 1)
    setDemoScenarioActive(true)
  }
  const exitDemoScenario = () => {
    if (demoScenarioActive) setCameraResetKey(value => value + 1)
    setDemoScenarioActive(false)
  }
  const resetDashboard = () => {
    setDemoScenarioActive(false)
    setCameraResetKey(value => value + 1)
    setSelectedSpiceField(0)
    setLocations(true)
    setShowRoute(true)
    setShowRisk(Boolean(risk))
    void perform(resetSimulation, true, true)
  }

  const liveContext = useRef<LiveContext>({ worldSeed: null, spiceFieldIndex: selectedSpiceField, tick: null, x: null, y: null, water: null })
  liveContext.current = {
    worldSeed: world?.seed ?? null, spiceFieldIndex: selectedSpiceField, tick: simulation?.tick ?? null,
    x: harvester?.x ?? null, y: harvester?.y ?? null, water: harvester?.water ?? null,
  }

  useEffect(() => {
    let cancelled = false
    setWorld(null)
    setRisk(null)
    setEventSnapshot(null)
    setRoutePlan(null)
    setComparisonPath(null)
    setRerouteDecision(null)
    setTriggeringEvents([])
    setRerouteError(null)
    setRouteError('')
    setSelectedSpiceField(0)
    setEventsError('')
    setEventsLoading(false)
    setRiskError('')
    setRiskLoading(false)
    setShowRisk(false)
    setWorldError('')
    apiFailureSeen.current = false
    apiReachableSeen.current = false
    setApiStatus('checking')

    checkApiHealth().then(() => {
      if (!cancelled) reportApiReachable()
    }).catch(() => {
      if (!cancelled && !apiReachableSeen.current) setApiStatus('disconnected')
    })

    fetchWorld(seed).then(loadedWorld => {
      if (cancelled) return
      reportApiReachable()
      setWorld(loadedWorld)
      setRiskLoading(true)
      return fetchRisk(loadedWorld.seed).then(loadedRisk => {
        if (!cancelled) { reportApiReachable(); setRisk(loadedRisk); setShowRisk(true) }
      }).catch((error: unknown) => {
        if (!cancelled) { reportApiIssue(); setRiskError(error instanceof Error ? error.message : 'Risk request failed') }
      }).finally(() => { if (!cancelled) setRiskLoading(false) })
    }).catch((error: unknown) => {
      if (!cancelled) { reportApiIssue(); setWorldError(error instanceof Error ? error.message : 'World request failed') }
    })

    fetchSimulation().then(value => {
      if (cancelled) return
      reportApiReachable()
      setSimulation(value)
      setEventsLoading(true)
      fetchEvents().then(snapshot => { if (!cancelled) { reportApiReachable(); setEventSnapshot(snapshot) } })
        .catch((error: unknown) => { if (!cancelled) { reportApiIssue(); setEventsError(error instanceof Error ? error.message : 'Events request failed') } })
        .finally(() => { if (!cancelled) setEventsLoading(false) })
    }).catch((error: unknown) => {
      if (!cancelled) { reportApiIssue(); setSimulationError(error instanceof Error ? error.message : 'Simulation request failed') }
    })
    return () => { cancelled = true; rerouteSequence.current += 1 }
  }, [seed, reportApiIssue, reportApiReachable])

  const refreshEvents = async () => {
    setEventsLoading(true)
    setEventsError('')
    try {
      const snapshot = await fetchEvents()
      reportApiReachable()
      setEventSnapshot(snapshot)
      return snapshot
    } catch (error) {
      reportApiIssue()
      setEventsError(error instanceof Error ? error.message : 'Events request failed')
      return null
    } finally { setEventsLoading(false) }
  }

  const clearRerouteState = () => {
    rerouteSequence.current += 1
    setComparisonPath(null)
    setRerouteDecision(null)
    setTriggeringEvents([])
    setRerouteError(null)
    setRerouteLoading(false)
  }

  const perform = async (action: () => Promise<SimulationState>, refreshEventFeed = false, resetRoute = false) => {
    setBusy(true)
    setSimulationError('')
    if (resetRoute) { setDemoScenarioActive(false); clearRerouteState(); setRoutePlan(null); setRouteError('') }
    try {
      const nextState = await action()
      reportApiReachable()
      setSimulation(nextState)
      if (refreshEventFeed) await refreshEvents()
      return true
    } catch (error) {
      reportApiIssue()
      setSimulationError(error instanceof Error ? error.message : 'Simulation action failed')
      return false
    } finally { setBusy(false) }
  }

  const handleTick = async () => {
    setBusy(true)
    setSimulationError('')
    setRerouteError(null)
    const previousSnapshot = eventSnapshot
    const originalRoute = routePlan
    const knownEventIds = new Set(previousSnapshot && previousSnapshot.world_seed === world?.seed
      ? previousSnapshot.active_events.map(event => event.id)
      : [])
    const requestSequence = ++rerouteSequence.current
    let rerouteContext: RerouteRequest | null = null
    try {
      const nextSimulation = await tickSimulation()
      reportApiReachable()
      setSimulation(nextSimulation)
      const snapshot = await refreshEvents()
      if (!world || !originalRoute || originalRoute.status !== 'success' || !snapshot || snapshot.world_seed !== world.seed || nextSimulation.world.seed !== world.seed) return
      if (originalRoute.start.x !== nextSimulation.harvester.x || originalRoute.start.y !== nextSimulation.harvester.y || originalRoute.available_water !== nextSimulation.harvester.water) return
      const destination = world.spice_fields[selectedSpiceField]
      if (!destination || !samePoint(destination, originalRoute.destination)) return

      const newRelevantEvents = snapshot.active_events.filter(event => !knownEventIds.has(event.id) && event.world_seed === world.seed && eventTouchesRoute(event, originalRoute.path))
      if (newRelevantEvents.length === 0) return
      const request = {
        spice_field_index: selectedSpiceField,
        destination,
        world_seed: nextSimulation.world.seed,
        simulation_tick: nextSimulation.tick,
        start: { x: nextSimulation.harvester.x, y: nextSimulation.harvester.y },
        available_water: nextSimulation.harvester.water,
        original_path: originalRoute.path,
      }
      rerouteContext = request
      setRerouteLoading(true)
      const result = await requestReroute(request)
      reportApiReachable()
      const current = liveContext.current
      const stillCurrent = rerouteSequence.current === requestSequence
        && current.worldSeed === request.world_seed
        && current.spiceFieldIndex === request.spice_field_index
        && current.tick === request.simulation_tick
        && current.x === request.start.x && current.y === request.start.y
        && current.water === request.available_water
        && samePoint(result.destination, request.destination)
        && samePoint(result.start, request.start) && result.available_water === request.available_water
        && result.world_seed === request.world_seed && result.simulation_tick === request.simulation_tick
      if (!stillCurrent) return
      setRerouteDecision(result)
      setTriggeringEvents(snapshot.active_events.filter(event => result.triggering_event_ids.includes(event.id)))
      setRerouteError(null)
      if (result.outcome === 'rerouted' && result.revised_route) {
        setComparisonPath(result.original_route.path)
        setRoutePlan(routeFromMetrics(result.revised_route, result))
      } else {
        setComparisonPath(null)
        // The original route remains active for all non-rerouted outcomes.
      }
    } catch (error) {
      if (!rerouteContext) {
        reportApiIssue()
        setSimulationError(error instanceof Error ? error.message : 'Simulation tick failed')
        return
      }
      const current = liveContext.current
      if (rerouteSequence.current !== requestSequence) return
      if (rerouteContext && (current.worldSeed !== rerouteContext.world_seed || current.spiceFieldIndex !== rerouteContext.spice_field_index || current.tick !== rerouteContext.simulation_tick || current.x !== rerouteContext.start.x || current.y !== rerouteContext.start.y || current.water !== rerouteContext.available_water)) return
      if (error instanceof RouteApiError && error.status === 409) {
        setRerouteError({ kind: 'stale', message: 'The simulation or harvester snapshot changed before rerouting completed. The current route was kept.' })
      } else if (error instanceof RouteApiError && error.reason === 'invalid_destination') {
        setRerouteError({ kind: 'invalid_destination', message: 'The selected spice field no longer matches this world. Select a destination and plan again.' })
      } else {
        reportApiIssue()
        setRerouteError({ kind: 'error', message: error instanceof Error ? error.message : 'Route rerouting failed.' })
      }
    } finally {
      if (rerouteSequence.current === requestSequence) setRerouteLoading(false)
      setBusy(false)
    }
  }

  const planCurrentRoute = useCallback(async () => {
    if (!world || !harvester || !world.spice_fields[selectedSpiceField]) return
    clearRerouteState()
    setRouteLoading(true)
    setRouteError('')
    setRoutePlan(null)
    try {
      const planned = await requestRoutePlan({ spice_field_index: selectedSpiceField })
      reportApiReachable()
      const destination = world.spice_fields[selectedSpiceField]
      if (planned.world_seed !== world.seed) throw new Error(`Route API returned world seed ${planned.world_seed}; displayed world uses seed ${world.seed}.`)
      if (!samePoint(planned.destination, destination)) throw new Error('Route API destination does not match the selected spice field.')
      const current = liveContext.current
      if (current.worldSeed !== planned.world_seed || current.spiceFieldIndex !== selectedSpiceField || current.tick !== planned.simulation_tick || current.x !== planned.start.x || current.y !== planned.start.y || current.water !== planned.available_water) return
      setRoutePlan(planned)
    } catch (error) {
      reportApiIssue()
      setRouteError(error instanceof Error ? error.message : 'Route planning failed')
    } finally { setRouteLoading(false) }
  }, [world, harvester?.x, harvester?.y, harvester?.water, selectedSpiceField])

  useEffect(() => {
    if (!routePlan || !world || !harvester) return
    const destination = world.spice_fields[selectedSpiceField]
    if (!destination || routePlan.world_seed !== world.seed || routePlan.start.x !== harvester.x || routePlan.start.y !== harvester.y || routePlan.available_water !== harvester.water || routePlan.destination.x !== destination.x || routePlan.destination.y !== destination.y) {
      void planCurrentRoute()
    }
  }, [routePlan, world, harvester?.x, harvester?.y, harvester?.water, selectedSpiceField, planCurrentRoute])

  const eventsMatchWorld = Boolean(world && eventSnapshot && eventSnapshot.world_seed === world.seed)
  const visibleEvents: ThreatEvent[] = useMemo(() => eventsMatchWorld && eventSnapshot ? [
    ...eventSnapshot.active_events,
    ...eventSnapshot.historical_events.slice(-5).reverse(),
  ] : [], [eventSnapshot, eventsMatchWorld])
  const mapEvents = useMemo(() => demoScenarioActive ? [...visibleEvents, DEMO_THREAT] : visibleEvents, [demoScenarioActive, visibleEvents])
  const displayedRoute = demoScenarioActive ? DEMO_REVISED_ROUTE : routePlan
  const displayedComparisonPath = demoScenarioActive ? DEMO_ORIGINAL_PATH : comparisonPath

  return <main className="dashboard">
    <header className="topbar"><div className="brand"><span className="brand-mark">▲</span><h1>Arrakis<span>OS</span></h1></div><div className="brand-copy"><strong>DESERT OPERATIONS DASHBOARD</strong><span>Environmental intelligence · Resource operations</span></div><div className="top-status"><span className="sector">ARRAKIS · SECTOR 07</span><span className={`online api-${apiStatus}`} title={apiStatus === 'checking' ? 'Checking the backend health endpoint.' : apiStatus === 'connected' ? 'The backend health endpoint responded successfully.' : apiStatus === 'error' ? 'A backend request failed; see the affected panel for details.' : 'The backend health endpoint did not respond successfully.'}>● API {apiStatus === 'checking' ? 'CHECKING' : apiStatus === 'connected' ? 'CONNECTED' : apiStatus === 'error' ? 'ERROR' : 'DISCONNECTED'}</span><span className="tick">TICK {simulation?.tick ?? '—'}</span></div></header>
    <div className="workspace">
      <aside className="left-column">
        <section className="card mission"><h2><b>◎</b> Mission status</h2><dl><div><dt>Mission</dt><dd>Desert survey</dd></div><div><dt>Harvester</dt><dd className="gold">{harvester ? `H-01 · (${harvester.x}, ${harvester.y})` : 'Loading state'}</dd></div><div><dt>Status</dt><dd><span className={`status-pill ${simulation?.status ?? ''}`}>{simulation?.status ?? 'Loading'}</span></dd></div><div><dt>Simulation time</dt><dd>Tick {simulation?.tick ?? '—'}</dd></div></dl><div className="control-buttons"><button disabled={busy || !simulation} onClick={() => void perform(startSimulation)}>Start</button><button disabled={busy || !simulation} onClick={() => void perform(pauseSimulation)}>Pause</button><button disabled={busy || !simulation} onClick={() => void handleTick()}>Advance tick</button><button disabled={busy || !simulation} onClick={resetDashboard}>Reset demo</button></div><small className="simulation-note">Start/Pause change status only. Advance tick is manual; ticks update time/events but do not move the harvester or consume water.</small>{busy && <small>Updating…</small>}{simulationError && <p className="error-message" role="alert">{simulationError}</p>}</section>
        <section className="card water-card"><h2><b>♧</b> Water budget</h2>{harvester ? <><div className="water-number">{harvester.water}<small> / {harvester.max_water}</small></div><div className="water-bar"><i style={{ width: `${Math.max(0, Math.min(100, harvester.water / harvester.max_water * 100))}%` }}/></div><p className="muted">Current harvester reserve</p></> : <p className="muted">Waiting for simulation state…</p>}</section>
      </aside>
      <section className="card map-card"><div className="map-heading"><div><h2>⌖ Desert terrain</h2><span>Seeded shaded relief · 40 × 40 simulation coordinates</span></div><div className="layer-control"><label><input type="checkbox" checked disabled/> Terrain</label><label><input type="checkbox" checked={locations} onChange={event => setLocations(event.target.checked)}/> Locations</label><label className={risk ? '' : 'unavailable'} title={riskError || undefined}><input type="checkbox" checked={showRisk && Boolean(risk)} disabled={!risk} onChange={event => setShowRisk(event.target.checked)}/> Risk heatmap</label><label className={displayedRoute?.status === 'success' ? '' : 'unavailable'}><input type="checkbox" checked={showRoute && displayedRoute?.status === 'success'} disabled={displayedRoute?.status !== 'success'} onChange={event => setShowRoute(event.target.checked)}/>{demoScenarioActive ? 'Demo routes' : 'Planned route'}</label></div></div>
        {worldError ? <div className="map-message error-message">World unavailable: {worldError}</div> : world ? <div className="map-viewport"><Suspense fallback={<div className="map-message">Loading 3D terrain…</div>}><TerrainMap3D world={world} harvester={harvester} showLocations={locations} riskProbability={risk?.risk_probability} showRisk={showRisk} threatEvents={mapEvents} plannedRoute={displayedRoute} comparisonPath={displayedComparisonPath} showRoute={showRoute} cameraResetKey={cameraResetKey}/></Suspense></div> : <div className="map-message">Generating desert terrain…</div>}
        {displayedComparisonPath && <div className="route-comparison-legend"><span><i className="route-swatch-original"/>Original route</span><span><i className="route-swatch-active"/>{demoScenarioActive ? 'Preconfigured safer route' : 'Active safer route'}</span>{demoScenarioActive && <strong className="demo-map-badge">PRECONFIGURED DEMO SCENARIO</strong>}</div>}
        {risk && <div className="risk-data-strip"><strong>SIMULATED RISK DATA</strong><span>Seed {risk.seed} · model probabilities, not measured threat levels</span></div>}
        {!risk && (riskLoading || riskError) && <p className={`risk-fetch-state ${riskError ? 'error-message' : ''}`} role={riskError ? 'alert' : 'status'}>{riskError ? `Risk layer unavailable: ${riskError}` : 'Loading simulated risk layer…'}</p>}
        <div className="map-legend"><span><i className="legend-sand"/>Sand</span><span><i className="legend-dune"/>Dune</span><span><i className="legend-rock"/>Rock</span><span><b className="legend-spice">S</b>Spice field</span><span><b className="legend-settlement">⌂</b>Settlement</span><span><b className="legend-water">W</b>Water station</span><span><b className="legend-harvester">H</b>Harvester</span>{risk && <span className="risk-legend"><i className="risk-gradient"/><span>Risk: low 0–0.33 · medium 0.34–0.66 · high 0.67–1.00</span></span>}</div>
      </section>
      <aside className="right-column">
          <section className="card route-card"><h2><b>↗</b> Route planning</h2><span className="simulated-badge">LIVE BACKEND A* · SYNTHETIC RISK COST</span>{demoScenarioActive && <p className="demo-live-route-note">Live A* metrics below remain backend results. The map shows the separate preconfigured demo routes until you exit.</p>}<label className="route-destination">Spice field<select value={selectedSpiceField} disabled={!world || world.spice_fields.length === 0 || routeLoading} onChange={event => { exitDemoScenario(); rerouteSequence.current += 1; setRerouteLoading(false); setSelectedSpiceField(Number(event.target.value)); setRoutePlan(null); setRouteError(''); setComparisonPath(null); setRerouteDecision(null); setTriggeringEvents([]); setRerouteError(null) }}>{world?.spice_fields.map((point, index) => <option key={`${point.x}-${point.y}-${index}`} value={index}>Field {String(index + 1).padStart(2, '0')} · ({point.x}, {point.y})</option>)}</select></label>
          <button className="route-plan-button" type="button" disabled={!world || !simulation || !world.spice_fields.length || routeLoading || rerouteLoading || busy} onClick={() => { exitDemoScenario(); void planCurrentRoute() }}>{routeLoading ? 'Planning route…' : routePlan ? 'Refresh route' : 'Plan route'}</button>
          {routeLoading && <p className="muted" role="status">Calculating a route from the current harvester position and water reserve…</p>}{rerouteLoading && <p className="muted" role="status">Evaluating the route against newly active simulated events…</p>}
          {routeError && <p className="error-message" role="alert">Route unavailable: {routeError}</p>}{rerouteError && <p className={`reroute-notice ${rerouteError.kind}`} role="alert">{rerouteError.message}</p>}
          {!world?.spice_fields.length && <p className="muted">No spice fields are available in this generated world.</p>}{!routePlan && !routeLoading && !routeError && <p className="muted">Select a generated spice field and plan a route from the current harvester state.</p>}
          {routePlan?.status === 'success' && <><div className={`route-status ${comparisonPath ? 'rerouted' : 'success'}`}>{comparisonPath ? `Safer route active · ${routePlan.steps} steps` : `Route found · ${routePlan.steps} steps`}</div><dl className="route-metrics"><div><dt>Terrain cost</dt><dd>{routePlan.terrain_cost.toFixed(2)}</dd></div><div><dt>Risk penalty</dt><dd>{routePlan.risk_penalty.toFixed(2)}</dd></div><div><dt>Total route cost</dt><dd>{routePlan.total_cost.toFixed(2)}</dd></div><div><dt>Water estimate</dt><dd>{routePlan.estimated_water} / {routePlan.available_water} units</dd></div></dl>{!comparisonPath && routePlan.path_risk.length > 0 && <div className="route-risk-info"><strong>SIMULATED RISK DATA</strong><span>Mean {(routePlan.path_risk.reduce((sum, item) => sum + item.probability, 0) / routePlan.path_risk.length * 100).toFixed(1)}% · peak {(Math.max(...routePlan.path_risk.map(item => item.probability)) * 100).toFixed(1)}% across {routePlan.path_risk.length} path cells</span></div>}</>}
          {routePlan?.status === 'insufficient_water' && <div className="route-status insufficient">Insufficient water · shortest traversable route needs {routePlan.minimum_required_water ?? 'more'} units; {routePlan.available_water} available.</div>}{routePlan?.status === 'unreachable' && <div className="route-status unreachable">Unreachable · no traversable path connects the harvester and selected spice field.</div>}
        </section>
        <DemoScenarioCard active={demoScenarioActive} available={demoScenarioAvailable} metrics={DEMO_ROUTE_METRICS} onRun={enterDemoScenario} onExit={exitDemoScenario}/>{!demoScenarioActive && <section className={`card decision-card ${rerouteDecision?.outcome === 'rerouted' ? 'decision-success' : rerouteDecision ? 'decision-failure' : ''}`}><h2><b>ⓘ</b> Decision explanation</h2>
          {!rerouteDecision && !rerouteError && <><p>No event-based route decision is available yet.</p><small>A new event within 2 cells of the active route triggers a reroute check after an explicit tick.</small></>}
          {rerouteDecision && <><div className={`decision-outcome ${rerouteDecision.outcome}`}>{reasonText(rerouteDecision)}</div>{triggeringEvents.length > 0 && <div className="triggering-events"><strong>TRIGGERING SIMULATED EVENTS</strong>{triggeringEvents.map(event => <span key={event.id}>{event.severity.toUpperCase()} · ({event.x}, {event.y}) · tick {event.detected_tick}</span>)}</div>}
            <div className="comparison-table"><div className="comparison-heading"><span>Metric</span><span>Original</span><span>Revised</span></div>{(['steps', 'terrain_cost', 'risk_penalty', 'total_cost', 'estimated_water', 'event_exposure'] as const).map(metric => <div className="comparison-row" key={metric}><span>{metric === 'steps' ? 'Steps' : metric === 'terrain_cost' ? 'Terrain cost' : metric === 'risk_penalty' ? 'Risk penalty' : metric === 'total_cost' ? 'Total cost' : metric === 'estimated_water' ? 'Estimated water' : 'Event exposure'}</span><strong>{rerouteDecision.original_route[metric].toFixed(metric === 'steps' || metric === 'estimated_water' || metric === 'event_exposure' ? 0 : 2)}</strong><strong>{rerouteDecision.revised_route ? rerouteDecision.revised_route[metric].toFixed(metric === 'steps' || metric === 'estimated_water' || metric === 'event_exposure' ? 0 : 2) : '—'}</strong></div>)}</div>
            <small>Event exposure counts route cells within 2 logical cells of active simulated event markers. It is separate from synthetic ML risk.</small>
          </>}
          {rerouteError && !rerouteDecision && <p className={`reroute-notice ${rerouteError.kind}`} role="alert">{rerouteError.message}</p>}
        </section>}
        <section className="card unavailable-card"><h2><b>∿</b> Environmental risk</h2>{risk ? <><span className="simulated-badge">SIMULATED RISK DATA</span><p>Per-cell probabilities are available for world seed {risk.seed}.</p><small>Synthetic demonstration output, not a real sensor reading or validated threat prediction.</small></> : <><div className="risk-empty">{riskLoading ? 'Loading synthetic risk data…' : riskError ? 'Risk API unavailable' : 'No prediction data'}</div><p>{riskError || 'Risk values are not available for this world.'}</p><small>This panel does not infer risk from terrain.</small></>}</section>
        <section className="card alerts-card"><h2><b>!</b> Environmental alerts</h2><span className="simulated-badge">SIMULATED EVENT FEED</span>{eventsError ? <p className="error-message" role="alert">Threat events unavailable: {eventsError}</p> : eventsLoading || !world || (!simulation && !simulationError) ? <p className="muted" role="status">Loading simulated event feed...</p> : !eventSnapshot && simulationError ? <p className="error-message">Simulation state unavailable; event feed not loaded.</p> : eventSnapshot && world && !eventsMatchWorld ? <p className="error-message" role="status">Event feed is for world seed {eventSnapshot.world_seed}; displayed terrain uses seed {world.seed}. Markers are hidden to preserve coordinate alignment.</p> : !eventSnapshot || visibleEvents.length === 0 ? <p className="muted">No simulated threat events at tick {eventSnapshot?.current_tick ?? simulation?.tick ?? 0}.</p> : <div className="alerts-list">{visibleEvents.map(event => <article className={`threat-alert ${event.severity} ${event.status}`} key={event.id}><div className="alert-heading"><strong>{event.severity.toUpperCase()}</strong><span>{event.data_source === 'preconfigured_demo_scenario' ? 'PRECONFIGURED DEMO SCENARIO' : event.status.toUpperCase()}</span></div><dl><div><dt>Location</dt><dd>({event.x}, {event.y})</dd></div><div><dt>Detected tick</dt><dd>{event.detected_tick}</dd></div>{event.resolved_tick !== null && <div><dt>Resolved tick</dt><dd>{event.resolved_tick}</dd></div>}</dl></article>)}</div>}<small className="alerts-disclaimer">Synthetic simulation events, not real sandworm detections.</small></section>
      </aside>
    </div><footer>ARRAKIS PULSE <span>·</span> WORLD SEED {world?.seed ?? '—'} <span>·</span> SIMULATION {simulation?.status?.toUpperCase() ?? 'LOADING'}</footer>
  </main>
}
