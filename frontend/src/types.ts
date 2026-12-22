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
