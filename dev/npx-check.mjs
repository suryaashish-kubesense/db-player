// Packs the app, installs the tarball like a user would, and checks the installed `db-player` binary
// both directly and through npx. Uses a free port and /tmp/dbp-scratch; no databases needed.
// node dev/npx-check.mjs
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const scratch = '/tmp/dbp-scratch'
const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })
const PORT = await freePort()
const base = `http://127.0.0.1:${PORT}`
const dataFile = `${scratch}/npx/db.sqlite`
const version = JSON.parse(readFileSync(`${root}/package.json`, 'utf8')).version
const env = {
  ...process.env,
  DB_PLAYER_NO_UPDATE_CHECK: '1',
  npm_config_cache: `${scratch}/npm-cache`,
}

let failures = 0
let passes = 0
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
  if (ok) passes++
  else failures++
}

const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, {
    cwd: root,
    encoding: 'utf8',
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    ...opts,
  })

const spawned = new Set()
const spawnTracked = (cmd, args, extraEnv = {}) => {
  const child = spawn(cmd, args, {
    env: { ...env, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  })
  spawned.add(child)
  child.on('exit', () => spawned.delete(child))
  return child
}
const killSpawned = () => {
  for (const child of spawned) {
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {}
  }
  spawned.clear()
}

function start(cmd, args) {
  const child = spawnTracked(cmd, args)
  let out = ''
  const ready = new Promise((resolve) => {
    const onData = (chunk) => {
      out += chunk
      if (out.includes('running at')) resolve(true)
    }
    child.stdout.on('data', onData)
    child.stderr.on('data', (chunk) => (out += chunk))
    child.on('exit', () => resolve(false))
    setTimeout(() => resolve(false), 120_000)
  })
  return { child, ready, output: () => out }
}

const exit = (cmd, args, extraEnv) =>
  new Promise((resolve) => {
    const child = spawnTracked(cmd, args, extraEnv)
    let out = ''
    child.stdout.on('data', (c) => (out += c))
    child.stderr.on('data', (c) => (out += c))
    child.on('exit', (code) => resolve({ code, out }))
  })

async function checkServing(label) {
  const page = await fetch(`${base}/`)
  const html = await page.text()
  check(
    `${label}: / returns 200 HTML`,
    page.status === 200 && /text\/html/.test(page.headers.get('content-type') ?? ''),
  )
  const asset = html.match(/\/assets\/[^"'\s)]+\.(?:js|css)/)?.[0]
  check(`${label}: page references an /assets/ file`, !!asset, asset ?? '')
  if (asset) {
    const res = await fetch(`${base}${asset}`)
    const type = res.headers.get('content-type') ?? ''
    check(
      `${label}: asset returns 200 with a JS/CSS type`,
      res.status === 200 && /javascript|css/.test(type),
      type,
    )
  }
  const mcp = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  })
  check(`${label}: /mcp without a token returns 401`, mcp.status === 401, String(mcp.status))
}

async function stop(server) {
  server.child.kill('SIGTERM')
  await new Promise((resolve) =>
    server.child.exitCode !== null ? resolve() : server.child.on('exit', resolve),
  )
}

rmSync(scratch, { recursive: true, force: true })
mkdirSync(`${scratch}/pack`, { recursive: true })
mkdirSync(`${scratch}/install`, { recursive: true })

try {
  run('pnpm', ['build'])
  run('pnpm', ['pack', '--pack-destination', `${scratch}/pack`])
  const tarball = `${scratch}/pack/${readdirSync(`${scratch}/pack`).find((f) => f.endsWith('.tgz'))}`
  console.log(`packed ${tarball}`)
  run('npm', ['install', '--prefix', `${scratch}/install`, '--no-audit', '--no-fund', tarball])
  const bin = `${scratch}/install/node_modules/.bin/db-player`
  const args = ['--port', String(PORT), '--no-open', '--data', dataFile]

  const installed = start(bin, args)
  check('installed binary starts', await installed.ready, installed.output().trim().split('\n')[0])
  await checkServing('installed')
  check('sqlite created at the --data path', existsSync(dataFile), dataFile)

  const second = await exit(bin, args)
  check(
    'second instance reports the port in use and exits 1',
    second.code === 1 && second.out.includes(`Port ${PORT} is in use. Try --port ${PORT + 1}.`),
    `exit ${second.code}`,
  )
  await stop(installed)
  for (const { label, argv, extraEnv } of [
    { label: "--port ''", argv: ['--port', '', '--no-open', '--data', dataFile], extraEnv: {} },
    { label: "PORT=''", argv: ['--no-open', '--data', dataFile], extraEnv: { PORT: '' } },
  ]) {
    const bad = await exit(bin, argv, extraEnv)
    check(
      `${String(label)} exits 1 with Invalid port`,
      bad.code === 1 && bad.out.includes('Invalid port'),
      `exit ${bad.code}`,
    )
  }
  check(
    'SIGTERM stops the server',
    !(await fetch(base).then(
      () => true,
      () => false,
    )),
  )

  const ver = await exit(bin, ['--version'])
  check(
    '--version prints package.json version',
    ver.code === 0 && ver.out.trim() === version,
    ver.out.trim(),
  )
  const help = await exit(bin, ['--help'])
  check('--help exits 0', help.code === 0 && help.out.includes('--port'))

  rmSync(`${scratch}/npx`, { recursive: true, force: true })
  const viaNpx = start('npx', ['--yes', '--package', tarball, 'db-player', ...args])
  check('npx starts the app', await viaNpx.ready, viaNpx.output().trim().split('\n')[0])
  await checkServing('npx')
  await stop(viaNpx)
} catch (error) {
  check('check script ran to the end', false, String(error.stderr ?? error.message).slice(0, 500))
} finally {
  killSpawned()
}

console.log(`\n${passes} passed, ${failures} failed`)
process.exit(failures ? 1 : 0)
