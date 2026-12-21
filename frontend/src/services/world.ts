import type { World } from '../types'
const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'
export async function fetchWorld(seed = 42): Promise<World> {
  const response = await fetch(`${API_BASE}/api/world?seed=${seed}`)
  if (!response.ok) throw new Error(`World request failed (${response.status})`)
  return response.json() as Promise<World>
}
