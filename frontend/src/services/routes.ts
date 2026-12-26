import type { RerouteRequest, RerouteResponse, RoutePlanRequest, RoutePlanResponse } from '../types'

const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

export class RouteApiError extends Error {
  constructor(message: string, readonly status: number, readonly reason: string | null) {
    super(message)
    this.name = 'RouteApiError'
  }
}

async function readError(response: Response, action: string): Promise<RouteApiError> {
  let reason: string | null = null
  let message = `${action} request failed (${response.status})`
  try {
    const payload = await response.json() as { detail?: unknown }
    if (typeof payload.detail === 'string') message = payload.detail
    else if (payload.detail && typeof payload.detail === 'object' && 'reason' in payload.detail && typeof payload.detail.reason === 'string') {
      reason = payload.detail.reason
      message = reason
    }
  } catch { /* Keep the status-based message when there is no JSON error body. */ }
  return new RouteApiError(message, response.status, reason)
}

export async function planRoute(request: RoutePlanRequest): Promise<RoutePlanResponse> {
  const response = await fetch(`${API_BASE}/api/routes/plan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  })
  if (!response.ok) {
    throw await readError(response, 'Route planning')
  }
  return response.json() as Promise<RoutePlanResponse>
}

export async function reroute(request: RerouteRequest): Promise<RerouteResponse> {
  const response = await fetch(`${API_BASE}/api/routes/reroute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  })
  if (!response.ok) throw await readError(response, 'Route rerouting')
  return response.json() as Promise<RerouteResponse>
}
