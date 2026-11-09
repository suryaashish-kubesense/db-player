#!/usr/bin/env node
import { execFile, spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { homedir, constants as osConstants } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const { name, version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

const HELP = `Usage: db-player [options]

Browse and edit MySQL and ClickHouse databases locally.

Options:
  -p, --port <n>     Port to listen on (default: $PORT or 3700)
      --host <addr>  Address to bind (default: 127.0.0.1)
      --data <file>  SQLite store for connections and tabs
                     (default: $DB_PLAYER_DATA or ~/.db-player/db-player.sqlite)
      --no-open      Do not open the browser
  -v, --version      Print the version
  -h, --help         Print this help`

let args
try {
  args = parseArgs({
    options: {
      port: { type: 'string', short: 'p' },
      host: { type: 'string' },
      data: { type: 'string' },
      'no-open': { type: 'boolean' },
      version: { type: 'boolean', short: 'v' },
      help: { type: 'boolean', short: 'h' },
    },
    allowPositionals: false,
  }).values
} catch (error) {
  console.error(`${error.message}\n\n${HELP}`)
  process.exit(1)
}

if (args.help) {
  console.log(HELP)
  process.exit(0)
}
if (args.version) {
  console.log(version)
  process.exit(0)
}

const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`db-player needs Node 22.13 or newer. You are running ${process.version}.`)
  process.exit(1)
}

const rawPort = args.port ?? process.env.PORT ?? '3700'
const port = /^\d+$/.test(rawPort) ? Number(rawPort) : NaN
if (!Number.isInteger(port) || port > 65535) {
  console.error(`Invalid port: ${rawPort}`)
  process.exit(1)
}
const host = args.host ?? '127.0.0.1'
const dataFile = resolve(
  args.data ?? process.env.DB_PLAYER_DATA ?? join(homedir(), '.db-player', 'db-player.sqlite'),
)

process.env.NODE_ENV = 'production'
process.env.DB_PLAYER_DATA = dataFile

const { serve } = await import('srvx')
const { staticMiddleware } = await import('srvx/static')
const app = (await import(pathToFileURL(join(root, 'dist/server/server.js')).href)).default

// The bundled server reads this to offer updates. It is absent under `vp dev`, so the UI offers none.
globalThis.__dbPlayerLauncher = { version, newerVersion, update }

// Test hooks, not features: DB_PLAYER_REGISTRY_URL points the version lookup at a fake registry,
// DB_PLAYER_UPDATE_SPEC replaces the `db-player@<latest>` that an update installs.
const registry = (process.env.DB_PLAYER_REGISTRY_URL ?? 'https://registry.npmjs.org').replace(
  /\/$/,
  '',
)
const LOOKUP_TTL = 3 * 60 * 60_000
const FAILED_LOOKUP_TTL = 10 * 60_000
const PROBE_TIMEOUT = 3 * 60_000
const STARTUP_GRACE = 20_000
const RESPONSE_FLUSH = 300
const FORWARD_DELAY = 250
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx'

let server
let child = null
let updating = false
let restarting = false
let stopping = false
let closing = false
let lookup = null

async function listen() {
  const next = serve({
    fetch: app.fetch,
    middleware: [staticMiddleware({ dir: join(root, 'dist/client') })],
    port,
    hostname: host,
    silent: true,
    gracefulShutdown: false,
    manual: true,
  })
  await next.serve()
  return next
}

try {
  server = await listen()
} catch (error) {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${port} is in use. Try --port ${port + 1}.`)
  } else {
    console.error(`Could not start db-player: ${error.message}`)
  }
  process.exit(1)
}

printRunning()

if (!args['no-open']) openBrowser(serverUrl())
void newerVersion().then((latest) => {
  if (latest) console.log(`db-player ${latest} is available. Run npx db-player@latest`)
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (child || restarting) {
      stopping = true
      // A Ctrl+C reaches the child's process group directly. Forward only if it is still alive after
      // a moment, so the child does not see the signal twice and exit as if forced.
      setTimeout(() => {
        if (child && child.exitCode === null && child.signalCode === null) child.kill(signal)
      }, FORWARD_DELAY).unref()
      return
    }
    if (closing) process.exit(1)
    closing = true
    const force = setTimeout(() => process.exit(0), 2000)
    force.unref()
    void server.close(true).finally(() => process.exit(0))
  })
}

function serverUrl() {
  return server.url?.replace(/\/$/, '') ?? `http://${host}:${port}`
}

function printRunning() {
  console.log(`db-player ${version} running at ${serverUrl()}`)
  console.log(`Data: ${dataFile}`)
}

/** The newest published version when it is newer than this one, else null. Cached; a failure is null. */
async function newerVersion() {
  if (process.env.DB_PLAYER_NO_UPDATE_CHECK) return null
  if (lookup && Date.now() < lookup.until) return lookup.value
  let value = null
  let ttl = FAILED_LOOKUP_TTL
  try {
    const res = await fetch(`${registry}/${name}/latest`, { signal: AbortSignal.timeout(1500) })
    if (res.ok) {
      const latest = (await res.json()).version
      if (typeof latest === 'string') {
        ttl = LOOKUP_TTL
        if (isNewer(latest, version)) value = latest
      }
    }
  } catch {}
  lookup = { value, until: Date.now() + ttl }
  return value
}

/**
 * Checks that the new version downloads and runs, answers the caller, then swaps this server for it.
 * Rejects with nothing changed when the download or the check fails.
 */
async function update() {
  if (updating) throw new Error('An update is already in progress.')
  updating = true
  try {
    const latest = await newerVersion()
    const spec = process.env.DB_PLAYER_UPDATE_SPEC ?? (latest ? `${name}@${latest}` : null)
    if (!spec) throw new Error('db-player is already up to date.')
    const target = await probe(spec)
    if (!isNewer(target, version)) {
      throw new Error(`${spec} is version ${target}, which is not newer than ${version}.`)
    }
    setTimeout(() => void restart(spec, target), RESPONSE_FLUSH)
    return { version: target }
  } catch (error) {
    updating = false
    throw error
  }
}

function probe(spec) {
  return new Promise((resolve, reject) => {
    execFile(
      npx,
      ['-y', '--package', spec, 'db-player', '--version'],
      { timeout: PROBE_TIMEOUT, encoding: 'utf8', shell: process.platform === 'win32' },
      (error, stdout, stderr) => {
        const printed = stdout.trim().split('\n').at(-1)?.trim() ?? ''
        if (!error && /^\d+\.\d+\.\d+/.test(printed)) return resolve(printed)
        const why = (error ? stderr.trim() || error.message : `printed "${printed}"`)
          .split('\n')
          .filter(Boolean)
          .slice(-3)
          .join(' ')
          .slice(0, 400)
        reject(new Error(`Could not run ${spec}: ${why}`))
      },
    )
  })
}

/**
 * Frees the port, runs the new version in the foreground and stays as its thin parent, so the
 * terminal and Ctrl+C keep working. If the new version dies at startup, serves this one again.
 */
async function restart(spec, target) {
  restarting = true
  await server.close(true)
  if (stopping) process.exit(0)
  console.log(`Updating db-player ${version} to ${target}...`)
  const startedAt = Date.now()
  const code = await new Promise((resolve) => {
    child = spawn(
      npx,
      [
        '-y',
        '--package',
        spec,
        'db-player',
        '--host',
        host,
        '--port',
        String(port),
        '--data',
        dataFile,
        '--no-open',
      ],
      { stdio: 'inherit', shell: process.platform === 'win32' },
    )
    child.on('error', (error) => {
      console.error(`Could not start ${spec}: ${error.message}`)
      resolve(1)
    })
    child.on('exit', (exitCode, signal) =>
      resolve(exitCode ?? 128 + (osConstants.signals[signal] ?? 0)),
    )
  })
  child = null
  if (stopping || code === 0 || Date.now() - startedAt > STARTUP_GRACE) process.exit(code)
  console.error(`db-player ${target} exited with code ${code}. Serving ${version} again.`)
  try {
    server = await listen()
  } catch (error) {
    console.error(`Could not restart db-player ${version}: ${error.message}`)
    process.exit(1)
  }
  printRunning()
  restarting = false
  updating = false
}

function openBrowser(target) {
  const [command, commandArgs] =
    process.platform === 'darwin'
      ? ['open', [target]]
      : process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '', target]]
        : ['xdg-open', [target]]
  try {
    const child = spawn(command, commandArgs, { detached: true, stdio: 'ignore' })
    child.on('error', () => {})
    child.unref()
  } catch {}
}

function isNewer(a, b) {
  const pa = a.split('-')[0].split('.').map(Number)
  const pb = b.split('-')[0].split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0)
  }
  return false
}
