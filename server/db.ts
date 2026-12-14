import { readFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import pg from 'pg'

export type Row = Record<string, any>
export interface Query {
  rows<T extends Row = Row>(sql: string, values?: unknown[]): Promise<T[]>
}
export interface Database extends Query {
  tx<T>(fn: (q: Query) => Promise<T>): Promise<T>
  migration: (name: string, sql: string) => Promise<void>
  close: () => Promise<void>
}

export async function openDatabase(): Promise<Database> {
  let db: Database
  if (process.env.DATABASE_URL) {
    const pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      max: 8,
    })
    db = {
      rows: async (sql, values) => (await pool.query(sql, values)).rows,
      tx: async (fn) => {
        const client = await pool.connect()
        try {
          await client.query('BEGIN')
          const result = await fn({
            rows: async (sql, values) => (await client.query(sql, values)).rows,
          })
          await client.query('COMMIT')
          return result
        } catch (e) {
          await client.query('ROLLBACK')
          throw e
        } finally {
          client.release()
        }
      },
      migration: async (name, sql) => {
        await db.tx(async (q) => {
          await q.rows('LOCK TABLE schema_migrations IN EXCLUSIVE MODE')
          if (
            !(
              await q.rows('SELECT name FROM schema_migrations WHERE name=$1', [
                name,
              ])
            ).length
          ) {
            await q.rows(sql)
            await q.rows('INSERT INTO schema_migrations VALUES($1)', [name])
          }
        })
      },
      close: () => pool.end(),
    }
  } else {
    const dir = process.env.FLEET_DATA || 'data'
    if (dir !== 'memory://') await mkdir(resolve(dir), { recursive: true })
    const engine = await PGlite.create(dir === 'memory://' ? dir : resolve(dir))
    db = {
      rows: async (sql, values) =>
        (await engine.query(sql, values)).rows as any,
      tx: (fn) =>
        engine.transaction((t) =>
          fn({
            rows: async (sql, values) =>
              (await t.query(sql, values)).rows as any,
          }),
        ),
      migration: async (name, sql) => {
        await engine.transaction(async (t) => {
          if (
            !(
              await t.query(
                'SELECT name FROM schema_migrations WHERE name=$1',
                [name],
              )
            ).rows.length
          ) {
            await t.exec(sql)
            await t.query('INSERT INTO schema_migrations VALUES($1)', [name])
          }
        })
      },
      close: () => engine.close(),
    }
  }
  await db.rows(
    'CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY)',
  )
  for (const name of [
    '001_core',
    ...(process.env.DATABASE_URL ? ['002_postgis'] : []),
  ]) {
    await db.migration(
      name,
      await readFile(resolve('db', name + '.sql'), 'utf8'),
    )
  }
  return db
}
