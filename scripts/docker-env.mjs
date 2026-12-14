import { randomBytes } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
try {
  await writeFile(
    '.env.docker',
    'FLEET_DB_PASSWORD=' +
      randomBytes(32).toString('hex') +
      '\nHTTPS_ONLY=false\n',
    { flag: 'wx', mode: 0o600 },
  )
  console.log('Created .env.docker. Keep it with your deployment secrets.')
} catch (e) {
  if (e.code !== 'EEXIST') throw e
  console.log('Using existing .env.docker.')
}
