export type Point = { x: number; y: number }
export type World = { width: number; height: number; terrain: ('sand' | 'dune' | 'rock')[][]; terrain_movement_costs: Record<string, number>; spice_fields: Point[]; settlements: Point[]; water_stations: Point[]; seed: number }
export type SimulationState = { world: World; tick: number; status: 'running' | 'paused'; harvester: Point & { water: number; max_water: number } }
