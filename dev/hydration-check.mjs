// Direct-loads each screen in both themes with the sidebar open and collapsed, and fails on any
// hydration error. Run it against a throwaway server:
// BASE_URL=http://localhost:3701 DB_PLAYER_DATA=/tmp/scratch.sqlite node dev/hydration-check.mjs
import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright'

const BASE = process.env.BASE_URL ?? 'http://localhost:3700'
const appDb =
  process.env.DB_PLAYER_DATA ?? new URL('../data/db-player.sqlite', import.meta.url).pathname

const CONNECTIONS = [
  ['hyd-mysql', 'mysql', 33306, 'root', 'root'],
  ['hyd-ch', 'clickhouse', 18123, 'default', 'ch'],
]
const db = new DatabaseSync(appDb)
for (const [id, kind, port, user, password] of CONNECTIONS) {
  db.prepare(
    `INSERT OR IGNORE INTO connections (id, folder_id, name, kind, host, port, user, password, database, secure)
     VALUES (?, NULL, ?, ?, '127.0.0.1', ?, ?, ?, 'shop', 0)`,
  ).run(id, id, kind, port, user, password)
}
db.close()

const paths = [
  '/',
  ...CONNECTIONS.flatMap(([id]) => [`/c/${id}`, `/c/${id}/sql`, `/c/${id}/shop/orders`]),
]
const HYDRATION = /hydrat|did not match/i

const browser = await chromium.launch()
let failures = 0
for (const theme of ['light', 'dark']) {
  for (const sidebarOpen of [true, false]) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const layout = { sidebarOpen, sidebarWidth: 264, explorerWidth: 248 }
    await context.addCookies([
      { name: 'dbp-theme', value: theme, url: BASE },
      { name: 'dbp-layout', value: encodeURIComponent(JSON.stringify(layout)), url: BASE },
    ])
    for (const path of paths) {
      const page = await context.newPage()
      const errors = []
      page.on('console', (m) => {
        if (m.type() === 'error' && HYDRATION.test(m.text())) errors.push(m.text())
      })
      page.on('pageerror', (e) => {
        if (HYDRATION.test(e.message)) errors.push(e.message)
      })
      await page.goto(BASE + path, { waitUntil: 'networkidle' })
      const label = `${path} theme=${theme} sidebar=${sidebarOpen ? 'open' : 'collapsed'}`
      if (errors.length) {
        failures++
        console.log(`FAIL ${label}\n  ${errors[0].split('\n')[0]}`)
      } else {
        console.log(`PASS ${label}`)
      }
      await page.close()
    }
    await context.close()
  }
}
await browser.close()
console.log(failures ? `${failures} hydration failure(s)` : 'no hydration errors')
process.exit(failures ? 1 : 0)
