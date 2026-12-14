import { cp, mkdir, access } from 'node:fs/promises'
import { resolve, join, basename } from 'node:path'
const src = resolve(process.env.FLEET_DATA || 'data')
try {
  await access(src + '.fleet-process')
  throw Error('Stop Fleet Control cleanly before making a cold backup.')
} catch (e) {
  if (e.code !== 'ENOENT') throw e
}
await access(join(src, 'PG_VERSION'))
const directory = resolve('backups'),
  name = 'fleet-' + new Date().toISOString().replace(/[:.]/g, '-'),
  dest = join(directory, name)
const { relative, isAbsolute, sep } = await import('node:path')
const rel = relative(src, dest)
if (!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel))
  throw Error('Backup destination must be outside the data folder.')
await mkdir(directory, { recursive: true })
await cp(src, dest, {
  recursive: true,
  errorOnExist: true,
  force: false,
  filter: (p) => basename(p) !== '.fleet-process',
})
console.log('Cold backup saved to ' + dest)
