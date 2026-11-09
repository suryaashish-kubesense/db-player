// End to end check of the top-bar update: packs the app as 1.0.0 and 1.1.0, runs 1.0.0 through the
// launcher against a fake registry, updates it from the UI and checks the restart, the failure and
// fallback paths and that `vp dev` offers nothing. Uses free ports and /tmp/dbp-scratch/update*.
// node dev/update-check.mjs
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const root = fileURLToPath(new URL('..', import.meta.url))
const scratch = '/tmp/dbp-scratch/update'
const devScratch = '/tmp/dbp-scratch/update-dev'
const shots = process.env.SHOTS_DIR ?? `${scratch}/shots`
const freePort = (preferred) =>
  new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', () => (preferred ? resolve(freePort()) : reject()))
    probe.listen(preferred ?? 0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })

let failures = 0
let passes = 0
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
  if (ok) passes++
  else failures++
}
const until = async (fn, ms = 60_000) => {
  const end = Date.now() + ms
  for (;;) {
    const value = await fn()
    if (value) return value
    if (Date.now() > end) return false
    await new Promise((r) => setTimeout(r, 200))
  }
}
const up = (url) =>
  fetch(url).then(
    () => true,
    () => false,
  )

const env = { ...process.env, npm_config_cache: `${scratch}/npm-cache` }
delete env.DB_PLAYER_NO_UPDATE_CHECK

const spawned = new Set()
function spawnTracked(cmd, args, extraEnv = {}, cwd = root) {
  const child = spawn(cmd, args, {
    cwd,
    env: { ...env, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  })
  const handle = { child, out: '' }
  child.stdout.on('data', (c) => (handle.out += c))
  child.stderr.on('data', (c) => (handle.out += c))
  handle.exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)))
  spawned.add(child)
  child.on('exit', () => spawned.delete(child))
  return handle
}
const killSpawned = () => {
  for (const child of spawned) {
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {}
  }
  spawned.clear()
}
const groupMembers = (pgid) =>
  execFileSync('ps', ['-axo', 'pgid=,pid=,command='], { encoding: 'utf8' })
    .split('\n')
    .filter((line) => line.trim().startsWith(`${pgid} `))

const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, {
    cwd: root,
    encoding: 'utf8',
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    ...opts,
  })

rmSync(scratch, { recursive: true, force: true })
rmSync(devScratch, { recursive: true, force: true })
for (const dir of ['pack', 'install', 'data', 'shots', 'fakebin', devScratch]) {
  mkdirSync(dir.startsWith('/') ? dir : `${scratch}/${dir}`, { recursive: true })
}
mkdirSync(shots, { recursive: true })

const pkgPath = `${root}/package.json`
const pkgText = readFileSync(pkgPath, 'utf8')
function pack(version) {
  const dest = `${scratch}/pack/${version}`
  mkdirSync(dest, { recursive: true })
  writeFileSync(pkgPath, pkgText.replace('"version": "0.0.0"', `"version": "${version}"`))
  try {
    run('pnpm', ['pack', '--pack-destination', dest])
  } finally {
    writeFileSync(pkgPath, pkgText)
  }
  return `${dest}/${readdirSync(dest).find((f) => f.endsWith('.tgz'))}`
}

const registry = createHttpServer((req, res) => {
  const latest = req.url === '/db-player/latest' ? { version: '1.1.0' } : null
  res.writeHead(latest ? 200 : 404, { 'content-type': 'application/json' })
  res.end(JSON.stringify(latest ?? {}))
})
await new Promise((resolve) => registry.listen(0, '127.0.0.1', resolve))
const registryUrl = `http://127.0.0.1:${registry.address().port}`

const realNpx = run('which', ['npx']).trim()
writeFileSync(
  `${scratch}/fakebin/npx`,
  `#!/bin/sh\ncase "$*" in *--port*) sleep 4; echo "simulated startup failure" >&2; exit 3;; esac\nexec ${realNpx} "$@"\n`,
)
chmodSync(`${scratch}/fakebin/npx`, 0o755)

const browser = await chromium.launch()
const pillText = (page) => page.locator('header button').last().innerText()

async function start(port, updateSpec, extraEnv = {}) {
  const launcher = spawnTracked(
    `${scratch}/install/node_modules/.bin/db-player`,
    ['--port', String(port), '--no-open', '--data', `${scratch}/data/db.sqlite`],
    { DB_PLAYER_REGISTRY_URL: registryUrl, DB_PLAYER_UPDATE_SPEC: updateSpec, ...extraEnv },
  )
  const ready = await until(() => launcher.out.includes('running at'), 30_000)
  return ready ? launcher : null
}

async function openApp(base, colorScheme = 'dark') {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, colorScheme })
  const page = await ctx.newPage()
  await page.goto(base, { waitUntil: 'networkidle' })
  return { ctx, page }
}

async function ensureConnection(page) {
  if (await page.getByRole('link', { name: /update-probe/ }).count()) return
  await page.getByRole('button', { name: 'New connection' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('update-probe')
  await dialog.locator('input[name=user]').fill('root')
  await dialog.getByRole('button', { name: 'Create connection' }).click()
  await dialog.waitFor({ state: 'detached' })
}

try {
  run('pnpm', ['build'])
  const tar100 = pack('1.0.0')
  const tar110 = pack('1.1.0')
  console.log(`packed ${tar100} and ${tar110}`)
  run('npm', ['install', '--prefix', `${scratch}/install`, '--no-audit', '--no-fund', tar100])

  for (const stop of ['sigint-group', 'sigterm-parent']) {
    console.log(`\n== update to 1.1.0, then stop with ${stop}`)
    const port = await freePort()
    const base = `http://127.0.0.1:${port}`
    const launcher = await start(port, tar110)
    check(`${stop}: 1.0.0 starts`, !!launcher, launcher?.out.split('\n')[0])
    if (!launcher) continue
    const { ctx, page } = await openApp(base)
    await ensureConnection(page)
    const pill = page.getByRole('button', { name: 'Update to 1.1.0' })
    check(`${stop}: pill says "Update to 1.1.0"`, await pill.isVisible())
    if (stop === 'sigint-group')
      await page.screenshot({
        path: `${shots}/pill-dark.png`,
        clip: { x: 0, y: 0, width: 1280, height: 120 },
      })
    await pill.click()
    const dialog = page.getByRole('dialog')
    check(
      'confirm dialog names the version',
      (await dialog.innerText()).includes('Update to 1.1.0?'),
    )
    if (stop === 'sigint-group') await page.screenshot({ path: `${shots}/confirm-dark.png` })
    const responses = []
    page.on('response', async (res) => {
      if (res.url().includes('_serverFn')) responses.push(await res.text().catch(() => ''))
    })
    const reloaded = page.waitForEvent('load', { timeout: 150_000 })
    await dialog.getByRole('button', { name: 'Update and restart' }).click()
    const seen = new Set()
    let done = false
    void reloaded.then(
      () => (done = true),
      () => (done = true),
    )
    while (!done) {
      seen.add(await pillText(page).catch(() => ''))
      await new Promise((r) => setTimeout(r, 100))
    }
    await reloaded
    check(
      'pill showed Downloading…',
      [...seen].some((t) => t.includes('Downloading 1.1.0')),
      [...seen].join(' | '),
    )
    check(
      'pill showed Restarting…',
      [...seen].some((t) => t.includes('Restarting')),
    )
    await page.getByRole('link', { name: /update-probe/ }).waitFor()
    check('saved connection is still there after the update', true)
    await page.waitForLoadState('networkidle')
    check('no pill after reload', (await page.locator('header button').count()) === 1)
    check(
      'page reports 1.1.0',
      responses.some((r) => r.includes('current') && r.includes('1.1.0')),
    )
    check(
      'launcher output shows 1.1.0 running',
      launcher.out.includes('db-player 1.1.0 running at'),
    )
    check('same port answers', await up(base))
    check(
      'process group holds the parent, npx and the app',
      groupMembers(launcher.child.pid).length >= 2,
    )
    await ctx.close()

    if (stop === 'sigint-group') process.kill(-launcher.child.pid, 'SIGINT')
    else process.kill(launcher.child.pid, 'SIGTERM')
    const code = await Promise.race([
      launcher.exited,
      new Promise((r) => setTimeout(() => r('timeout'), 15_000)),
    ])
    check(`${stop}: launcher exits`, code !== 'timeout', `code ${code}`)
    await until(async () => !(await up(base)), 10_000)
    check(`${stop}: port is free`, !(await up(base)))
    const left = groupMembers(launcher.child.pid)
    check(`${stop}: no orphan in the process group`, left.length === 0, left.join('; '))
    killSpawned()
  }

  console.log('\n== failure: the new version cannot be downloaded')
  {
    const port = await freePort()
    const base = `http://127.0.0.1:${port}`
    const launcher = await start(port, `${scratch}/pack/missing.tgz`)
    check('failure: 1.0.0 starts', !!launcher)
    const { ctx, page } = await openApp(base)
    await page.getByRole('button', { name: 'Update to 1.1.0' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Update and restart' }).click()
    const alert = page.getByRole('alert').filter({ hasText: 'Could not run' })
    await alert.waitFor({ timeout: 120_000 })
    const message = await alert.innerText()
    check(
      'failure: the error is shown in the top bar',
      message.includes('missing.tgz'),
      message.slice(0, 120),
    )
    check('failure: pill offers Retry update', (await pillText(page)) === 'Retry update')
    await page.screenshot({
      path: `${shots}/failed-dark.png`,
      clip: { x: 0, y: 0, width: 1280, height: 120 },
    })
    check('failure: the old server keeps serving', await up(base))
    check('failure: launcher still prints no restart', !launcher.out.includes('Updating db-player'))
    await ctx.close()
    process.kill(-launcher.child.pid, 'SIGINT')
    await launcher.exited
    killSpawned()
  }

  console.log('\n== fallback: the new version dies at startup')
  {
    const port = await freePort()
    const base = `http://127.0.0.1:${port}`
    const launcher = await start(port, tar110, { PATH: `${scratch}/fakebin:${process.env.PATH}` })
    check('fallback: 1.0.0 starts', !!launcher)
    const { ctx, page } = await openApp(base)
    await page.getByRole('button', { name: 'Update to 1.1.0' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Update and restart' }).click()
    const alert = page.getByRole('alert').filter({ hasText: 'did not start' })
    await alert.waitFor({ timeout: 100_000 })
    check('fallback: UI says the new version did not start', true, await alert.innerText())
    check('fallback: old launcher serves again on the same port', await up(base))
    check(
      'fallback: launcher printed why',
      launcher.out.includes('exited with code 3. Serving 1.0.0 again.'),
    )
    await ctx.close()
    process.kill(-launcher.child.pid, 'SIGINT')
    await launcher.exited
    killSpawned()
  }

  console.log('\n== light theme screenshots')
  {
    const port = await freePort()
    const base = `http://127.0.0.1:${port}`
    const launcher = await start(port, tar110)
    const { ctx, page } = await openApp(base, 'light')
    await page.getByRole('button', { name: 'Update to 1.1.0' }).waitFor()
    await page.screenshot({
      path: `${shots}/pill-light.png`,
      clip: { x: 0, y: 0, width: 1280, height: 120 },
    })
    await page.getByRole('button', { name: 'Update to 1.1.0' }).click()
    await page.getByRole('dialog').waitFor()
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${shots}/confirm-light.png` })
    check('light: confirm dialog opens and closes with Escape', true)
    await page.keyboard.press('Escape')
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    check(
      'light: cancel leaves the pill in place',
      await page.getByRole('button', { name: 'Update to 1.1.0' }).isVisible(),
    )
    await ctx.close()
    process.kill(-launcher.child.pid, 'SIGINT')
    await launcher.exited
    killSpawned()
  }

  console.log('\n== unsupported: vp dev')
  {
    const port = await freePort(3701)
    const dev = spawnTracked(`${root}/node_modules/.bin/vp`, ['dev', '--port', String(port)], {
      DB_PLAYER_DATA: `${devScratch}/db.sqlite`,
      DB_PLAYER_REGISTRY_URL: registryUrl,
    })
    const base = `http://localhost:${port}`
    check('dev: vp dev starts', !!(await until(() => up(base), 60_000)))
    const { ctx, page } = await openApp(base)
    await page.waitForTimeout(3000)
    check('dev: no update pill', (await page.locator('header button').count()) === 1)
    await ctx.close()
    process.kill(-dev.child.pid, 'SIGTERM')
    await dev.exited
    killSpawned()
  }
} catch (error) {
  check('check script ran to the end', false, String(error.stack ?? error).slice(0, 800))
} finally {
  writeFileSync(pkgPath, pkgText)
  await browser.close().catch(() => {})
  registry.close()
  killSpawned()
}

console.log(`\n${passes} passed, ${failures} failed`)
process.exit(failures ? 1 : 0)
