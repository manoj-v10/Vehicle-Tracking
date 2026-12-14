import { delivery, type Channel } from './delivery'
import type { Query, Database, Row } from './db'
import { iso, evaluate, rules, type Fix } from './domain'
import { line, sample, km } from '../shared/geo'

export async function message(
  q: Query,
  vehicle: string,
  kind: string,
  severity: string,
  at: number,
  body = '',
  selected: Channel = 'inApp',
) {
  const [m] = await q.rows(
    'INSERT INTO messages(vehicle_id,kind,severity,event_at,body) VALUES($1,$2,$3,$4,$5) RETURNING id',
    [vehicle, kind, severity, iso(at), body],
  )
  const [n] = await q.rows(
    "INSERT INTO notifications(message_id,recipient) VALUES($1,'controlRoom') RETURNING id",
    [m.id],
  )
  await q.rows(
    'INSERT INTO notification_deliveries(notification_id,channel,state,at) VALUES($1,$2,$3,now())',
    [n.id, selected, await delivery(selected)],
  )
  return m.id
}
export async function ingest(
  q: Query,
  vehicle: string,
  fix: Fix,
  received: number,
) {
  await q.rows('SELECT id FROM vehicles WHERE id=$1 FOR UPDATE', [vehicle])
  const [last] = await q.rows(
    'SELECT * FROM position_details WHERE vehicle_id=$1',
    [vehicle],
  )
  const previous = last
    ? {
        point: [last.lat, last.lon] as [number, number],
        time: +new Date(last.device_at),
        speed: last.speed,
        stationary: last.stationary_since
          ? +new Date(last.stationary_since)
          : null,
      }
    : null
  const v = evaluate(previous, fix, received)
  if (!v) return false
  const [trip] = await q.rows(
    "SELECT t.id,(SELECT max(at) FROM trip_events WHERE trip_id=t.id AND action IN ('start','resume')) AS segment_start FROM trips t WHERE vehicle_id=$1 AND state='STARTED' AND started_at<=$2",
    [vehicle, iso(fix.time)],
  )
  const tripDelta =
    previous &&
    trip &&
    last.trip_id === trip.id &&
    previous.time >= +new Date(trip.segment_start)
      ? v.delta
      : 0
  const [point] = await q.rows(
    'INSERT INTO gps_locations(vehicle_id,trip_id,device_at,received_at,lat,lon,speed,speed_source,delta_km,trip_delta_km) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id',
    [
      vehicle,
      trip?.id ?? null,
      iso(fix.time),
      iso(received),
      ...fix.point,
      v.speed,
      v.source,
      v.delta,
      tripDelta,
    ],
  )
  await q.rows(
    'INSERT INTO vehicle_latest_positions VALUES($1,$2,$3) ON CONFLICT(vehicle_id) DO UPDATE SET point_id=excluded.point_id,stationary_since=excluded.stationary_since',
    [vehicle, point.id, v.stationary === null ? null : iso(v.stationary)],
  )
  if (v.gap || v.stationary === null) {
    await q.rows(
      'UPDATE vehicle_stops SET ended_at=last_seen WHERE vehicle_id=$1 AND ended_at IS NULL',
      [vehicle],
    )
  }
  if (v.confirmed) {
    const existed = await q.rows(
      'SELECT id FROM vehicle_stops WHERE vehicle_id=$1 AND ended_at IS NULL',
      [vehicle],
    )
    await q.rows(
      'INSERT INTO vehicle_stops(vehicle_id,started_at,last_seen,rule_kph,rule_seconds) VALUES($1,$2,$3,$4,$5) ON CONFLICT(vehicle_id) WHERE ended_at IS NULL DO UPDATE SET last_seen=excluded.last_seen',
      [
        vehicle,
        iso(v.stationary!),
        iso(fix.time),
        rules.stopKph,
        rules.stopSeconds,
      ],
    )
    if (!existed.length)
      await message(q, vehicle, 'longStop', 'notice', fix.time)
  }
  if (
    v.speed > rules.speedLimit &&
    (!last || last.speed <= rules.speedLimit || v.gap)
  ) {
    await q.rows(
      'INSERT INTO speed_events(vehicle_id,at,speed,threshold) VALUES($1,$2,$3,$4)',
      [vehicle, iso(fix.time), v.speed, rules.speedLimit],
    )
    await message(q, vehicle, 'speedEvent', 'high', fix.time)
  }
  if (previous && v.gap) {
    const from = previous.time + rules.staleSeconds * 1000
    await q.rows(
      'INSERT INTO offline_periods(vehicle_id,started_at,ended_at) VALUES($1,$2,$3) ON CONFLICT(vehicle_id,started_at) DO UPDATE SET ended_at=excluded.ended_at',
      [vehicle, iso(from), iso(fix.time)],
    )
  }
  return true
}
export async function flagStale(q: Query, at: number) {
  const late = await q.rows(
    'SELECT p.vehicle_id,p.device_at FROM position_details p WHERE device_at<$1 AND NOT EXISTS(SELECT 1 FROM offline_periods o WHERE o.vehicle_id=p.vehicle_id AND o.ended_at IS NULL)',
    [iso(at - rules.staleSeconds * 1000)],
  )
  for (const p of late) {
    const from = +new Date(p.device_at) + rules.staleSeconds * 1000
    await q.rows(
      'INSERT INTO offline_periods(vehicle_id,started_at) VALUES($1,$2) ON CONFLICT DO NOTHING',
      [p.vehicle_id, iso(from)],
    )
    await message(q, p.vehicle_id, 'offline', 'high', from)
  }
}
// This adapter generates internal demo fixes. It does not implement a tracker protocol.
export interface DeviceAdapter {
  read(vehicle: Row, at: number, epoch: number): Fix | null
}
export const simulator: DeviceAdapter = {
  read(vehicle, at, epoch) {
    const i = vehicle.demo_index
    const sec = (at - epoch) / 1000,
      phase = sec + i * 63 + 36000
    if (i % 9 === 0 && ((Math.floor(sec + 36300) % 1800) + 1800) % 1800 < 540)
      return null
    const cycle = 1800,
      moving = 1350,
      phaseInCycle = phase % cycle
    const activeSeconds =
      Math.floor(phase / cycle) * moving + Math.min(phaseInCycle, moving)
    const path = line(vehicle.origin, vehicle.destination)
    const length = path.slice(1).reduce((s, b, j) => s + km(path[j], b), 0)
    const rate = 35 + ((i * 7) % 44)
    const progress = (activeSeconds * rate) / 3600 / length + i * 0.137
    const frac = 1 - Math.abs((progress % 2) - 1)
    return {
      point: sample(path, frac),
      time: at,
      speed: i % 5 === 0 ? undefined : phaseInCycle < moving ? rate : 0,
    }
  },
}
export async function simulate(
  q: Query,
  vehicles: Row[],
  at: number,
  epoch: number,
  adapter = simulator,
) {
  for (const v of vehicles) {
    const fix = adapter.read(v, at, epoch)
    if (fix) await ingest(q, v.id, fix, at + 80)
  }
  await flagStale(q, at)
}
export function startSimulator(db: Database, onChange: () => void) {
  let busy = false,
    stopped = false
  const timer = setInterval(async () => {
    if (busy || stopped) return
    busy = true
    try {
      await db.tx(async (q) => {
        const [meta] = await q.rows('SELECT epoch FROM demo_clock')
        await simulate(
          q,
          await q.rows('SELECT * FROM vehicles ORDER BY unit'),
          Date.now() - 100,
          Number(meta.epoch),
        )
      })
      onChange()
    } catch (e) {
      console.error(
        'Simulator tick failed',
        e instanceof Error ? e.message : 'unknown',
      )
    } finally {
      busy = false
    }
  }, 12000)
  return async () => {
    stopped = true
    clearInterval(timer)
    while (busy) await new Promise((r) => setTimeout(r, 25))
  }
}
