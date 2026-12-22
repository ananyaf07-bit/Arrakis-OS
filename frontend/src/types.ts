export type Point = { x: number; y: number }
export type World = { width: number; height: number; terrain: ('sand' | 'dune' | 'rock')[][]; terrain_movement_costs: Record<string, number>; spice_fields: Point[]; settlements: Point[]; water_stations: Point[]; seed: number }
export type SimulationState = { world: World; tick: number; status: 'running' | 'paused'; harvester: Point & { water: number; max_water: number } }
export type RiskMap = {
  seed: number
  width: number
  height: number
  data_source: 'synthetic_simulation'
  model: { name: 'GradientBoostingClassifier'; n_estimators: number; learning_rate: number; max_depth: number; min_samples_leaf: number; random_state: number; threshold: number }
  risk_probability: number[][]
}
export type ThreatSeverity = 'low' | 'moderate' | 'high' | 'critical'
export type ThreatStatus = 'active' | 'resolved'
export type ThreatEvent = {
  id: string
  world_seed: number
  x: number
  y: number
  detected_tick: number
  risk_probability: number
  intensity: number
  severity: ThreatSeverity
  status: ThreatStatus
  resolved_tick: number | null
  data_source: 'synthetic_simulation'
}
export type ThreatEventSnapshot = {
  current_tick: number
  world_seed: number
  data_source: 'synthetic_simulation'
  active_events: ThreatEvent[]
  historical_events: ThreatEvent[]
}
