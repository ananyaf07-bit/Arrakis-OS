import type { RiskMap } from '../types'

const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

export async function fetchRisk(seed: number): Promise<RiskMap> {
  const response = await fetch(`${API_BASE}/api/risk?seed=${encodeURIComponent(seed)}`)
  if (!response.ok) throw new Error(`Risk request failed (${response.status})`)
  return response.json() as Promise<RiskMap>
}
