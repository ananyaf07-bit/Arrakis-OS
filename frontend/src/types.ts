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
  data_source: 'synthetic_simulation' | 'preconfigured_demo_scenario'
}
export type ThreatEventSnapshot = {
  current_tick: number
  world_seed: number
  data_source: 'synthetic_simulation'
  active_events: ThreatEvent[]
  historical_events: ThreatEvent[]
}
export type RouteStatus = 'success' | 'insufficient_water' | 'unreachable'
export type RouteRiskPoint = Point & { probability: number }
export type RoutePlanRequest = { spice_field_index: number }
export type RoutePlanResponse = {
  status: RouteStatus
  world_seed: number
  simulation_tick: number
  start: Point
  destination: Point
  path: Point[]
  steps: number
  terrain_cost: number
  risk_penalty: number
  total_cost: number
  estimated_water: number
  available_water: number
  minimum_required_water: number | null
  path_risk: RouteRiskPoint[]
  data_source: 'synthetic_simulation' | 'preconfigured_demo_scenario'
}
export type RerouteRequest = {
  spice_field_index: number
  destination: Point
  world_seed: number
  simulation_tick: number
  start: Point
  available_water: number
  original_path: Point[]
}
export type RouteMetrics = {
  path: Point[]
  steps: number
  terrain_cost: number
  risk_penalty: number
  total_cost: number
  estimated_water: number
  event_exposure: number
}
export type RerouteOutcome = 'rerouted' | 'no_safer_route' | 'insufficient_water' | 'unreachable' | 'no_relevant_event'
export type RerouteReason =
  | 'safer_event_exposure_route_found'
  | 'no_feasible_route_with_lower_event_exposure'
  | 'insufficient_water_for_any_route'
  | 'destination_unreachable'
  | 'no_active_event_within_relevance_radius'
export type RerouteResponse = {
  outcome: RerouteOutcome
  reason: RerouteReason
  world_seed: number
  simulation_tick: number
  start: Point
  destination: Point
  available_water: number
  triggering_event_ids: string[]
  original_route: RouteMetrics
  revised_route: RouteMetrics | null
  data_source: 'synthetic_simulation'
}
