// SQL autocompletion check. Run against a throwaway server:
//   DB_PLAYER_DATA=/tmp/dbp-scratch/db.sqlite vp dev --port 3701
//   BASE_URL=http://localhost:3701 DB_PLAYER_DATA=/tmp/dbp-scratch/db.sqlite node dev/autocomplete-check.mjs
import { mkdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright'

const BASE = process.env.BASE_URL ?? 'http://localhost:3701'
const appDb = process.env.DB_PLAYER_DATA
if (!appDb) throw new Error('Set DB_PLAYER_DATA to the throwaway server database.')
const shots = new URL('./screenshots/', import.meta.url).pathname
mkdirSync(shots, { recursive: true })

const db = new DatabaseSync(appDb)
const seed = db.prepare(
  'INSERT OR REPLACE INTO connections (id, folder_id, name, kind, host, port, user, password, database, secure) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, 0)',
)
seed.run('ac-mysql', 'ac-mysql', 'mysql', '127.0.0.1', 33306, 'root', 'root', 'shop')
seed.run('ac-ch', 'ac-ch', 'clickhouse', '127.0.0.1', 18123, 'default', 'ch', 'shop')
db.close()

let failures = 0
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
  if (!ok) failures++
}

const browser = await chromium.launch()
const pageErrors = []

async function open(id, scheme = 'dark') {
  const ctx = await browser.newContext({
    viewport: { width: 1200, height: 700 },
    colorScheme: scheme,
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => pageErrors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' && /hydrat|did not match/i.test(m.text())) pageErrors.push(m.text())
  })
  await page.goto(`${BASE}/c/${id}/sql`, { waitUntil: 'networkidle' })
  const editor = page.getByRole('textbox', { name: 'SQL' })
  await editor.waitFor()
  return { ctx, page, editor }
}

const popup = (page) => page.locator('.cm-tooltip-autocomplete')
const labels = (page) => popup(page).locator('.cm-completionLabel').allInnerTexts()

async function type(page, editor, text) {
  await editor.focus()
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Delete')
  await page.keyboard.type(text, { delay: 15 })
}

async function offers(page, editor, text, expected) {
  await type(page, editor, text)
  await popup(page).waitFor({ timeout: 4000 })
  const got = await labels(page)
  return { ok: expected.every((e) => got.includes(e)), got }
}

async function runCount(page, action) {
  let posts = 0
  // runQuery is the only POST that carries both a connection and SQL; draft saves carry a tab id.
  const onReq = (r) => {
    const body = r.postData() ?? ''
    if (r.method() === 'POST' && body.includes('"connectionId"') && body.includes('"sql"')) posts++
  }
  page.on('request', onReq)
  await action()
  await page.waitForTimeout(1200)
  page.off('request', onReq)
  return posts
}

try {
  // ---------- MySQL ----------
  const my = await open('ac-mysql')
  let r = await offers(my.page, my.editor, 'SELECT * FROM ord', ['orders'])
  check('mysql: "FROM ord" offers orders', r.ok, r.got.slice(0, 6).join(','))

  await type(my.page, my.editor, 'SELECT orders.')
  await popup(my.page).waitFor({ timeout: 4000 })
  const cols = await labels(my.page)
  const details = await popup(my.page).locator('.cm-completionDetail').allInnerTexts()
  check('mysql: "orders." offers columns', cols.includes('id') && cols.length >= 3, cols.join(','))
  check(
    'mysql: columns carry their type',
    details.length === cols.length && details.every((d) => d.length > 0),
    details.join(','),
  )

  r = await offers(my.page, my.editor, 'SELECT * FROM shop.', ['orders', 'customers'])
  check('mysql: "shop." offers tables', r.ok, r.got.join(','))

  r = await offers(my.page, my.editor, 'SELECT o. FROM orders o', ['id'])
  await type(my.page, my.editor, 'SELECT * FROM orders o WHERE o.')
  await popup(my.page).waitFor({ timeout: 4000 })
  check('mysql: alias "o." completes orders columns', (await labels(my.page)).includes('id'))

  await type(my.page, my.editor, 'SELECT sho')
  await popup(my.page).waitFor({ timeout: 4000 })
  check('mysql: database offered at top level', (await labels(my.page)).includes('shop'))

  await type(my.page, my.editor, '')
  await my.page.keyboard.press('Control+Space')
  await popup(my.page).waitFor({ timeout: 4000 })
  check('mysql: Ctrl+Space opens completion on empty input', (await labels(my.page)).length > 0)
  await my.page.keyboard.press('Escape')

  // run: whole buffer, one request per Mod+Enter
  await type(my.page, my.editor, 'SELECT id FROM shop.customers ORDER BY id LIMIT 3')
  await my.page.keyboard.press('Escape')
  let posts = await runCount(my.page, () => my.page.keyboard.press('ControlOrMeta+Enter'))
  check('mysql: Mod+Enter runs once', posts === 1, `${posts} request(s)`)
  check('mysql: whole buffer result', (await my.page.getByText(/3 rows ·/).count()) === 1)

  // run selection only
  await type(my.page, my.editor, 'SELECT 1 AS a; SELECT 1 AS a UNION SELECT 2 UNION SELECT 3')
  await my.page.keyboard.press('Escape')
  await my.page.keyboard.press('Home')
  await my.page.keyboard.press('End')
  await my.page.keyboard.down('Shift')
  for (let i = 0; i < 'SELECT 1 AS a UNION SELECT 2 UNION SELECT 3'.length; i++)
    await my.page.keyboard.press('ArrowLeft')
  await my.page.keyboard.up('Shift')
  check(
    'mysql: button says Run selection',
    (await my.page.getByRole('button', { name: 'Run selection' }).count()) === 1,
  )
  await my.page.keyboard.press('ControlOrMeta+Enter')
  await my.page.getByText(/3 rows ·/).waitFor()
  check('mysql: selection ran, not the whole buffer', true)

  // schema refresh
  const refetch = my.page.waitForRequest(
    (q) => q.method() === 'GET' && q.url().includes('_serverFn'),
  )
  await my.page.getByRole('button', { name: 'Refresh schema' }).click()
  await refetch
  check('mysql: refresh schema refetches', true)

  // screenshots
  await type(my.page, my.editor, 'SELECT o.id, o.status\nFROM o')
  await popup(my.page).waitFor()
  await my.page.screenshot({ path: `${shots}autocomplete-dark.png` })
  await my.ctx.close()

  const light = await open('ac-mysql', 'light')
  await type(
    light.page,
    light.editor,
    "-- orders per customer\nSELECT c.name, COUNT(*) AS n, 'paid' AS s, 42 AS k\nFROM orders o JOIN customers c ON c.id = o.",
  )
  await popup(light.page).waitFor()
  await light.page.screenshot({ path: `${shots}autocomplete-light.png` })
  await light.ctx.close()

  // ---------- ClickHouse ----------
  const c = await open('ac-ch')
  r = await offers(c.page, c.editor, 'SELECT uniq', ['uniqExact'])
  check('clickhouse: "uniq" offers uniqExact', r.ok, r.got.slice(0, 8).join(','))
  r = await offers(c.page, c.editor, 'SELECT * FROM shop.', ['events'])
  check('clickhouse: "shop." offers tables', r.ok, r.got.join(','))
  r = await offers(c.page, c.editor, 'SELECT * FROM ev', ['events'])
  check('clickhouse: default database tables at top level', r.ok, r.got.join(','))
  r = await offers(c.page, c.editor, 'SELECT toStart', ['toStartOfInterval'])
  check('clickhouse: toStartOfInterval offered', r.ok, r.got.slice(0, 6).join(','))
  await type(c.page, c.editor, 'SELECT * FROM events WHERE ')
  await c.page.keyboard.press('Escape')
  await type(c.page, c.editor, 'SELECT count() AS n FROM shop.events')
  await c.page.keyboard.press('Escape')
  await c.page.keyboard.press('ControlOrMeta+Enter')
  await c.page.getByText(/1 row ·/).waitFor()
  check('clickhouse: Mod+Enter runs', true)
  await c.ctx.close()

  check('no page errors', pageErrors.length === 0, pageErrors.join(' | '))
} catch (error) {
  console.error(error)
  failures++
} finally {
  await browser.close()
}

console.log(failures === 0 ? 'ALL PASSED' : `${failures} FAILED`)
process.exit(failures === 0 ? 0 : 1)
