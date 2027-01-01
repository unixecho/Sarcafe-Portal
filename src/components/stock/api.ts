'use client'

/** One fetch for the shortages and inbox screens: JSON in, JSON out, and an error whose message can be shown as it is. */
export async function api<T>(url: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET', body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, { method, cache: 'no-store', ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) })
  } catch { throw new Error('אין חיבור לאינטרנט. נסו שוב בעוד רגע.') }
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error((data as { error?: { message?: string } } | null)?.error?.message || 'משהו השתבש. נסו שוב.')
  return data as T
}
export const messageOf = (cause: unknown, fallback = 'משהו השתבש. נסו שוב.') => (cause instanceof Error ? cause.message : fallback)
