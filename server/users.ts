import {
  randomBytes,
  scrypt as derive,
  timingSafeEqual,
  createHash,
} from 'node:crypto'
import { promisify } from 'node:util'
import type { Query } from './db'
import { ApiError } from './domain'
const scrypt = promisify(derive)
export async function hash(password: string) {
  const salt = randomBytes(16).toString('hex'),
    key = (await scrypt(password, salt, 64)) as Buffer
  return salt + '.' + key.toString('hex')
}
export async function verify(password: string, stored?: string) {
  const [salt, key] = (stored || 'invalid.').split('.')
  const candidate = (await scrypt(password, salt, 64)) as Buffer,
    expected = Buffer.from(key || '', 'hex')
  return (
    expected.length === candidate.length && timingSafeEqual(expected, candidate)
  )
}
export function validPassword(s: unknown): s is string {
  return typeof s === 'string' && s.length >= 12 && s.length <= 128
}
export type User = {
  id: string
  username: string
  role: string
  language: 'en' | 'ta'
  regions: string[]
}
export const digest = (s: string) =>
  createHash('sha256').update(s).digest('hex')
export async function userInfo(q: Query, id: string): Promise<User> {
  const [user] = await q.rows(
    'SELECT id,username,role,language FROM users WHERE id=$1',
    [id],
  )
  if (!user) throw new ApiError(401, 'signedOut')
  return {
    ...user,
    regions: (
      await q.rows('SELECT region FROM user_scopes WHERE user_id=$1', [id])
    ).map((s) => s.region),
  } as User
}
export async function audit(
  q: Query,
  user: string,
  action: string,
  entity: string,
  detail: object = {},
) {
  await q.rows(
    'INSERT INTO audit_logs(actor,action,entity,detail) VALUES($1,$2,$3,$4)',
    [user, action, entity, JSON.stringify(detail)],
  )
}
export async function bootstrap(q: Query, reset = false) {
  if (
    (await q.rows("SELECT id FROM users WHERE username='admin'")).length &&
    !reset
  )
    return
  const password =
    process.env.FLEET_ADMIN_PASSWORD || randomBytes(15).toString('base64url')
  if (!validPassword(password))
    throw Error('FLEET_ADMIN_PASSWORD must be 12–128 characters.')
  const [u] = await q.rows(
    "INSERT INTO users(username,role,password_hash) VALUES('admin','admin',$1) ON CONFLICT(username) DO UPDATE SET password_hash=excluded.password_hash RETURNING id",
    [await hash(password)],
  )
  await audit(q, u.id, reset ? 'resetAdmin' : 'createUser', 'admin')
  return process.env.FLEET_ADMIN_PASSWORD ? undefined : password
}
