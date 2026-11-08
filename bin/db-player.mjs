#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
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

const server = serve({
  fetch: app.fetch,
  middleware: [staticMiddleware({ dir: join(root, 'dist/client') })],
  port,
  hostname: host,
  silent: true,
  gracefulShutdown: false,
  manual: true,
})

try {
  await server.serve()
} catch (error) {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${port} is in use. Try --port ${port + 1}.`)
  } else {
    console.error(`Could not start db-player: ${error.message}`)
  }
  process.exit(1)
}

const url = server.url?.replace(/\/$/, '') ?? `http://${host}:${port}`
console.log(`db-player ${version} running at ${url}`)
console.log(`Data: ${dataFile}`)

if (!args['no-open']) openBrowser(url)
if (!process.env.DB_PLAYER_NO_UPDATE_CHECK) void checkForUpdate()

let closing = false
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (closing) process.exit(1)
    closing = true
    const force = setTimeout(() => process.exit(0), 2000)
    force.unref()
    void server.close(true).finally(() => process.exit(0))
  })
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

async function checkForUpdate() {
  try {
    const res = await fetch(`https://registry.npmjs.org/${name}/latest`, {
      signal: AbortSignal.timeout(1500),
    })
    if (!res.ok) return
    const latest = (await res.json()).version
    if (typeof latest === 'string' && isNewer(latest, version)) {
      console.log(`db-player ${latest} is available. Run npx db-player@latest`)
    }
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
