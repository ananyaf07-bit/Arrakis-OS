import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react'
import { fetchWorld } from './services/world'
import { fetchSimulation, startSimulation, pauseSimulation, tickSimulation, resetSimulation } from './services/simulation'
import { fetchRisk } from './services/risk'
import { fetchEvents } from './services/events'
import { planRoute as requestRoutePlan } from './services/routes'
import type { RiskMap, RoutePlanResponse, SimulationState, ThreatEvent, ThreatEventSnapshot, World } from './types'

const TerrainMap3D = lazy(() => import('./components/TerrainMap3D'))

export default function App() {
  const [world, setWorld] = useState<World | null>(null)
  const [simulation, setSimulation] = useState<SimulationState | null>(null)
  const [risk, setRisk] = useState<RiskMap | null>(null)
  const [eventSnapshot, setEventSnapshot] = useState<ThreatEventSnapshot | null>(null)
  const [routePlan, setRoutePlan] = useState<RoutePlanResponse | null>(null)
  const [worldError, setWorldError] = useState('')
  const [simulationError, setSimulationError] = useState('')
  const [riskError, setRiskError] = useState('')
  const [riskLoading, setRiskLoading] = useState(false)
  const [eventsLoading, setEventsLoading] = useState(false)
  const [eventsError, setEventsError] = useState('')
  const [routeError, setRouteError] = useState('')
  const [busy, setBusy] = useState(false)
  const [routeLoading, setRouteLoading] = useState(false)
  const [locations, setLocations] = useState(true)
  const [showRisk, setShowRisk] = useState(false)
  const [showRoute, setShowRoute] = useState(true)
  const [selectedSpiceField, setSelectedSpiceField] = useState(0)
  const requestedSeed = Number(new URLSearchParams(window.location.search).get('seed') ?? 42)
  const seed = Number.isInteger(requestedSeed) ? requestedSeed : 42

  useEffect(() => {
    let cancelled = false
    setWorld(null)
    setRisk(null)
    setEventSnapshot(null)
    setRoutePlan(null)
    setRouteError('')
    setSelectedSpiceField(0)
    setEventsError('')
    setEventsLoading(false)
    setRiskError('')
    setRiskLoading(false)
    setShowRisk(false)
    setWorldError('')

    fetchWorld(seed).then(loadedWorld => {
      if (cancelled) return
      setWorld(loadedWorld)
      setRiskLoading(true)
      return fetchRisk(loadedWorld.seed).then(loadedRisk => {
        if (!cancelled) {
          setRisk(loadedRisk)
          setShowRisk(true)
        }
      }).catch((error: unknown) => {
        if (!cancelled) setRiskError(error instanceof Error ? error.message : 'Risk request failed')
      }).finally(() => {
        if (!cancelled) setRiskLoading(false)
      })
    }).catch((error: unknown) => {
      if (!cancelled) setWorldError(error instanceof Error ? error.message : 'World request failed')
    })

    fetchSimulation().then(value => {
      if (cancelled) return
      setSimulation(value)
      setEventsLoading(true)
      fetchEvents().then(snapshot => {
        if (!cancelled) setEventSnapshot(snapshot)
      }).catch((error: unknown) => {
        if (!cancelled) setEventsError(error instanceof Error ? error.message : 'Events request failed')
      }).finally(() => {
        if (!cancelled) setEventsLoading(false)
      })
    }).catch((error: unknown) => {
      if (!cancelled) setSimulationError(error instanceof Error ? error.message : 'Simulation request failed')
    })
    return () => { cancelled = true }
  }, [seed])

  const refreshEvents = async () => {
    setEventsLoading(true)
    setEventsError('')
    setEventSnapshot(null)
    try { setEventSnapshot(await fetchEvents()) }
    catch (error) { setEventsError(error instanceof Error ? error.message : 'Events request failed') }
    finally { setEventsLoading(false) }
  }
  const perform = async (action: () => Promise<SimulationState>, refreshEventFeed = false) => {
    setBusy(true)
    setSimulationError('')
    try {
      setSimulation(await action())
      if (refreshEventFeed) await refreshEvents()
      return true
    } catch (error) {
      setSimulationError(error instanceof Error ? error.message : 'Simulation action failed')
      return false
    } finally {
      setBusy(false)
    }
  }
  const harvester = simulation?.harvester
  const planCurrentRoute = useCallback(async () => {
    if (!world || !harvester || !world.spice_fields[selectedSpiceField]) return
    setRouteLoading(true)
    setRouteError('')
    setRoutePlan(null)
    try {
      const planned = await requestRoutePlan({ spice_field_index: selectedSpiceField })
      const destination = world.spice_fields[selectedSpiceField]
      if (planned.world_seed !== world.seed) {
        throw new Error(`Route API returned world seed ${planned.world_seed}; displayed world uses seed ${world.seed}.`)
      }
      if (planned.destination.x !== destination.x || planned.destination.y !== destination.y) {
        throw new Error('Route API destination does not match the selected spice field.')
      }
      setRoutePlan(planned)
    } catch (error) {
      setRouteError(error instanceof Error ? error.message : 'Route planning failed')
    } finally {
      setRouteLoading(false)
    }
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

  return <main className="dashboard">
    <header className="topbar"><div className="brand"><span className="brand-mark">▲</span><h1>Arrakis<span>OS</span></h1></div><div className="brand-copy"><strong>DESERT OPERATIONS DASHBOARD</strong><span>Environmental intelligence · Resource operations</span></div><div className="top-status"><span className="sector">ARRAKIS · SECTOR 07</span><span className="online">● API {simulation ? 'CONNECTED' : 'CHECKING'}</span><span className="tick">TICK {simulation?.tick ?? '—'}</span></div></header>
    <div className="workspace">
      <aside className="left-column">
        <section className="card mission"><h2><b>◎</b> Mission status</h2><dl><div><dt>Mission</dt><dd>Desert survey</dd></div><div><dt>Harvester</dt><dd className="gold">{harvester ? `H-01 · (${harvester.x}, ${harvester.y})` : 'Loading state'}</dd></div><div><dt>Status</dt><dd><span className={`status-pill ${simulation?.status ?? ''}`}>{simulation?.status ?? 'Loading'}</span></dd></div><div><dt>Simulation time</dt><dd>Tick {simulation?.tick ?? '—'}</dd></div></dl><div className="control-buttons"><button disabled={busy || !simulation} onClick={() => void perform(startSimulation)}>Start</button><button disabled={busy || !simulation} onClick={() => void perform(pauseSimulation)}>Pause</button><button disabled={busy || !simulation} onClick={() => void perform(tickSimulation, true)}>Advance tick</button><button disabled={busy || !simulation} onClick={() => void perform(resetSimulation, true)}>Reset</button></div>{busy && <small>Updating…</small>}{simulationError && <p className="error-message" role="alert">{simulationError}</p>}</section>
        <section className="card water-card"><h2><b>♧</b> Water budget</h2>{harvester ? <><div className="water-number">{harvester.water}<small> / {harvester.max_water}</small></div><div className="water-bar"><i style={{ width: `${Math.max(0, Math.min(100, harvester.water / harvester.max_water * 100))}%` }}/></div><p className="muted">Current harvester reserve</p></> : <p className="muted">Waiting for simulation state…</p>}</section>
      </aside>
      <section className="card map-card"><div className="map-heading"><div><h2>⌖ Desert terrain</h2><span>Seeded shaded relief · 40 × 40 simulation coordinates</span></div><div className="layer-control"><label><input type="checkbox" checked disabled/> Terrain</label><label><input type="checkbox" checked={locations} onChange={event => setLocations(event.target.checked)}/> Locations</label><label className={risk ? '' : 'unavailable'} title={riskError || undefined}><input type="checkbox" checked={showRisk && Boolean(risk)} disabled={!risk} onChange={event => setShowRisk(event.target.checked)}/> Risk heatmap</label><label className={routePlan?.status === 'success' ? '' : 'unavailable'}><input type="checkbox" checked={showRoute && routePlan?.status === 'success'} disabled={routePlan?.status !== 'success'} onChange={event => setShowRoute(event.target.checked)}/> Planned route</label></div></div>
        {worldError ? <div className="map-message error-message">World unavailable: {worldError}</div> : world ? <div className="map-viewport"><Suspense fallback={<div className="map-message">Loading 3D terrain…</div>}><TerrainMap3D world={world} harvester={harvester} showLocations={locations} riskProbability={risk?.risk_probability} showRisk={showRisk} threatEvents={visibleEvents} plannedRoute={routePlan} showRoute={showRoute}/></Suspense></div> : <div className="map-message">Generating desert terrain…</div>}
        {risk && <div className="risk-data-strip"><strong>SIMULATED RISK DATA</strong><span>Seed {risk.seed} · model probabilities, not measured threat levels</span></div>}
        {!risk && (riskLoading || riskError) && <p className={`risk-fetch-state ${riskError ? 'error-message' : ''}`} role={riskError ? 'alert' : 'status'}>{riskError ? `Risk layer unavailable: ${riskError}` : 'Loading simulated risk layer…'}</p>}
        <div className="map-legend"><span><i className="legend-sand"/>Sand</span><span><i className="legend-dune"/>Dune</span><span><i className="legend-rock"/>Rock</span><span><b className="legend-spice">S</b>Spice field</span><span><b className="legend-settlement">⌂</b>Settlement</span><span><b className="legend-water">W</b>Water station</span><span><b className="legend-harvester">H</b>Harvester</span>{risk && <span className="risk-legend"><i className="risk-gradient"/><span>Risk: low 0–0.33 · medium 0.34–0.66 · high 0.67–1.00</span></span>}</div>
      </section>
      <aside className="right-column"><section className="card route-card"><h2><b>↗</b> Route planning</h2><span className="simulated-badge">A* · SIMULATED RISK COST</span><label className="route-destination">Spice field<select value={selectedSpiceField} disabled={!world || world.spice_fields.length === 0 || routeLoading} onChange={event => { setSelectedSpiceField(Number(event.target.value)); setRoutePlan(null); setRouteError('') }}>{world?.spice_fields.map((point, index) => <option key={`${point.x}-${point.y}-${index}`} value={index}>Field {String(index + 1).padStart(2, '0')} · ({point.x}, {point.y})</option>)}</select></label><button className="route-plan-button" type="button" disabled={!world || !simulation || !world.spice_fields.length || routeLoading} onClick={() => void planCurrentRoute()}>{routeLoading ? 'Planning route…' : routePlan ? 'Refresh route' : 'Plan route'}</button>{routeLoading && <p className="muted" role="status">Calculating a route from the current harvester position and water reserve…</p>}{routeError && <p className="error-message" role="alert">Route unavailable: {routeError}</p>}{!world?.spice_fields.length && <p className="muted">No spice fields are available in this generated world.</p>}{!routePlan && !routeLoading && !routeError && <p className="muted">Select a generated spice field and plan a route from the current harvester state.</p>}{routePlan?.status === 'success' && <><div className="route-status success">Route found · {routePlan.steps} steps</div><dl className="route-metrics"><div><dt>Terrain cost</dt><dd>{routePlan.terrain_cost.toFixed(2)}</dd></div><div><dt>Risk penalty</dt><dd>{routePlan.risk_penalty.toFixed(2)}</dd></div><div><dt>Total route cost</dt><dd>{routePlan.total_cost.toFixed(2)}</dd></div><div><dt>Water estimate</dt><dd>{routePlan.estimated_water} / {routePlan.available_water} units</dd></div></dl><div className="route-risk-info"><strong>SIMULATED RISK DATA</strong><span>{routePlan.path_risk.length ? `Mean ${(routePlan.path_risk.reduce((sum, item) => sum + item.probability, 0) / routePlan.path_risk.length * 100).toFixed(1)}% · peak ${(Math.max(...routePlan.path_risk.map(item => item.probability)) * 100).toFixed(1)}% across ${routePlan.path_risk.length} path cells` : 'No path risk samples returned.'}</span></div></>}{routePlan?.status === 'insufficient_water' && <div className="route-status insufficient">Insufficient water · shortest traversable route needs {routePlan.minimum_required_water ?? 'more'} units; {routePlan.available_water} available.</div>}{routePlan?.status === 'unreachable' && <div className="route-status unreachable">Unreachable · no traversable path connects the harvester and selected spice field.</div>}</section><section className="card unavailable-card"><h2><b>ⓘ</b> Decision explanation</h2><p>No route decision explanation is available yet.</p><small>Route metrics are shown above; narrative explanations are not returned by the API.</small></section><section className="card unavailable-card"><h2><b>∿</b> Environmental risk</h2>{risk ? <><span className="simulated-badge">SIMULATED RISK DATA</span><p>Per-cell probabilities are available for world seed {risk.seed}.</p><small>Synthetic demonstration output, not a real sensor reading or validated threat prediction.</small></> : <><div className="risk-empty">{riskLoading ? 'Loading synthetic risk data…' : riskError ? 'Risk API unavailable' : 'No prediction data'}</div><p>{riskError || 'Risk values are not available for this world.'}</p><small>This panel does not infer risk from terrain.</small></>}</section><section className="card alerts-card"><h2><b>!</b> Environmental alerts</h2><span className="simulated-badge">SIMULATED EVENT FEED</span>{eventsError ? <p className="error-message" role="alert">Threat events unavailable: {eventsError}</p> : eventsLoading || !world || (!simulation && !simulationError) ? <p className="muted" role="status">Loading simulated event feed...</p> : !eventSnapshot && simulationError ? <p className="error-message">Simulation state unavailable; event feed not loaded.</p> : eventSnapshot && world && !eventsMatchWorld ? <p className="error-message" role="status">Event feed is for world seed {eventSnapshot.world_seed}; displayed terrain uses seed {world.seed}. Markers are hidden to preserve coordinate alignment.</p> : !eventSnapshot || visibleEvents.length === 0 ? <p className="muted">No simulated threat events at tick {eventSnapshot?.current_tick ?? simulation?.tick ?? 0}.</p> : <div className="alerts-list">{visibleEvents.map(event => <article className={`threat-alert ${event.severity} ${event.status}`} key={event.id}><div className="alert-heading"><strong>{event.severity.toUpperCase()}</strong><span>{event.status.toUpperCase()}</span></div><dl><div><dt>Location</dt><dd>({event.x}, {event.y})</dd></div><div><dt>Detected tick</dt><dd>{event.detected_tick}</dd></div>{event.resolved_tick !== null && <div><dt>Resolved tick</dt><dd>{event.resolved_tick}</dd></div>}</dl></article>)}</div>}<small className="alerts-disclaimer">Synthetic simulation events, not real sandworm detections.</small></section></aside>
    </div><footer>ARRAKIS PULSE <span>·</span> WORLD SEED {world?.seed ?? '—'} <span>·</span> SIMULATION {simulation?.status?.toUpperCase() ?? 'LOADING'}</footer>
  </main>
}
