// What the window's Conversaciones shows of a session besides its state, as narsil-pet shows it: how full its
// context window is, and how long its prompt cache lasts after the last request of a finished turn. Pure:
// register.tsx reads the usage and the clock.

export type ContextField = { percent: number; tokens?: number; window: number }
export type CacheField = { endsAt: number; minutes: number }

// A subscription's prompt cache lasts an hour; an API key's, five minutes.
export const CACHE_MINUTES_PLAN = 60
export const CACHE_MINUTES_KEY = 5

/** The context window's fill, when the last response told it. */
export function contextField(context: { percent?: number; tokens?: number; window?: number } | undefined): ContextField | undefined {
  const percent = context?.percent
  const window = context?.window
  if (typeof percent !== 'number' || !Number.isFinite(percent) || typeof window !== 'number' || !(window > 0)) return undefined
  const tokens = context?.tokens
  return {
    percent: Math.min(100, Math.max(0, Math.round(percent))),
    ...(typeof tokens === 'number' && Number.isFinite(tokens) && tokens >= 0 ? { tokens: Math.round(tokens) } : {}),
    window: Math.round(window),
  }
}

/** How long the prompt cache lasts: an hour on a plan with rate limits (a subscription), else five minutes. */
export function cacheMinutesFor(hasPlanLimits: boolean): number {
  return hasPlanLimits ? CACHE_MINUTES_PLAN : CACHE_MINUTES_KEY
}

/** When the cache written by the request at `requestAt` (ms) goes cold. */
export function cacheField(requestAt: number, minutes: number): CacheField {
  return { endsAt: requestAt + minutes * 60_000, minutes }
}
