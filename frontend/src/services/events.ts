import type { ThreatEventSnapshot } from '../types'

const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

export async function fetchEvents(): Promise<ThreatEventSnapshot> {
  const response = await fetch(`${API_BASE}/api/events`)
  if (!response.ok) throw new Error(`Events request failed (${response.status})`)
  return response.json() as Promise<ThreatEventSnapshot>
}
