import type { Point, RoutePlanResponse, ThreatEvent } from './types'

export const DEMO_SCENARIO_SEED = 42
export const DEMO_SCENARIO_DESTINATION: Point = { x: 7, y: 7 }
export const DEMO_SCENARIO_START: Point = { x: 0, y: 0 }

// These fixed orthogonal paths are validated against generated world seed 42.
export const DEMO_ORIGINAL_PATH: Point[] = [
  { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 },
  { x: 4, y: 0 }, { x: 5, y: 0 }, { x: 6, y: 0 }, { x: 7, y: 0 },
  { x: 7, y: 1 }, { x: 7, y: 2 }, { x: 7, y: 3 }, { x: 7, y: 4 },
  { x: 7, y: 5 }, { x: 7, y: 6 }, { x: 7, y: 7 },
]

export const DEMO_REVISED_PATH: Point[] = [
  { x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 2 },
  { x: 2, y: 2 }, { x: 2, y: 3 }, { x: 3, y: 3 }, { x: 4, y: 3 },
  { x: 5, y: 3 }, { x: 6, y: 3 }, { x: 7, y: 3 }, { x: 7, y: 4 },
  { x: 7, y: 5 }, { x: 7, y: 6 }, { x: 7, y: 7 },
]

export const DEMO_THREAT: ThreatEvent = {
  id: 'preconfigured-demo-threat-01',
  world_seed: DEMO_SCENARIO_SEED,
  x: 3,
  y: 0,
  detected_tick: 0,
  risk_probability: 0,
  intensity: 1,
  severity: 'critical',
  status: 'active',
  resolved_tick: null,
  data_source: 'preconfigured_demo_scenario',
}

export const DEMO_REVISED_ROUTE: RoutePlanResponse = {
  status: 'success',
  world_seed: DEMO_SCENARIO_SEED,
  simulation_tick: 0,
  start: DEMO_SCENARIO_START,
  destination: DEMO_SCENARIO_DESTINATION,
  path: DEMO_REVISED_PATH,
  steps: 14,
  terrain_cost: 21,
  risk_penalty: 0,
  total_cost: 21,
  estimated_water: 14,
  available_water: 100,
  minimum_required_water: 14,
  path_risk: [],
  data_source: 'preconfigured_demo_scenario',
}

export const DEMO_ROUTE_METRICS = {
  original: { steps: 14, terrainCost: 18, water: 14, eventExposure: 5 },
  revised: { steps: 14, terrainCost: 21, water: 14, eventExposure: 0 },
}
