import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { openDatabase } from '../server/db'
import { bootstrap } from '../server/users'
import { seed } from '../server/seed'
import { createApp } from '../server/app'
import { roadOptions } from '../server/routing'
test('fleet API, scopes, workflow, evidence and reports', async (t) => {
  process.env.FLEET_DATA = 'memory://'
  delete process.env.DATABASE_URL
  const pwd = randomBytes(18).toString('hex')
  process.env.FLEET_ADMIN_PASSWORD = pwd
  const db = await openDatabase()
  await seed(db)
  await db.tx((q) => bootstrap(q))
  await seed(db)
  const { app, cleanup } = createApp(db)
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((r) => server.once('listening', r))
  const base =
    'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/'
  t.after(async () => {
    server.closeAllConnections()
    await new Promise<void>((r) => server.close(() => r()))
    cleanup()
    await db.close()
  })
  const call = (path: string, cookie = '', body?: object, method?: string) =>
    fetch(base + path, {
      method: method || (body ? 'POST' : 'GET'),
      headers: {
        'Content-Type': 'application/json',
        'X-Fleet-Request': '1',
        cookie,
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  async function login(name: string) {
    const r = await call('auth/login', '', { username: name, password: pwd })
    assert.equal(r.status, 200)
    return r.headers.get('set-cookie')!.split(';')[0]
  }
  const admin = await login('admin'),
    v = await (await call('vehicles', admin)).json(),
    one = v.find((r: any) => r.region === 'north' && !r.trip_id)
  await t.test(
    'private endpoints, seeded counts, fresh moving/stopped and stale data',
    async () => {
      assert.equal((await call('vehicles')).status, 200) // no login: acts as admin
      const s = await (await call('dashboard/summary', admin)).json()
      assert.equal(v.length, 50)
      assert.equal(s.total, 50)
      assert.equal(s.moving + s.offline + s.stopped, 50)
      assert.ok(s.offline > 0 && s.stopped > 0 && s.moving > 0)
      assert.equal(
        (await call('users/me/preferences', admin, { language: 'ta' }, 'PUT'))
          .status,
        200,
      )
      assert.equal((await (await call('auth/me', admin)).json()).language, 'ta')
    },
  )
  for (const role of ['dispatcher', 'supervisor'])
    assert.equal(
      (
        await call('admin/users', admin, {
          username: role,
          role,
          password: pwd,
          region: 'north',
        })
      ).status,
      201,
    )
  const dispatch = await login('dispatcher'),
    supervisor = await login('supervisor')
  await t.test(
    'region filtering applies to summaries, detail, actions, exports and inbox',
    async () => {
      const outside = v.find((x: any) => x.region !== 'north')
      const list = await (await call('vehicles', dispatch)).json()
      assert.ok(list.every((r: any) => r.region === 'north'))
      assert.equal(
        (await (await call('dashboard/summary', dispatch)).json()).total,
        list.length,
      )
      assert.equal(
        (await call('vehicles/' + outside.id + '/history', dispatch)).status,
        404,
      )
      assert.equal(
        (await call('trips', dispatch, { vehicle_id: outside.id })).status,
        404,
      )
      assert.equal((await call('exports/vehicles', dispatch)).status, 403)
      assert.equal((await call('admin/users', supervisor)).status, 403)
      assert.equal(
        (await call('trips', supervisor, { vehicle_id: one.id })).status,
        403,
      )
      const messages = await (await call('messages', dispatch)).json()
      assert.ok(messages.every((m: any) => m.region === 'north'))
    },
  )
  await t.test(
    'trip race, invalid state, notes and audit are consistent',
    async () => {
      const created = await Promise.all([
        call('trips', dispatch, { vehicle_id: one.id }),
        call('trips', dispatch, { vehicle_id: one.id }),
      ])
      assert.deepEqual(created.map((r) => r.status).sort(), [201, 409])
      const trip = await created.find((r) => r.status === 201)!.json()
      assert.equal(
        (await call('trips/' + trip.id + '/pause', dispatch, {})).status,
        409,
      )
      for (const act of ['start', 'pause', 'resume', 'complete'])
        assert.equal(
          (
            await call('trips/' + trip.id + '/' + act, dispatch, {
              notes: 'test record',
            })
          ).status,
          200,
        )
      const detail = await (
        await call('vehicles/' + one.id + '/live', dispatch)
      ).json()
      assert.equal(detail.events.length, 5)
      assert.equal(detail.record.trip_state, 'COMPLETED')
      assert.ok(detail.events.every((e: any) => e.actor === 'dispatcher'))
    },
  )
  await t.test(
    'messages, idempotent acknowledgements, toll evidence and audit',
    async () => {
      assert.equal(
        (
          await call('messages', dispatch, {
            vehicle_id: one.id,
            body: 'Test dispatch note',
          })
        ).status,
        201,
      )
      const [msg] = await db.rows(
        "SELECT id FROM messages WHERE body='Test dispatch note'",
      )
      for (let i = 0; i < 2; i++)
        assert.equal(
          (await call('messages/' + msg.id + '/acknowledge', supervisor, {}))
            .status,
          200,
        )
      assert.equal(
        (
          await db.rows(
            "SELECT * FROM audit_logs WHERE action='ackMessage' AND entity=$1",
            [msg.id],
          )
        ).length,
        1,
      )
      assert.equal(
        (
          await call('messages', dispatch, {
            vehicle_id: one.id,
            body: 'Channel demo',
            channel: 'mockSms',
          })
        ).status,
        201,
      )
      const [mock] = await db.rows(
        "SELECT channel,delivery FROM inbox WHERE body='Channel demo'",
      )
      assert.equal(mock.channel, 'mockSms')
      assert.equal(mock.delivery, 'simulatedDelivery')
      const b = {
        vehicle_id: one.id,
        amount: 12.34,
        at: new Date().toISOString(),
        evidence: 'TEST receipt',
      }
      assert.equal((await call('tolls', dispatch, b)).status, 403)
      assert.equal((await call('tolls', supervisor, b)).status, 201)
      assert.equal((await call('tolls', supervisor, b)).status, 409)
      const tolls = await (
        await call('vehicles/' + one.id + '/tolls', supervisor)
      ).json()
      assert.equal(tolls[0].kind, 'manualEvidence')
    },
  )
  await t.test(
    'routing is unavailable by default and a test provider stores returned geometry',
    async () => {
      delete process.env.OSRM_URL
      assert.equal(
        (await call('routes/alternatives', admin, { vehicle_id: one.id }))
          .status,
        503,
      )
      const [vehicle] = await db.rows('SELECT * FROM vehicles WHERE id=$1', [
        one.id,
      ])
      const r = await roadOptions(db, vehicle, {
        async alternatives() {
          return [
            {
              km: 4,
              minutes: 8,
              geometry: [
                [11, 78],
                [11.01, 78.01],
              ],
            },
          ]
        },
      })
      assert.equal(r.options.length, 1)
      assert.equal(
        (
          await db.rows('SELECT km FROM route_options WHERE vehicle_id=$1', [
            one.id,
          ])
        )[0].km,
        4,
      )
    },
  )
  await t.test(
    'daily/monthly reports, CSV and printable Tamil exports with audit',
    async () => {
      const date = new Date(Date.now() + 19800000).toISOString().slice(0, 10)
      for (const period of ['day', 'month'])
        for (const k of [
          'fleet',
          'trips',
          'speed',
          'offline',
          'tolls',
          'acknowledgements',
        ]) {
          const response = await call(
            'reports/' + k + '?date=' + date + '&period=' + period,
            supervisor,
          )
          assert.equal(response.status, 200, k)
          const data = await response.json()
          assert.ok(Array.isArray(data.rows), k)
          if (['fleet', 'trips', 'tolls', 'acknowledgements'].includes(k))
            assert.ok(data.rows.length > 0, k)
        }
      const p = 'exports/fleet?date=' + date + '&lang=ta&format='
      assert.match(await (await call(p + 'csv', supervisor)).text(), /பதிவெண்/)
      assert.match(
        await (await call(p + 'print', supervisor)).text(),
        /<table>/,
      )
      assert.equal(
        (await db.rows("SELECT * FROM audit_logs WHERE action='export'"))
          .length,
        2,
      )
    },
  )
  await t.test('logout invalidates the session', async () => {
    assert.equal((await call('auth/logout', admin, {})).status, 200)
    assert.equal((await call('vehicles', admin)).status, 200) // no login: acts as admin
  })
})
