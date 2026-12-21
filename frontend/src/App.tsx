import { useEffect, useState } from 'react'
import MapCanvas from './components/MapCanvas'
import { fetchWorld } from './services/world'
import type { World } from './types'
export default function App() {
  const [world, setWorld] = useState<World | null>(null), [error, setError] = useState('')
  const requestedSeed = Number(new URLSearchParams(window.location.search).get('seed') ?? 42)
  const seed = Number.isInteger(requestedSeed) ? requestedSeed : 42
  useEffect(() => { fetchWorld(seed).then(setWorld).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Unknown error')) }, [seed])
  return <main className="shell"><header><div className="eyebrow">DUNESDAY HACKATHON · TRACK 02</div><h1>Arrakis<span>OS</span></h1><p>Environmental intelligence for a living desert.</p></header>
    <section className="map-panel"><div className="panel-heading"><div><div className="eyebrow">SIMULATION / SURFACE SCAN</div><h2>Desert world</h2></div><div className="seed">{world ? `SEED ${world.seed}` : 'INITIALIZING'}</div></div>
      {error ? <div className="state error"><strong>Could not reach the simulation API.</strong><span>Start FastAPI on port 8000, then reload. ({error})</span></div> : world ? <MapCanvas world={world}/> : <div className="state">Loading desert world…</div>}
      {world && <div className="legend"><span><i className="swatch sand"/>Sand · cost {world.terrain_movement_costs.sand}</span><span><i className="swatch dune"/>Dune · cost {world.terrain_movement_costs.dune}</span><span><i className="swatch rock"/>Rock · cost {world.terrain_movement_costs.rock}</span><span><b className="symbol spice">S</b>Spice field</span><span><b className="symbol settlement">⌂</b>Settlement</span><span><b className="symbol water">W</b>Water station</span></div>}
    </section><footer>40 × 40 GRID <span>·</span> SIMULATED ENVIRONMENT <span>·</span> ARRAKIS PULSE</footer></main>
}
