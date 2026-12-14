import type { Query, Row } from './db'
import { ApiError, rules, iso } from './domain'
import type { User } from './users'
export const scope = (alias: string) =>
  `(cardinality($1::text[])=0 OR ${alias}.region=ANY($1::text[]))`
export async function visible(q: Query, u: User, id: string, lock = false) {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))
    throw new ApiError(404, 'missing')
  const [v] = await q.rows(
    `SELECT * FROM vehicles v WHERE ${scope('v')} AND id=$2 ${lock ? 'FOR UPDATE' : ''}`,
    [u.regions, id],
  )
  if (!v) throw new ApiError(404, 'missing')
  return v
}
export async function fleet(q: Query, u: User) {
  return q.rows(
    `SELECT v.id,v.unit,v.registration,v.region,v.origin,v.destination,d.name AS driver,p.lat,p.lon,p.speed,p.speed_source,p.device_at,p.received_at,
 CASE WHEN p.device_at IS NULL OR p.device_at<$2 THEN 'offline' WHEN p.speed<=$3 THEN 'stopped' ELSE 'moving' END AS status,
 t.id AS trip_id,t.state AS trip_state,t.started_at,t.ended_at,coalesce(dist.distance,0)::float8 AS distance,
 s.started_at AS last_stop,EXTRACT(epoch FROM s.last_seen-s.started_at)::float8 AS stop_seconds,
 r.km AS remaining,r.minutes AS eta_minutes,CASE WHEN x.has_evidence THEN 'manualEvidence' WHEN x.has_estimate THEN 'estimate' ELSE 'unavailable' END AS toll
 FROM vehicles v JOIN vehicle_assignments a ON a.vehicle_id=v.id JOIN drivers d ON d.id=a.driver_id
 LEFT JOIN position_details p ON p.vehicle_id=v.id
 LEFT JOIN LATERAL (SELECT * FROM trips WHERE vehicle_id=v.id ORDER BY created_at DESC LIMIT 1) t ON true
 LEFT JOIN LATERAL (SELECT sum(trip_delta_km) AS distance FROM gps_locations WHERE trip_id=t.id) dist ON true
 LEFT JOIN LATERAL (SELECT * FROM vehicle_stops WHERE vehicle_id=v.id ORDER BY started_at DESC LIMIT 1) s ON true
 LEFT JOIN LATERAL (SELECT * FROM route_options WHERE vehicle_id=v.id AND position_at=p.device_at ORDER BY at DESC,minutes LIMIT 1) r ON true
 LEFT JOIN LATERAL (SELECT EXISTS(SELECT 1 FROM toll_transactions WHERE vehicle_id=v.id) AS has_evidence, EXISTS(SELECT 1 FROM toll_estimates WHERE vehicle_id=v.id) AS has_estimate) x ON true
 WHERE ${scope('v')} ORDER BY v.unit`,
    [u.regions, iso(Date.now() - rules.staleSeconds * 1000), rules.stopKph],
  )
}
export async function inbox(q: Query, u: User) {
  return q.rows(
    `SELECT * FROM inbox i WHERE ${scope('i')} ORDER BY event_at DESC,id`,
    [u.regions],
  )
}
export const vehicleColumns = [
  'unit',
  'registration',
  'driver',
  'status',
  'speed',
  'speed_source',
  'started_at',
  'last_stop',
  'stop_seconds',
  'distance',
  'destination',
  'remaining',
  'eta_minutes',
  'toll',
  'device_at',
]
export function filterFleet(
  rows: Row[],
  text: string,
  status: string,
  sort: string,
) {
  const search = text.trim().toLowerCase()
  const result = rows.filter(
    (v) =>
      (!status || v.status === status) &&
      [v.unit, v.registration, v.driver].some((x) =>
        String(x).toLowerCase().includes(search),
      ),
  )
  if (sort === 'speed')
    result.sort((a, b) => b.speed - a.speed || a.unit.localeCompare(b.unit))
  if (sort === 'updated')
    result.sort((a, b) => +new Date(b.device_at) - +new Date(a.device_at))
  return result
}
export function period(date: string, granularity: string) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !['day', 'month'].includes(granularity)
  )
    throw new ApiError(400, 'invalid')
  const base = new Date(date + 'T00:00:00Z')
  if (!Number.isFinite(+base) || base.toISOString().slice(0, 10) !== date)
    throw new ApiError(400, 'invalid')
  if (granularity === 'month') base.setUTCDate(1)
  const start = +base - 19800000
  if (granularity === 'month') base.setUTCMonth(base.getUTCMonth() + 1)
  else base.setUTCDate(base.getUTCDate() + 1)
  return [iso(start), iso(+base - 19800000)]
}
const reports: Record<string, { columns: string[]; sql: string }> = {
  fleet: {
    columns: [
      'registration',
      'distance',
      'stop_seconds',
      'tripCount',
      'speedCount',
      'offlineCount',
      'ackCount',
    ],
    sql: `SELECT v.registration,
 coalesce((SELECT sum(delta_km) FROM gps_locations g WHERE g.vehicle_id=v.id AND g.device_at >= $2 AND g.device_at < $3),0)::float8 AS distance,
 coalesce((SELECT sum(extract(epoch FROM least(last_seen,$3)-greatest(started_at,$2))) FROM vehicle_stops s WHERE s.vehicle_id=v.id AND s.started_at<$3 AND s.last_seen>=$2),0)::float8 AS stop_seconds,
 (SELECT count(*)::int FROM trips WHERE vehicle_id=v.id AND started_at>=$2 AND started_at<$3) AS "tripCount",
 (SELECT count(*)::int FROM speed_events WHERE vehicle_id=v.id AND at>=$2 AND at<$3) AS "speedCount",
 (SELECT count(*)::int FROM offline_periods WHERE vehicle_id=v.id AND started_at<$3 AND coalesce(ended_at,now())>=$2) AS "offlineCount",
 (SELECT count(*)::int FROM inbox WHERE vehicle_id=v.id AND ack_at>=$2 AND ack_at<$3) AS "ackCount" FROM vehicles v WHERE @scope ORDER BY v.unit`,
  },
  trips: {
    columns: [
      'registration',
      'trip_state',
      'started_at',
      'ended_at',
      'distance',
    ],
    sql: `SELECT v.registration,t.state AS trip_state,t.started_at,t.ended_at,coalesce((SELECT sum(trip_delta_km) FROM gps_locations WHERE trip_id=t.id AND device_at>=$2 AND device_at<$3),0)::float8 AS distance FROM trips t JOIN vehicles v ON v.id=t.vehicle_id WHERE @scope AND t.created_at<$3 AND coalesce(t.ended_at,now())>=$2 ORDER BY t.created_at DESC`,
  },
  speed: {
    columns: ['registration', 'at', 'speed', 'threshold'],
    sql: `SELECT v.registration,e.at,e.speed,e.threshold FROM speed_events e JOIN vehicles v ON v.id=e.vehicle_id WHERE @scope AND at>=$2 AND at<$3 ORDER BY at DESC`,
  },
  offline: {
    columns: ['registration', 'started_at', 'ended_at'],
    sql: `SELECT v.registration,e.started_at,e.ended_at FROM offline_periods e JOIN vehicles v ON v.id=e.vehicle_id WHERE @scope AND e.started_at<$3 AND coalesce(e.ended_at,now())>=$2 ORDER BY e.started_at DESC`,
  },
  tolls: {
    columns: ['registration', 'kind', 'at', 'amount', 'currency', 'evidence'],
    sql: `SELECT v.registration,e.* FROM (SELECT vehicle_id,'manualEvidence'::text AS kind,at,amount,currency,evidence FROM toll_transactions UNION ALL SELECT vehicle_id,'estimate',at,amount,currency,provider FROM toll_estimates) e JOIN vehicles v ON v.id=e.vehicle_id WHERE @scope AND at>=$2 AND at<$3 ORDER BY at DESC`,
  },
  acknowledgements: {
    columns: ['registration', 'kind', 'event_at', 'ack_user', 'ack_at'],
    sql: `SELECT v.registration,v.kind,v.event_at,v.ack_user,v.ack_at FROM inbox v WHERE @scope AND v.ack_at>=$2 AND v.ack_at<$3 ORDER BY v.ack_at DESC`,
  },
}
export async function report(
  q: Query,
  u: User,
  kind: string,
  date: string,
  granularity: string,
) {
  const cfg = Object.hasOwn(reports, kind) ? reports[kind] : null
  if (!cfg) throw new ApiError(404, 'missing')
  const [from, to] = period(date, granularity)
  return {
    kind,
    columns: cfg.columns,
    from,
    to,
    rows: await q.rows(cfg.sql.replace('@scope', scope('v')), [
      u.regions,
      from,
      to,
    ]),
  }
}
