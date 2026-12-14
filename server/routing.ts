import type { Row, Database } from './db'
import { places } from '../shared/geo'
import { ApiError } from './domain'
export interface RoadOption {
  km: number
  minutes: number
  geometry: [number, number][]
}
export interface RoutingProvider {
  alternatives(vehicle: Row, position: Row): Promise<RoadOption[]>
}
// The operator provisions a private OSRM dataset built for the documented lorry envelope.
export const osrm: RoutingProvider = {
  async alternatives(v, p) {
    const base = process.env.OSRM_URL,
      envelope = process.env.OSRM_APPROVED_ENVELOPE
    if (!base || !envelope) throw new ApiError(503, 'routingUnavailable')
    let limits: Record<string, number>
    try {
      limits = JSON.parse(envelope)
    } catch {
      throw new ApiError(503, 'routingUnavailable')
    }
    for (const k of ['heightM', 'widthM', 'grossT', 'axleT']) {
      if (
        !Number.isFinite(limits?.[k]) ||
        !Number.isFinite(v.dimensions[k]) ||
        v.dimensions[k] <= 0 ||
        v.dimensions[k] > limits[k]
      )
        throw new ApiError(422, 'truckLimits')
    }
    const [lat, lon] = places[v.destination]
    const path =
      '/route/v1/driving/' +
      p.lon +
      ',' +
      p.lat +
      ';' +
      lon +
      ',' +
      lat +
      '?alternatives=true&steps=false&overview=full&geometries=geojson'
    try {
      const res = await fetch(base.replace(/\/$/, '') + path, {
        signal: AbortSignal.timeout(5000),
        redirect: 'error',
      })
      if (!res.ok) throw Error()
      const payload = await res.json()
      if (
        payload.code !== 'Ok' ||
        !Array.isArray(payload.routes) ||
        !payload.routes.length
      )
        throw Error()
      return payload.routes.slice(0, 3).map((r: any) => {
        if (
          !Number.isFinite(r.distance) ||
          r.distance < 0 ||
          !Number.isFinite(r.duration) ||
          r.duration < 0 ||
          !Array.isArray(r.geometry?.coordinates) ||
          !r.geometry.coordinates.length
        )
          throw Error()
        const geometry = r.geometry.coordinates.map(([lon, lat]: number[]) => {
          if (
            !Number.isFinite(lat) ||
            !Number.isFinite(lon) ||
            Math.abs(lat) > 90 ||
            Math.abs(lon) > 180
          )
            throw Error()
          return [lat, lon]
        })
        return { km: r.distance / 1000, minutes: r.duration / 60, geometry }
      })
    } catch {
      throw new ApiError(502, 'routingFailed')
    }
  },
}
export async function roadOptions(
  db: Database,
  v: Row,
  provider: RoutingProvider = osrm,
) {
  const [p] = await db.rows(
    'SELECT * FROM position_details WHERE vehicle_id=$1',
    [v.id],
  )
  if (!p) throw new ApiError(409, 'missing')
  const options = await provider.alternatives(v, p)
  await db.tx(async (q) => {
    for (const opt of options)
      await q.rows(
        "INSERT INTO route_options(vehicle_id,at,position_at,provider,km,minutes,geometry) VALUES($1,now(),$2,'osrm',$3,$4,$5)",
        [v.id, p.device_at, opt.km, opt.minutes, JSON.stringify(opt.geometry)],
      )
  })
  return { options, position_at: p.device_at }
}
