import { km, type Pair } from '../shared/geo'
export class ApiError extends Error {
  constructor(
    public status: number,
    code: string,
  ) {
    super(code)
  }
}
export const iso = (t: number) => new Date(t).toISOString()
function setting(name: string, fallback: number) {
  const value = Number(process.env[name] ?? fallback)
  if (!Number.isFinite(value) || value <= 0)
    throw Error('Invalid setting ' + name)
  return value
}
export const rules = {
  stopKph: setting('STOP_KPH', 3),
  stopSeconds: setting('STOP_SECONDS', 90),
  driftKm: setting('DRIFT_METRES', 12) / 1000,
  maxKph: setting('MAX_PLAUSIBLE_KPH', 140),
  speedLimit: setting('ALERT_KPH', 65),
  staleSeconds: setting('STALE_SECONDS', 120),
}
export interface Fix {
  point: Pair
  time: number
  speed?: number
}
export interface Previous {
  point: Pair
  time: number
  speed: number
  stationary: number | null
}
export function evaluate(p: Previous | null, f: Fix, received: number) {
  if (
    !Number.isFinite(f.time) ||
    !Number.isFinite(received) ||
    f.time > received + 30000 ||
    !f.point.every(Number.isFinite) ||
    Math.abs(f.point[0]) > 90 ||
    Math.abs(f.point[1]) > 180
  )
    return null
  if (
    f.speed !== undefined &&
    (!Number.isFinite(f.speed) || f.speed < 0 || f.speed > rules.maxKph)
  )
    return null
  const dt = p ? (f.time - p.time) / 1000 : 0
  if (p && dt <= 0) return null
  const gap = !p || dt > rules.staleSeconds
  const dist = p ? km(p.point, f.point) : 0
  const inferred = dt > 0 ? (dist / dt) * 3600 : 0
  if (p && inferred > rules.maxKph) return null
  const drift = dist < rules.driftKm && (f.speed ?? 0) <= rules.stopKph
  const speed = f.speed ?? (gap || drift ? 0 : inferred)
  const source =
    f.speed !== undefined ? 'reported' : gap ? 'unknown' : 'calculated'
  const stationary =
    speed <= rules.stopKph && source !== 'unknown'
      ? !gap && p?.stationary != null
        ? p.stationary
        : f.time
      : null
  return {
    delta: gap || drift ? 0 : dist,
    speed,
    source,
    stationary,
    gap,
    confirmed:
      stationary !== null && f.time - stationary >= rules.stopSeconds * 1000,
  }
}
const transitions: Record<string, Record<string, string>> = {
  CREATED: { start: 'STARTED' },
  STARTED: { pause: 'PAUSED', complete: 'COMPLETED' },
  PAUSED: { resume: 'STARTED' },
}
export function transition(state: string, action: string) {
  const states = Object.hasOwn(transitions, state) ? transitions[state] : {}
  const next = Object.hasOwn(states, action) ? states[action] : null
  if (!next) throw new ApiError(409, 'invalidTransition')
  return next
}
export function allowed(
  role: string,
  action: 'dispatch' | 'export' | 'evidence' | 'admin',
) {
  return (
    role === 'admin' ||
    (role === 'dispatcher' && action === 'dispatch') ||
    (role === 'supervisor' && ['export', 'evidence'].includes(action))
  )
}
