// Run from an extracted release. Uses an isolated directory for data and browser captures.
import assert from 'node:assert/strict'
import { fork, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { mkdtemp, mkdir, cp, readdir, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
const require = createRequire(import.meta.url)
const { chromium } = require(
  process.env.FLEET_PLAYWRIGHT_MODULE || 'playwright-core',
)
const directory = await mkdtemp(
  join(process.env.FLEET_VERIFY_DIR || tmpdir(), 'fleet-check-'),
)
const root = process.cwd(),
  port = Number(process.env.FLEET_VERIFY_PORT || 44317),
  url = 'http://127.0.0.1:' + port
const password = randomBytes(20).toString('hex')
const env = {
  ...process.env,
  DATABASE_URL: '',
  HOST: '127.0.0.1',
  PORT: String(port),
  FLEET_ADMIN_PASSWORD: password,
  HTTPS_ONLY: 'false',
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let child, browser
async function launch(data) {
  child = fork(join(root, 'dist/server.js'), [], {
    cwd: root,
    env: { ...env, FLEET_DATA: data },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    windowsHide: true,
  })
  let diagnostic = ''
  child.stdout.on('data', (s) => (diagnostic += s))
  child.stderr.on('data', (s) => (diagnostic += s))
  for (let i = 0; i < 180; i++) {
    if (child.exitCode !== null) throw Error(diagnostic)
    if (
      diagnostic.includes('Fleet Control ready:') &&
      (await fetch(url + '/health')).ok
    )
      return
    await sleep(500)
  }
  throw Error('Startup timeout. ' + diagnostic)
}
async function stop() {
  if (child && child.exitCode === null) {
    const done = once(child, 'exit')
    child.disconnect()
    await done
  }
  child = null
}
const data = join(directory, 'data')
try {
  await launch(data)
  console.log('PASS packaged server startup and persistent database')
  browser = await chromium.launch({
    executablePath: process.env.FLEET_BROWSER,
    headless: true,
    args: ['--disable-background-networking', '--no-first-run'],
  })
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    acceptDownloads: true,
  })
  const page = await context.newPage(),
    errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(15000)
  const button = (n) => page.getByRole('button', { name: n, exact: true })
  const heading = (n) =>
    page.getByRole('heading', { name: n, exact: true }).first().waitFor()
  await page.goto(url)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: /^Sign in/ }).click()
  await heading('Fleet overview')
  await page.waitForSelector('.metric strong')
  assert.equal(await page.locator('.metric strong').first().textContent(), '50')
  await page
    .locator('.leaflet-overlay-pane path.leaflet-interactive')
    .first()
    .waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(700)
  await page.screenshot({ path: join(directory, 'overview.png') })
  console.log('PASS login, 50-vehicle dashboard and offline Leaflet map')
  await button('Vehicle register').click()
  await page.getByRole('searchbox').fill('FL-005')
  await button('தமிழ்').click()
  assert.equal(await page.getByRole('searchbox').inputValue(), 'FL-005')
  await button('FL-005').click()
  await heading('DEMO TN 1005')
  await button('English').click()
  await heading('Vehicle record')
  await heading('DEMO TN 1005')
  for (const label of [
    'Create trip',
    'Start trip',
    'Pause trip',
    'Resume trip',
    'Complete trip',
  ]) {
    await page.getByLabel('Notes', { exact: true }).fill('Browser verification')
    await button(label).click()
    const expected = {
      'Create trip': 'Start trip',
      'Start trip': 'Pause trip',
      'Pause trip': 'Resume trip',
      'Resume trip': 'Complete trip',
      'Complete trip': 'Create trip',
    }[label]
    await button(expected).waitFor()
  }
  console.log('PASS bilingual search, selected vehicle and trip workflow')
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Operations inbox' })
    .click()
  await page.getByLabel('Message', { exact: true }).fill('Release verification')
  await button('Send message').click()
  const msg = page
    .locator('article')
    .filter({ hasText: 'Release verification' })
  await msg.getByRole('button', { name: 'Acknowledge', exact: true }).click()
  await msg.getByText('Acknowledged', { exact: true }).waitFor()
  await button('Reports').click()
  await heading('Fleet summary')
  await page.locator('tbody tr').first().waitFor()
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: /Export CSV/ }).click()
  assert.equal((await download).suggestedFilename(), 'fleet-fleet.csv')
  await button('தமிழ்').click()
  const report = await context.newPage()
  const date = new Date(Date.now() + 19800000).toISOString().slice(0, 10)
  await report.goto(
    url + '/api/exports/fleet?format=print&lang=ta&date=' + date,
  )
  await report.locator('table').waitFor()
  await report.evaluate(() => document.fonts.ready)
  await report.pdf({
    path: join(directory, 'tamil-report.pdf'),
    preferCSSPageSize: true,
  })
  await report.close()
  assert.ok((await stat(join(directory, 'tamil-report.pdf'))).size > 2000)
  await page.setViewportSize({ width: 390, height: 844 })
  await page
    .getByRole('button', { name: 'வாகனக் கண்ணோட்டம்', exact: true })
    .click()
  await page.locator('.metrics').waitFor()
  await page.screenshot({
    path: join(directory, 'mobile-ta.png'),
    fullPage: true,
  })
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    'Mobile page overflow',
  )
  assert.deepEqual(errors, [])
  console.log(
    'PASS inbox acknowledgement, authorised CSV, Tamil PDF and mobile layout',
  )
  await browser.close()
  browser = null
  await stop()
  await promisify(execFile)(
    process.execPath,
    [join(root, 'scripts/backup.mjs')],
    { cwd: directory, env: { ...env, FLEET_DATA: data } },
  )
  const [backup] = await readdir(join(directory, 'backups'))
  const restored = join(directory, 'restored')
  await cp(join(directory, 'backups', backup), restored, { recursive: true })
  await launch(restored)
  const auth = await fetch(url + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Fleet-Request': '1' },
    body: JSON.stringify({ username: 'admin', password }),
  })
  assert.equal(auth.status, 200)
  const cookie = auth.headers.get('set-cookie').split(';')[0]
  const msgs = await (
    await fetch(url + '/api/messages', { headers: { cookie } })
  ).json()
  assert.ok(
    msgs.find(
      (m) => m.body === 'Release verification' && m.ack_user === 'admin',
    ),
  )
  console.log(
    'PASS cold backup, restore and persistence of acknowledged records',
  )
  console.log('Evidence directory: ' + directory)
} finally {
  if (browser) await browser.close()
  await stop()
}
