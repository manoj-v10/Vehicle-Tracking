import { corridors } from '../shared/geo'
import { iso } from './domain'
import { simulate } from './telemetry'
import { randomBytes } from 'node:crypto'
import { hash } from './users'
import type { Database } from './db'
export async function seed(db: Database) {
  await db.tx(async (q) => {
    await q.rows(
      'CREATE TABLE IF NOT EXISTS demo_clock(epoch double precision PRIMARY KEY)',
    )
    await q.rows('LOCK TABLE demo_clock IN EXCLUSIVE MODE')
    if ((await q.rows('SELECT epoch FROM demo_clock')).length) return
    const now = Math.floor(Date.now() / 1000) * 1000 - 1000
    await q.rows('INSERT INTO demo_clock VALUES($1)', [now])
    const [actor] = await q.rows(
      "INSERT INTO users(username,role,password_hash) VALUES('demo.simulator','dispatcher',$1) RETURNING id",
      [await hash(randomBytes(32).toString('hex'))],
    )
    const names = [
      'Arun',
      'Meena',
      'Kumar',
      'Selvi',
      'Ravi',
      'Kavitha',
      'Mani',
      'Vijaya',
      'Siva',
      'Devi',
    ]
    for (let i = 1; i <= 50; i++) {
      const [origin, destination] = corridors[(i - 1) % corridors.length]
      const unit = 'FL-' + String(i).padStart(3, '0')
      const [v] = await q.rows(
        'INSERT INTO vehicles(unit,registration,region,origin,destination,demo_index,dimensions) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',
        [
          unit,
          'DEMO TN ' + String(1000 + i),
          ['north', 'central', 'west', 'south'][(i - 1) % 4],
          origin,
          destination,
          i,
          JSON.stringify({ heightM: 3.8, widthM: 2.5, grossT: 24, axleT: 10 }),
        ],
      )
      const [driver] = await q.rows(
        'INSERT INTO drivers(name) VALUES($1) RETURNING id',
        [names[(i - 1) % 10] + ' ' + String(i).padStart(2, '0')],
      )
      const [device] = await q.rows(
        "INSERT INTO gps_devices(serial,source) VALUES($1,'simulated') RETURNING id",
        ['SIM-' + unit],
      )
      await q.rows('INSERT INTO vehicle_assignments VALUES($1,$2,$3)', [
        v.id,
        driver.id,
        device.id,
      ])
      if (i % 5 !== 0) {
        const created = iso(now - 16 * 60000),
          started = iso(now - 15 * 60000)
        const [tr] = await q.rows(
          "INSERT INTO trips(vehicle_id,state,created_at,started_at) VALUES($1,'STARTED',$2,$3) RETURNING id",
          [v.id, created, started],
        )
        await q.rows(
          "INSERT INTO trip_events(trip_id,action,actor,at,notes) VALUES($1,'create',$2,$3,''),($1,'start',$2,$4,'')",
          [tr.id, actor.id, created, started],
        )
      }
    }
    const vehicles = await q.rows('SELECT * FROM vehicles ORDER BY unit')
    for (let minute = 12; minute >= 0; minute--)
      await simulate(q, vehicles, now - minute * 60000, now)
  })
}
