const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

export async function checkApiHealth(): Promise<void> {
  const response = await fetch(`${API_BASE}/api/health`)
  if (!response.ok) throw new Error(`Health request failed (${response.status})`)
}
