type Props = {
  active: boolean
  available: boolean
  metrics: {
    original: { steps: number; terrainCost: number; water: number; eventExposure: number }
    revised: { steps: number; terrainCost: number; water: number; eventExposure: number }
  }
  onRun: () => void
  onExit: () => void
}

export default function DemoScenarioCard({ active, available, metrics, onRun, onExit }: Props) {
  return <section className={`card decision-card demo-scenario-card ${active ? 'decision-success' : ''}`}>
    <h2><b>◎</b> Demo scenario</h2>
    <span className="simulated-badge">PRECONFIGURED DEMO SCENARIO</span>
    <p className="demo-scenario-summary">Fixed critical threat at (3, 0), with a route comparison from (0, 0) to spice field at (7, 7).</p>
    {!available && <p className="demo-scenario-unavailable">Available on generated world seed 42 with the initial harvester position (0, 0).</p>}
    <div className="demo-scenario-actions">
      <button type="button" className="route-plan-button" disabled={!available} onClick={onRun}>
        {active ? 'Replay demo scenario' : 'Run demo scenario'}
      </button>
      {active && <button type="button" onClick={onExit}>Exit demo scenario</button>}
    </div>
    {active && <>
      <div className="demo-threat-summary"><strong>CRITICAL THREAT</strong><span>Fixed demo marker · (3, 0)</span></div>
      <div className="comparison-table">
        <div className="comparison-heading"><span>Metric</span><span>Original</span><span>Revised</span></div>
        <div className="comparison-row"><span>Steps</span><strong>{metrics.original.steps}</strong><strong>{metrics.revised.steps}</strong></div>
        <div className="comparison-row"><span>Terrain cost</span><strong>{metrics.original.terrainCost}</strong><strong>{metrics.revised.terrainCost}</strong></div>
        <div className="comparison-row"><span>Water estimate</span><strong>{metrics.original.water}</strong><strong>{metrics.revised.water}</strong></div>
        <div className="comparison-row"><span>Threat exposure cells</span><strong>{metrics.original.eventExposure}</strong><strong>{metrics.revised.eventExposure}</strong></div>
      </div>
      <div className="demo-explanation">
        <strong>Why this route changed</strong>
        <p>A preconfigured critical threat sits beside the original route. The revised route avoids all cells within the scenario’s 2-cell exposure radius.</p>
        <p>Trade-off: the revised path keeps the same {metrics.original.steps}-step distance and water estimate, with {metrics.revised.terrainCost - metrics.original.terrainCost} more terrain-cost units.</p>
      </div>
      <small>All event details, route paths and metrics in this panel are preconfigured demo values. They are not live ML predictions or real sensor detections.</small>
    </>}
  </section>
}
