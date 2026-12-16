import express, {
  type Request,
  type Response,
  type NextFunction,
} from 'express'
import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import type { Database } from './db'
import { allowed, ApiError, iso, transition } from './domain'
import {
  hash,
  validPassword,
  digest,
  userInfo,
  audit,
  type User,
} from './users'
import {
  fleet,
  inbox,
  visible,
  report,
  filterFleet,
  vehicleColumns,
} from './queries'
import { message } from './telemetry'
import { channel } from './delivery'
import { roadOptions } from './routing'
import { exportText } from './export'
import { line } from '../shared/geo'
const user = (res: Response) => res.locals.user as User
const deny = (condition: boolean, code = 'invalid', status = 400) => {
  if (condition) throw new ApiError(status, code)
}
const field = (value: unknown, max = 500, empty = false) => {
  if (
    typeof value !== 'string' ||
    value.length > max ||
    (!empty && !value.trim())
  )
    throw new ApiError(400, 'invalid')
  return value.trim()
}
const permit = (u: User, action: Parameters<typeof allowed>[1]) =>
  deny(!allowed(u.role, action), 'forbidden', 403)
const cookie = (s = '') =>
  s
    .split(';')
    .map((t) => t.trim())
    .find((t) => t.startsWith('fleet_session='))
    ?.slice('fleet_session='.length) ?? ''
export function createApp(db: Database, changed: () => void = () => {}) {
  const app = express(),
    sessions = new Map<string, { id: string; until: number }>(),
    attempts = new Map<string, { count: number; until: number }>()
  const secure = process.env.HTTPS_ONLY === 'true',
    namespace = '/api'
  const cookieOpts = {
    httpOnly: true,
    sameSite: 'strict' as const,
    secure,
    path: '/',
  }
  app.disable('x-powered-by')
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'SAMEORIGIN',
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'self'",
    })
    if (secure) res.set('Strict-Transport-Security', 'max-age=31536000')
    if (req.path.startsWith(namespace)) res.set('Cache-Control', 'no-store')
    next()
  })
  app.get('/health', async (_req, res) => {
    await db.rows('SELECT 1')
    res.json({ ok: true })
  })
  app.use(namespace, express.json({ limit: '12kb' }), (req, res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      let validOrigin = true
      if (req.headers.origin) {
        try {
          validOrigin = new URL(req.headers.origin).host === req.get('host')
        } catch {
          validOrigin = false
        }
      }
      if (req.get('x-fleet-request') !== '1' || !validOrigin) {
        res.status(403).json({ error: 'forbidden' })
        return
      }
    }
    next()
  })
  function session(raw?: string) {
    const token = digest(cookie(raw)),
      s = sessions.get(token)
    if (s && s.until > Date.now()) return s
    sessions.delete(token)
    return null
  }
  const cleanup = setInterval(() => {
    for (const map of [sessions, attempts])
      for (const [k, v] of map) if (v.until < Date.now()) map.delete(k)
  }, 60000).unref()
  app.post('/api/auth/login', async (req, res) => {
    const ip = req.socket.remoteAddress || 'local',
      t = Date.now()
    let limit = attempts.get(ip)
    if (!limit || limit.until <= t) {
      limit = { count: 0, until: t + 900000 }
      attempts.set(ip, limit)
    }
    deny(limit.count >= 15, 'slowDown', 429)
    limit.count++
    const name = field(req.body?.username, 40),
      pass = req.body?.password
    deny(typeof pass !== 'string' || pass.length > 128)
    const [row] = await db.rows(
      "SELECT * FROM users WHERE username=$1 AND username<>'demo.simulator'",
      [name],
    )
    // Password check disabled: any password signs in an existing user.
    deny(!row, 'loginDenied', 401)
    attempts.delete(ip)
    const token = randomBytes(32).toString('hex')
    sessions.set(digest(token), { id: row.id, until: t + 8 * 3600000 })
    res
      .cookie('fleet_session', token, { ...cookieOpts, maxAge: 8 * 3600000 })
      .json(await userInfo(db, row.id))
  })
  app.use(namespace, async (req, res, next) => {
    // Login removed for now: a request without a session acts as admin.
    // (Serverless hosts like Vercel don't keep in-memory sessions.)
    let id = session(req.headers.cookie)?.id
    if (!id) {
      const [admin] = await db.rows(
        "SELECT id FROM users WHERE username='admin'",
      )
      if (!admin) {
        res.status(401).json({ error: 'signedOut' })
        return
      }
      id = admin.id as string
    }
    res.locals.user = await userInfo(db, id)
    next()
  })
  app.get('/api/map/config', (_req, res) =>
    res.json({
      tiles: Boolean(process.env.TILE_DIR && process.env.TILE_CREDIT),
      credit: process.env.TILE_CREDIT || '',
    }),
  )
  app.get('/api/map/tiles/:z/:x/:file', (req, res) => {
    if (
      !process.env.TILE_DIR ||
      !process.env.TILE_CREDIT ||
      !/^\d{1,2}$/.test(req.params.z) ||
      !/^\d{1,7}$/.test(req.params.x) ||
      !/^\d{1,7}\.png$/.test(req.params.file)
    )
      throw new ApiError(404, 'missing')
    res.sendFile(
      resolve(
        process.env.TILE_DIR,
        req.params.z,
        req.params.x,
        req.params.file,
      ),
      (e) => {
        if (e && !res.headersSent) res.status(404).end()
      },
    )
  })
  app.get('/api/auth/me', (_req, res) => res.json(user(res)))
  app.post('/api/auth/logout', (req, res) => {
    sessions.delete(digest(cookie(req.headers.cookie)))
    res.clearCookie('fleet_session', cookieOpts).json({ ok: true })
  })
  app.put('/api/users/me/preferences', async (req, res) => {
    deny(!['en', 'ta'].includes(req.body?.language))
    await db.rows('UPDATE users SET language=$1 WHERE id=$2', [
      req.body.language,
      user(res).id,
    ])
    res.json({ ok: true })
  })
  app.get('/api/dashboard/summary', async (_req, res) => {
    const u = user(res),
      vs = await fleet(db, u),
      msgs = await inbox(db, u)
    res.json({
      total: vs.length,
      moving: vs.filter((v) => v.status === 'moving').length,
      stopped: vs.filter((v) => v.status === 'stopped').length,
      offline: vs.filter((v) => v.status === 'offline').length,
      active: vs.filter((v) => ['STARTED', 'PAUSED'].includes(v.trip_state))
        .length,
      attention: msgs.filter((m) => !m.ack_at && m.severity !== 'info').length,
    })
  })
  app.get('/api/vehicles', async (req, res) =>
    res.json(
      filterFleet(
        await fleet(db, user(res)),
        String(req.query.q || ''),
        String(req.query.status || ''),
        String(req.query.sort || ''),
      ),
    ),
  )
  app.get('/api/vehicles/:id/:section', async (req, res) => {
    const u = user(res),
      v = await visible(db, u, req.params.id),
      id = v.id
    switch (req.params.section) {
      case 'live': {
        const record = (await fleet(db, u)).find((r) => r.id === id)
        const events = await db.rows(
          'SELECT e.*,u.username AS actor FROM trip_events e JOIN users u ON e.actor=u.id WHERE trip_id=$1 ORDER BY at DESC',
          [record?.trip_id ?? null],
        )
        res.json({
          record,
          events,
          plan: line(v.origin, v.destination),
          dimensions: v.dimensions,
          routeEnabled: !!(
            process.env.OSRM_URL && process.env.OSRM_APPROVED_ENVELOPE
          ),
        })
        break
      }
      case 'history':
        res.json(
          await db.rows(
            'SELECT * FROM (SELECT device_at,received_at,lat,lon,speed,speed_source,source FROM gps_locations WHERE vehicle_id=$1 ORDER BY device_at DESC LIMIT 1000) h ORDER BY device_at',
            [id],
          ),
        )
        break
      case 'stops':
        res.json(
          await db.rows(
            'SELECT *,extract(epoch FROM last_seen-started_at)::float8 AS stop_seconds FROM vehicle_stops WHERE vehicle_id=$1 ORDER BY started_at DESC',
            [id],
          ),
        )
        break
      case 'speed-events':
        res.json(
          await db.rows(
            'SELECT at,speed,threshold FROM speed_events WHERE vehicle_id=$1 ORDER BY at DESC',
            [id],
          ),
        )
        break
      case 'tolls':
        res.json(
          await db.rows(
            "SELECT 'manualEvidence' AS kind,t.at,t.amount,t.currency,t.evidence,u.username AS actor FROM toll_transactions t JOIN users u ON u.id=t.actor WHERE vehicle_id=$1 UNION ALL SELECT 'estimate',at,amount,currency,provider,NULL FROM toll_estimates WHERE vehicle_id=$1 ORDER BY at DESC",
            [id],
          ),
        )
        break
      default:
        throw new ApiError(404, 'missing')
    }
  })
  app.post('/api/trips', async (req, res) => {
    const u = user(res)
    permit(u, 'dispatch')
    const id = field(req.body?.vehicle_id, 40),
      notes = field(req.body?.notes ?? '', 500, true)
    const result = await db.tx(async (q) => {
      await visible(q, u, id, true)
      const [trip] = await q.rows(
        "INSERT INTO trips(vehicle_id,state,created_at) VALUES($1,'CREATED',now()) RETURNING *",
        [id],
      )
      await q.rows(
        "INSERT INTO trip_events(trip_id,action,actor,at,notes,lat,lon,position_at) SELECT $1,'create',$2,now(),$3,p.lat,p.lon,p.device_at FROM vehicles v LEFT JOIN position_details p ON p.vehicle_id=v.id WHERE v.id=$4",
        [trip.id, u.id, notes, id],
      )
      await audit(q, u.id, 'create', trip.id)
      return trip
    })
    changed()
    res.status(201).json(result)
  })
  app.post('/api/trips/:id/:action', async (req, res) => {
    const u = user(res)
    permit(u, 'dispatch')
    const notes = field(req.body?.notes ?? '', 500, true)
    const result = await db.tx(async (q) => {
      const [ref] = await q.rows('SELECT vehicle_id FROM trips WHERE id=$1', [
        req.params.id,
      ])
      if (!ref) throw new ApiError(404, 'missing')
      await visible(q, u, ref.vehicle_id, true)
      const [trip] = await q.rows(
        'SELECT * FROM trips WHERE id=$1 FOR UPDATE',
        [req.params.id],
      )
      const action = req.params.action,
        state = transition(trip.state, action),
        at = Date.now()
      const [next] = await q.rows(
        "UPDATE trips SET state=$1,started_at=CASE WHEN $2='start' THEN $3 ELSE started_at END,ended_at=CASE WHEN $2='complete' THEN $3 ELSE ended_at END WHERE id=$4 RETURNING *",
        [state, action, iso(at), trip.id],
      )
      const [p] = await q.rows(
        'SELECT * FROM position_details WHERE vehicle_id=$1',
        [trip.vehicle_id],
      )
      await q.rows(
        'INSERT INTO trip_events(trip_id,action,actor,at,lat,lon,position_at,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          trip.id,
          action,
          u.id,
          iso(at),
          p?.lat ?? null,
          p?.lon ?? null,
          p?.device_at ?? null,
          notes,
        ],
      )
      await audit(q, u.id, action, trip.id)
      await message(q, trip.vehicle_id, 'tripEvent', 'info', at, action)
      return next
    })
    changed()
    res.json(result)
  })
  app.post('/api/routes/alternatives', async (req, res) =>
    res.json(
      await roadOptions(
        db,
        await visible(db, user(res), field(req.body?.vehicle_id, 40)),
      ),
    ),
  )
  app.get('/api/messages', async (_req, res) =>
    res.json(await inbox(db, user(res))),
  )
  app.post('/api/messages', async (req, res) => {
    const u = user(res)
    permit(u, 'dispatch')
    const v = await visible(db, u, field(req.body?.vehicle_id, 40)),
      body = field(req.body?.body, 500)
    await db.tx(async (q) => {
      const id = await message(
        q,
        v.id,
        'dispatchNote',
        'notice',
        Date.now(),
        body,
        channel(req.body?.channel ?? 'inApp'),
      )
      await audit(q, u.id, 'sendMessage', id)
    })
    changed()
    res.status(201).json({ ok: true })
  })
  app.post('/api/messages/:id/acknowledge', async (req, res) => {
    const u = user(res)
    await db.tx(async (q) => {
      const [m] = await q.rows('SELECT vehicle_id FROM messages WHERE id=$1', [
        req.params.id,
      ])
      if (!m) throw new ApiError(404, 'missing')
      await visible(q, u, m.vehicle_id)
      const result = await q.rows(
        'INSERT INTO acknowledgements(message_id,actor) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING at',
        [req.params.id, u.id],
      )
      if (result.length) await audit(q, u.id, 'ackMessage', req.params.id)
    })
    changed()
    res.json({ ok: true })
  })
  app.post('/api/tolls', async (req, res) => {
    const u = user(res)
    permit(u, 'evidence')
    const b = req.body,
      v = await visible(db, u, field(b?.vehicle_id, 40)),
      e = field(b.evidence, 160)
    deny(
      !Number.isFinite(b.amount) ||
        b.amount <= 0 ||
        b.amount > 99999999 ||
        Math.abs(Math.round(b.amount * 100) - b.amount * 100) > 0.00001 ||
        typeof b.at !== 'string' ||
        !Number.isFinite(Date.parse(b.at)) ||
        Date.parse(b.at) > Date.now() + 1000,
    )
    await db.tx(async (q) => {
      const [r] = await q.rows(
        "INSERT INTO toll_transactions(vehicle_id,at,amount,currency,evidence,actor) VALUES($1,$2,$3,'INR',$4,$5) RETURNING id",
        [v.id, b.at, b.amount, e, u.id],
      )
      await audit(q, u.id, 'recordToll', r.id)
    })
    changed()
    res.status(201).json({ ok: true })
  })
  app.get('/api/reports/:kind', async (req, res) =>
    res.json(
      await report(
        db,
        user(res),
        req.params.kind,
        String(req.query.date || ''),
        String(req.query.period || 'day'),
      ),
    ),
  )
  app.get('/api/exports/:kind', async (req, res) => {
    const u = user(res)
    permit(u, 'export')
    const kind = req.params.kind,
      format = String(req.query.format || 'csv')
    deny(!['csv', 'print'].includes(format))
    const lang =
      req.query.lang === 'ta'
        ? 'ta'
        : req.query.lang === 'en'
          ? 'en'
          : u.language
    const date = String(req.query.date || ''),
      period = String(req.query.period || 'day')
    const data =
      kind === 'vehicles'
        ? {
            columns: vehicleColumns,
            rows: filterFleet(
              await fleet(db, u),
              String(req.query.q || ''),
              String(req.query.status || ''),
              String(req.query.sort || ''),
            ),
          }
        : await report(db, u, kind, date, period)
    const localDate = new Intl.DateTimeFormat(lang === 'ta' ? 'ta-IN' : 'en-IN', {
      timeZone: 'Asia/Kolkata', year: 'numeric', month: 'short', day: 'numeric'
    })
    const label = 'from' in data
      ? localDate.formatRange(new Date(data.from), new Date(Date.parse(data.to) - 1))
      : localDate.format(new Date())
    await audit(db, u.id, 'export', kind, {
      format,
      rows: data.rows.length,
      date,
      period,
    })
    if (format === 'csv') res.attachment('fleet-' + kind + '.csv')
    res
      .type(format === 'csv' ? 'text/csv' : 'text/html')
      .send(exportText(lang, kind, data.columns, data.rows, format, label))
  })
  app.get('/api/admin/users', async (_req, res) => {
    permit(user(res), 'admin')
    res.json(
      await db.rows(
        "SELECT username,role,coalesce((SELECT region FROM user_scopes WHERE user_id=u.id LIMIT 1),'allRegions') AS region FROM users u WHERE username<>'demo.simulator' ORDER BY username",
      ),
    )
  })
  app.get('/api/admin/audit', async (_req, res) => {
    permit(user(res), 'admin')
    res.json(
      await db.rows(
        'SELECT u.username AS actor,a.action,a.entity,a.at FROM audit_logs a JOIN users u ON u.id=a.actor ORDER BY a.at DESC LIMIT 200',
      ),
    )
  })
  app.post('/api/admin/users', async (req, res) => {
    const u = user(res)
    permit(u, 'admin')
    const b = req.body || {}
    deny(
      !/^[a-z0-9][a-z0-9.-]{2,39}$/.test(field(b.username, 40)) ||
        !validPassword(b.password) ||
        !['admin', 'dispatcher', 'supervisor'].includes(b.role) ||
        !['allRegions', 'north', 'west', 'central', 'south'].includes(
          b.region,
        ) ||
        (b.role === 'admin' && b.region !== 'allRegions'),
    )
    const password = await hash(b.password)
    await db.tx(async (q) => {
      const [r] = await q.rows(
        'INSERT INTO users(username,role,password_hash) VALUES($1,$2,$3) RETURNING id',
        [b.username, b.role, password],
      )
      if (b.region !== 'allRegions')
        await q.rows('INSERT INTO user_scopes VALUES($1,$2)', [r.id, b.region])
      await audit(q, u.id, 'createUser', r.id, {
        role: b.role,
        region: b.region,
      })
    })
    res.status(201).json({ ok: true })
  })
  app.use('/api', (_req, res) => res.status(404).json({ error: 'missing' }))
  app.use(express.static(resolve('dist/public'), { maxAge: 0 }))
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ApiError) {
      res.status(err.status).json({ error: err.message })
      return
    }
    if (err.code === '23505') {
      res.status(409).json({ error: 'conflict' })
      return
    }
    if (
      ['22P02', '22007', '22008'].includes(err.code) ||
      err.type === 'entity.parse.failed' ||
      err.type === 'entity.too.large'
    ) {
      res.status(400).json({ error: 'invalid' })
      return
    }
    console.error('Request failed', err.code || err.name, err.message)
    res.status(500).json({ error: 'failed' })
  })
  return {
    app,
    session,
    cleanup: () => {
      clearInterval(cleanup)
      sessions.clear()
    },
  }
}
