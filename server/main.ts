import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { WebSocketServer, WebSocket } from 'ws'
import { mkdir, open, readFile, unlink } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { createApp } from './app'
import { openDatabase } from './db'
import { seed } from './seed'
import { bootstrap } from './users'
import { startSimulator } from './telemetry'
async function lock() {
  if (process.env.DATABASE_URL || process.env.FLEET_DATA === 'memory://')
    return async () => {}
  const dir = resolve(process.env.FLEET_DATA || 'data')
  await mkdir(dir, { recursive: true })
  const file = dir + '.fleet-process'
  for (let tries = 0; tries < 2; tries++) {
    try {
      const f = await open(file, 'wx')
      await f.writeFile(String(process.pid))
      await f.close()
      return async () => {
        await unlink(file)
      }
    } catch (err: any) {
      if (err.code !== 'EEXIST') throw err
      const pid = Number(await readFile(file, 'utf8'))
      if (!Number.isInteger(pid) || pid <= 0)
        throw Error('Check the data folder lock before restarting.')
      try {
        process.kill(pid, 0)
      } catch (e: any) {
        if (e.code === 'ESRCH') {
          await unlink(file)
          continue
        }
        throw e
      }
      throw Error('Fleet Control is already using this data folder.')
    }
  }
  throw Error('Could not lock the data folder.')
}
async function main() {
  const release = await lock()
  try {
    const db = await openDatabase()
    if (process.argv.includes('--reset-admin')) {
      const pass = await db.tx((q) => bootstrap(q, true))
      if (pass) console.log('New admin password:', pass)
      await db.close()
      await release()
      return
    }
    console.log(
      'Preparing the simulated fleet. First startup can take a moment.',
    )
    await seed(db)
    const pass = await db.tx((q) => bootstrap(q))
    const ws = new WebSocketServer({ noServer: true, maxPayload: 512 })
    const cookies = new WeakMap<WebSocket, string>()
    const changed = () => {
      for (const socket of ws.clients)
        if (socket.readyState === WebSocket.OPEN) {
          if (session(cookies.get(socket))) socket.send('refresh')
          else socket.close(1008)
        }
    }
    const { app, session, cleanup } = createApp(db, changed)
    const http = createServer(app)
    http.on('upgrade', (req, socket, head) => {
      let origin = false
      try {
        origin = new URL(req.headers.origin || '').host === req.headers.host
      } catch {}
      if (req.url !== '/updates' || !origin || !session(req.headers.cookie)) {
        socket.destroy()
        return
      }
      ws.handleUpgrade(req, socket, head, (client) => {
        cookies.set(client, req.headers.cookie || '')
        client.on('error', () => client.terminate())
      })
    })
    const port = Number(process.env.PORT || 4317),
      host = process.env.HOST || '127.0.0.1'
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      throw Error('Invalid PORT.')
    if (pass)
      console.log(
        '\nFirst sign-in\n  Username: admin\n  Password: ' +
          pass +
          '\n  Save this password. It is printed once.\n',
      )
    await new Promise<void>((ok, fail) => {
      http.once('error', fail)
      http.listen(port, host, ok)
    })
    console.log(
      'Fleet Control ready: http://' +
        host +
        ':' +
        port +
        '  |  Press Ctrl+C to stop.',
    )
    if (
      process.argv.includes('--open') &&
      process.platform === 'win32' &&
      host === '127.0.0.1'
    ) {
      const browser = spawn(
        'rundll32.exe',
        ['url.dll,FileProtocolHandler', 'http://127.0.0.1:' + port],
        { detached: true, stdio: 'ignore', windowsHide: true },
      )
      browser.on('error', () =>
        console.log('Open the address above in your browser.'),
      )
      browser.unref()
    }
    const stop = startSimulator(db, changed)
    let closing = false
    async function shutdown() {
      if (closing) return
      closing = true
      for (const s of ws.clients) s.terminate()
      ws.close()
      http.closeAllConnections()
      await new Promise<void>((r) => http.close(() => r()))
      cleanup()
      await stop()
      await db.close()
      await release()
    }
    for (const signal of [
      'SIGTERM',
      'SIGINT',
      'SIGBREAK',
      'disconnect',
    ] as const)
      process.on(signal, () => {
        shutdown()
          .then(() => process.exit(0))
          .catch(() => process.exit(1))
      })
  } catch (e) {
    await release()
    throw e
  }
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exitCode = 1
})
