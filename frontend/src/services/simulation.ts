import type { SimulationState } from '../types'
const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'
async function request(path: string, method = 'GET'): Promise<SimulationState> {
  const response = await fetch(`${API_BASE}/api/simulation/${path}`, { method })
  if (!response.ok) throw new Error(`Simulation request failed (${response.status})`)
  return response.json() as Promise<SimulationState>
}
export const fetchSimulation = () => request('state')
export const startSimulation = () => request('start', 'POST')
export const pauseSimulation = () => request('pause', 'POST')
export const tickSimulation = () => request('tick', 'POST')
export const resetSimulation = () => request('reset', 'POST')
