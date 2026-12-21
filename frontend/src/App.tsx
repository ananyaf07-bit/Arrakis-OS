import { useEffect, useState } from 'react'
import MapCanvas from './components/MapCanvas'
import { fetchWorld } from './services/world'
import { fetchSimulation, startSimulation, pauseSimulation, tickSimulation, resetSimulation } from './services/simulation'
import type { SimulationState, World } from './types'

export default function App() {
  const [world, setWorld] = useState<World | null>(null)
  const [simulation, setSimulation] = useState<SimulationState | null>(null)
  const [worldError, setWorldError] = useState('')
  const [simulationError, setSimulationError] = useState('')
  const [busy, setBusy] = useState(false)
  const requestedSeed = Number(new URLSearchParams(window.location.search).get('seed') ?? 42)
  const seed = Number.isInteger(requestedSeed) ? requestedSeed : 42

  useEffect(() => {
    fetchWorld(seed).then(setWorld).catch((error: unknown) => setWorldError(error instanceof Error ? error.message : 'Unknown error'))
    fetchSimulation().then(setSimulation).catch((error: unknown) => setSimulationError(error instanceof Error ? error.message : 'Unknown error'))
  }, [seed])

  const perform = async (action: () => Promise<SimulationState>) => {
    setBusy(true); setSimulationError('')
    try { setSimulation(await action()) }
    catch (error) { setSimulationError(error instanceof Error ? error.message : 'Simulation action failed') }
    finally { setBusy(false) }
  }

  return <main className="shell"><header><div className="eyebrow">DUNESDAY HACKATHON · TRACK 02</div><h1>Arrakis<span>OS</span></h1><p>Environmental intelligence for a living desert.</p></header>
    <section className="map-panel"><div className="panel-heading"><div><div className="eyebrow">SIMULATION / SURFACE SCAN</div><h2>Desert world</h2></div><div className="seed">{world ? `SEED ${world.seed}` : 'INITIALIZING'}</div></div>
      {worldError ? <div className="state error"><strong>Could not reach the world API.</strong><span>{worldError}</span></div> : world ? <MapCanvas world={world} harvester={simulation?.harvester}/> : <div className="state">Loading desert world…</div>}
      <section className="sim-controls" aria-label="Simulation controls"><div className="sim-summary"><div className="eyebrow">SIMULATION CONTROL</div><strong>Tick {simulation?.tick ?? '—'} · {simulation?.status ?? 'Loading'}</strong><span>Harvester ({simulation?.harvester.x ?? '—'}, {simulation?.harvester.y ?? '—'}) · Water {simulation ? `${simulation.harvester.water} / ${simulation.harvester.max_water}` : '—'}</span></div><div className="buttons"><button disabled={busy || !simulation} onClick={() => void perform(startSimulation)}>Start</button><button disabled={busy || !simulation} onClick={() => void perform(pauseSimulation)}>Pause</button><button disabled={busy || !simulation} onClick={() => void perform(tickSimulation)}>Advance tick</button><button disabled={busy || !simulation} onClick={() => void perform(resetSimulation)}>Reset</button></div>{busy && <small>Updating simulation…</small>}{simulationError && <div className="sim-error" role="alert">Simulation error: {simulationError}</div>}</section>
      {world && <div className="legend"><span><i className="swatch sand"/>Sand · cost {world.terrain_movement_costs.sand}</span><span><i className="swatch dune"/>Dune · cost {world.terrain_movement_costs.dune}</span><span><i className="swatch rock"/>Rock · cost {world.terrain_movement_costs.rock}</span><span><b className="symbol spice">S</b>Spice field</span><span><b className="symbol settlement">⌂</b>Settlement</span><span><b className="symbol water">W</b>Water station</span></div>}
    </section><footer>40 × 40 GRID <span>·</span> SIMULATED ENVIRONMENT <span>·</span> ARRAKIS PULSE</footer></main>
}
