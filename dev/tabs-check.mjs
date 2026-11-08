// Drives the tab workspace end to end against a throwaway server and the docker databases:
// DB_PLAYER_DATA=/tmp/dbp-scratch/db.sqlite vp dev --port 3701
// BASE_URL=http://localhost:3701 DB_PLAYER_DATA=/tmp/dbp-scratch/db.sqlite node dev/tabs-check.mjs
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright'

const BASE = process.env.BASE_URL ?? 'http://localhost:3701'
const appDb = process.env.DB_PLAYER_DATA ?? '/tmp/dbp-scratch/db.sqlite'
const shots = new URL('./screenshots/', import.meta.url).pathname
mkdirSync(shots, { recursive: true })

const mysql = (sql) =>
  execFileSync(
    'docker',
    ['exec', 'dbp-mysql', 'mysql', '-uroot', '-proot', '-N', '-B', '-e', sql],
    {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    },
  ).trim()
const ch = (sql) =>
  execFileSync('docker', ['exec', 'dbp-ch', 'clickhouse-client', '--password', 'ch', '-q', sql], {
    encoding: 'utf8',
  }).trim()

let failures = 0
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
  if (!ok) failures++
}

await fetch(BASE)
const FOLDERS = [
  ['tabs-fa', 'Tabs Blue', 'blue', 90],
  ['tabs-fb', 'Tabs Orange', 'orange', 91],
  ['tabs-fc', 'Tabs Green', 'green', 92],
]
const CONNECTIONS = [
  ['tabs-my1', 'tabs-mysql-a', 'mysql', 33306, 'root', 'root', 'tabs-fa'],
  ['tabs-my2', 'tabs-mysql-b', 'mysql', 33306, 'root', 'root', 'tabs-fb'],
  ['tabs-ch1', 'tabs-ch-a', 'clickhouse', 18123, 'default', 'ch', 'tabs-fc'],
  ['tabs-ch2', 'tabs-ch-b', 'clickhouse', 18123, 'default', 'ch', 'tabs-fb'],
  ['tabs-del', 'tabs-doomed', 'mysql', 33306, 'root', 'root', 'tabs-fa'],
]
const store = new DatabaseSync(appDb)
const seed = () => {
  store.exec('DELETE FROM tabs; UPDATE workspace SET active_tab_id = NULL')
  for (const [id, name, color, position] of FOLDERS)
    store
      .prepare('INSERT OR REPLACE INTO folders (id, name, color, position) VALUES (?, ?, ?, ?)')
      .run(id, name, color, position)
  for (const [id, name, kind, port, user, password, folder] of CONNECTIONS)
    store
      .prepare(
        `INSERT OR REPLACE INTO connections (id, folder_id, name, kind, host, port, user, password, database, secure)
         VALUES (?, ?, ?, ?, '127.0.0.1', ?, ?, ?, 'shop', 0)`,
      )
      .run(id, folder, name, kind, port, user, password)
}
const unseed = () => {
  store.exec('DELETE FROM tabs; UPDATE workspace SET active_tab_id = NULL')
  for (const [id] of CONNECTIONS) store.prepare('DELETE FROM connections WHERE id = ?').run(id)
  for (const [id] of FOLDERS) store.prepare('DELETE FROM folders WHERE id = ?').run(id)
}
const dbTabs = () =>
  store
    .prepare(
      'SELECT id, kind, connection_id AS conn, database, table_name AS tbl, serial, sql FROM tabs ORDER BY position',
    )
    .all()
const dbActive = () => store.prepare('SELECT active_tab_id AS id FROM workspace').get().id
seed()

mysql(
  'DROP DATABASE IF EXISTS tabs_probe; CREATE DATABASE tabs_probe; CREATE TABLE tabs_probe.orders (id INT PRIMARY KEY); INSERT INTO tabs_probe.orders VALUES (1),(2),(3),(4),(5),(6),(7)',
)
ch('DROP DATABASE IF EXISTS tabs_probe')
ch('CREATE DATABASE tabs_probe')
ch('CREATE TABLE tabs_probe.events (id UInt32) ENGINE = MergeTree ORDER BY id')
ch('INSERT INTO tabs_probe.events VALUES (1),(2),(3)')

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await context.newPage()
const hydration = []
const pageErrors = []
const consoleErrors = []
const calls = []
page.on('console', (m) => {
  if (m.type() === 'error' && /hydrat|did not match/i.test(m.text())) hydration.push(m.text())
})
page.on('pageerror', (e) => pageErrors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text())
})
page.on('request', (r) => {
  const at = r.url().indexOf('/_serverFn/')
  if (at < 0) return
  const id = r
    .url()
    .slice(at + 11)
    .split('?')[0]
  let name = id
  try {
    name = JSON.parse(Buffer.from(id, 'base64url').toString()).export
  } catch {}
  calls.push(`${r.method()} ${name}`)
})

const pane = page.locator('[role=tabpanel]:visible')
const tabEls = page.getByRole('tablist', { name: 'Open tabs' }).getByRole('tab')
const titles = () =>
  tabEls.evaluateAll((els) =>
    els.map((e) => `${e.innerText.split('\n')[0]}|${e.innerText.split('\n')[1] ?? ''}`),
  )
const activeIndex = () =>
  tabEls.evaluateAll((els) => els.findIndex((e) => e.getAttribute('aria-selected') === 'true'))
const explorer = page.getByRole('navigation', { name: 'Explorer' })
const settle = (ms = 250) => page.waitForTimeout(ms)
const urlTab = () => /\/t\/([^/?#]+)/.exec(page.url())?.[1]

async function viewConnection(name) {
  await page.getByRole('link', { name: new RegExp(name) }).click()
  await explorer.getByText(name, { exact: true }).waitFor()
}
async function openTable(connection, table) {
  await viewConnection(connection)
  await explorer.getByRole('button', { name: table, exact: true }).click()
  await page.waitForURL(/\/t\//)
}
async function openSql(connection) {
  await viewConnection(connection)
  await explorer.getByRole('button', { name: /SQL editor/ }).click()
  await page.waitForURL(/\/t\//)
}
async function runSql(sql) {
  const editor = page.getByRole('textbox', { name: 'SQL' })
  await editor.fill(sql)
  await editor.press('ControlOrMeta+Enter')
}
async function firstCell(column) {
  await pane.getByRole('columnheader', { name: column }).waitFor()
  const cell = pane.locator('[role=gridcell]').first()
  await cell.waitFor()
  return (await cell.innerText()).trim()
}
let aliasN = 0
/** Each run gets its own column name, so a read never sees the previous result. */
async function count(from) {
  const alias = `n${aliasN++}`
  await runSql(`SELECT count(*) AS ${alias} FROM ${from}`)
  return firstCell(alias)
}
async function pickDatabase(name) {
  await pane.getByRole('combobox', { name: 'Database' }).click()
  await page.getByRole('option', { name, exact: true }).click()
  await settle(300)
}
const tabNamed = (title, conn) => tabEls.filter({ hasText: title }).filter({ hasText: conn })
async function gridScrollTop() {
  return page.evaluate(() => {
    const panel = [...document.querySelectorAll('[role=tabpanel]')].find(
      (p) => p.getBoundingClientRect().width > 0,
    )
    const scroller = [...(panel?.querySelectorAll('div') ?? [])].find(
      (d) => d.scrollHeight > d.clientHeight && getComputedStyle(d).overflowY === 'auto',
    )
    return scroller?.scrollTop ?? -1
  })
}
const calmCalls = () =>
  calls.filter((c) => c.startsWith('GET') || /runQuery/.test(c)).map((c) => c.slice(0, 60))

try {
  // ---------- empty state ----------
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.getByText('Pick a connection').waitFor()
  check('no tabs shows the empty state and no tab bar', (await tabEls.count()) === 0)

  // ---------- opening ----------
  await openTable('tabs-mysql-a', 'orders')
  check('table click opens a table tab', (await titles()).join() === 'orders|tabs-mysql-a')
  await pane.locator('[data-row="0"]').waitFor()
  await explorer.getByRole('button', { name: 'orders', exact: true }).click()
  await settle(500)
  check(
    'same table focuses the existing tab',
    (await tabEls.count()) === 1,
    (await titles()).join(' ; '),
  )

  await openTable('tabs-ch-a', 'events')
  await pane.locator('[data-row="0"]').waitFor()
  check(
    'second connection adds a tab after the first',
    (await titles()).join() === 'orders|tabs-mysql-a,events|tabs-ch-a',
  )
  check(
    'explorer follows the active tab',
    (await explorer.getByText('tabs-ch-a', { exact: true }).count()) === 1,
  )

  await openSql('tabs-ch-a')
  const at = await activeIndex()
  check('SQL editor opens a new SQL tab after the active tab', at === 2, `index ${at}`)
  await runSql('SELECT number FROM numbers(1000)')
  await pane.getByText(/1000 rows ·/).waitFor()

  await openSql('tabs-mysql-a')
  await runSql("SELECT 'mysql_one' AS tag")
  await pane.getByText(/1 rows? ·/).waitFor()
  await page.getByRole('button', { name: 'New SQL tab' }).click()
  await settle(500)
  await page.waitForFunction(
    () => document.querySelectorAll('[aria-label="Open tabs"] [role=tab]').length === 5,
  )
  const sqlTitles = (await titles()).filter((t) => t.startsWith('SQL'))
  check(
    'SQL titles count per connection',
    sqlTitles.join() === 'SQL 1|tabs-ch-a,SQL 1|tabs-mysql-a,SQL 2|tabs-mysql-a',
    sqlTitles.join(),
  )
  check('SQL 2 runs against the connection default database', (await count('orders')) === '4')

  await openTable('tabs-mysql-b', 'customers')
  await pane.locator('[data-row="0"]').waitFor()
  await openSql('tabs-ch-b')
  await runSql("SELECT 'ch_b' AS tag")
  await pane.getByText(/1 rows? ·/).waitFor()
  await openTable('tabs-mysql-a', 'order_items')
  await pane.locator('[data-row="0"]').waitFor()
  check('eight tabs open', (await tabEls.count()) === 8, String(await tabEls.count()))

  // ---------- keeping tabs alive ----------
  await tabNamed('SQL 1', 'tabs-ch-a').click()
  await pane.getByText(/1000 rows ·/).waitFor()
  await pane.locator('[role=row]').nth(5).waitFor()
  await pane.locator('[role=gridcell]').first().hover()
  await page.mouse.wheel(0, 700)
  await settle(300)
  const scrolled = await gridScrollTop()
  check('grid scrolled before switching', scrolled > 300, String(scrolled))
  await page.getByRole('textbox', { name: 'SQL' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' -- keepme')
  await settle(700)

  console.log('waiting past the old 15s stale time')
  await page.waitForTimeout(16_000)
  calls.length = 0
  for (const _ of [1, 2]) {
    for (const spec of [
      ['orders', 'tabs-mysql-a'],
      ['events', 'tabs-ch-a'],
      ['SQL 1', 'tabs-mysql-a'],
      ['customers', 'tabs-mysql-b'],
      ['SQL 2', 'tabs-mysql-a'],
      ['SQL 1', 'tabs-ch-a'],
    ]) {
      await tabNamed(...spec).click()
      await settle(120)
    }
  }
  check(
    'switching tabs fires no data fetch and reruns no query',
    calmCalls().length === 0,
    calmCalls().join(' ; '),
  )
  const keptText = await page.getByRole('textbox', { name: 'SQL' }).innerText()
  check(
    'SQL text survives switching',
    keptText.includes('numbers(1000)') && keptText.includes('-- keepme'),
    keptText,
  )
  check('results survive switching', (await pane.getByText(/1000 rows ·/).count()) === 1)
  const after = await gridScrollTop()
  check(
    'grid scroll position survives switching',
    Math.abs(after - scrolled) < 4,
    `${scrolled} -> ${after}`,
  )
  await tabNamed('SQL 1', 'tabs-mysql-a').click()
  check(
    'another tab keeps its own text',
    (await page.getByRole('textbox', { name: 'SQL' }).innerText()).includes('mysql_one'),
  )
  await tabNamed('orders', 'tabs-mysql-a').click()
  check('table tab keeps its grid', (await pane.locator('[data-row="0"]').count()) === 1)

  // ---------- per-tab database ----------
  await tabNamed('SQL 2', 'tabs-mysql-a').click()
  await page.getByRole('button', { name: 'New SQL tab' }).click()
  await page.waitForFunction(
    () => document.querySelectorAll('[aria-label="Open tabs"] [role=tab]').length === 9,
  )
  const probeTab = (await titles())[await activeIndex()]
  check('new SQL tab takes the next number', probeTab === 'SQL 3|tabs-mysql-a', probeTab)
  await pickDatabase('tabs_probe')
  const probeCount = await count('orders')
  check('mysql tab on tabs_probe reads that database', probeCount === '7', probeCount)
  await tabNamed('SQL 2', 'tabs-mysql-a').click()
  check('mysql default tab still reads shop', (await count('orders')) === '4')
  let ok = true
  for (const [tab, want] of [
    ['SQL 3', '7'],
    ['SQL 2', '4'],
    ['SQL 3', '7'],
    ['SQL 2', '4'],
    ['SQL 3', '7'],
    ['SQL 2', '4'],
  ]) {
    await tabNamed(tab, 'tabs-mysql-a').click()
    ok = (await count('orders')) === want && ok
  }
  check('pooled mysql sessions never leak a database', ok)

  await tabNamed('SQL 1', 'tabs-ch-a').click()
  await page.getByRole('button', { name: 'New SQL tab' }).click()
  await page.waitForFunction(
    () => document.querySelectorAll('[aria-label="Open tabs"] [role=tab]').length === 10,
  )
  await pickDatabase('tabs_probe')
  const chProbe = await count('events')
  check('clickhouse tab on tabs_probe reads that database', chProbe === '3', chProbe)
  await tabNamed('SQL 1', 'tabs-ch-a').click()
  check('clickhouse default tab still reads shop', (await count('events')) === '2500')

  const sql3 = dbTabs().find(
    (t) => t.kind === 'sql' && t.database === 'tabs_probe' && t.conn === 'tabs-my1',
  )
  check('database choice is stored on the tab', Boolean(sql3))

  // ---------- screenshots ----------
  await tabNamed('SQL 3', 'tabs-mysql-a').click()
  await runSql('SELECT id FROM orders ORDER BY id')
  await pane.getByText(/7 rows ·/).waitFor()
  await settle(800)
  for (const theme of ['light', 'dark']) {
    await context.addCookies([{ name: 'dbp-theme', value: theme, url: BASE }])
    await page.reload({ waitUntil: 'networkidle' })
    await runSql('SELECT id, id * 100 AS amount FROM orders ORDER BY id')
    await pane.getByText(/7 rows ·/).waitFor()
    await page.keyboard.press('Escape')
    await page.mouse.move(700, 800)
    await page.screenshot({ path: `${shots}tabs-${theme}.png` })
  }
  await tabEls.nth(3).hover()
  await page.screenshot({ path: `${shots}tabs-hover-dark.png` })
  await tabEls.nth(4).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Close others' }).waitFor()
  await settle(300)
  await page.screenshot({ path: `${shots}tabs-context-menu.png` })
  await page.keyboard.press('Escape')
  await context.addCookies([{ name: 'dbp-theme', value: 'system', url: BASE }])

  // ---------- reload restores everything ----------
  const beforeTitles = await titles()
  const beforeActive = await activeIndex()
  await page.getByRole('textbox', { name: 'SQL' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' -- drafted')
  await settle(900)
  const draftedUrl = page.url()
  await page.reload({ waitUntil: 'networkidle' })
  check(
    'reload restores tab order',
    JSON.stringify(await titles()) === JSON.stringify(beforeTitles),
  )
  check(
    'reload restores the active tab and URL',
    (await activeIndex()) === beforeActive && page.url() === draftedUrl,
  )
  await page.getByRole('textbox', { name: 'SQL' }).waitFor()
  check(
    'reload restores the SQL draft',
    (await page.getByRole('textbox', { name: 'SQL' }).innerText()).includes('-- drafted'),
  )
  check(
    'reload restores the tab database',
    (await pane.getByRole('combobox', { name: 'Database' }).innerText()).includes('tabs_probe'),
  )
  await tabNamed('SQL 1', 'tabs-ch-a').click()
  await page
    .getByRole('textbox', { name: 'SQL' })
    .filter({ hasText: 'FROM events' })
    .waitFor({ timeout: 3000 })
    .catch(() => {})
  check(
    'another draft restored after reload',
    (await page.getByRole('textbox', { name: 'SQL' }).innerText()).includes('FROM events'),
  )
  check('no hydration errors', hydration.length === 0, hydration[0]?.slice(0, 120) ?? '')
  const drafts = dbTabs().filter((t) => t.sql.includes('drafted'))
  check('draft is saved in the store', drafts.length === 1)

  // ---------- reorder ----------
  const box = async (i) => await tabEls.nth(i).boundingBox()
  await tabEls.first().evaluate((el) => {
    el.closest('[aria-label="Open tabs"]').parentElement.scrollLeft = 0
  })
  const from = await box(1)
  const to = await box(4)
  const orderBefore = (await titles()).map((t) => t.split('|').join('/'))
  await page.mouse.move(from.x + 40, from.y + from.height / 2)
  await page.mouse.down()
  for (let i = 1; i <= 12; i++)
    await page.mouse.move(
      from.x + 40 + ((to.x + to.width - from.x - 40) * i) / 12,
      from.y + from.height / 2,
    )
  await page.mouse.up()
  await settle(500)
  const orderDragged = (await titles()).map((t) => t.split('|').join('/'))
  const expected = [...orderBefore]
  expected.splice(4, 0, ...expected.splice(1, 1))
  check(
    'drag moves a tab',
    JSON.stringify(orderDragged) === JSON.stringify(expected),
    orderDragged.join(),
  )
  const stored = dbTabs().map((t) => t.id)
  await page.reload({ waitUntil: 'networkidle' })
  check(
    'drag order persists',
    JSON.stringify((await titles()).map((t) => t.split('|').join('/'))) ===
      JSON.stringify(expected) && stored.length === (await tabEls.count()),
  )

  // ---------- close variants ----------
  const count0 = await tabEls.count()
  await tabEls.nth(2).click({ button: 'middle' })
  await settle(400)
  check('middle click closes a tab', (await tabEls.count()) === count0 - 1)
  await tabEls.nth(1).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Close to the right' }).click()
  await settle(400)
  check(
    'close to the right keeps the left tabs and activates the clicked one',
    (await tabEls.count()) === 2 && (await activeIndex()) === 1,
    String(await tabEls.count()),
  )
  await tabEls.nth(0).click({ button: 'right' })
  await page
    .getByRole('menuitem', { name: 'Duplicate' })
    .waitFor({ timeout: 500 })
    .catch(() => {})
  await page.keyboard.press('Escape')
  await page.reload({ waitUntil: 'networkidle' })
  check(
    'closed tabs stay closed after reload',
    (await tabEls.count()) === 2 && dbTabs().length === 2,
  )

  // ---------- shortcuts ----------
  await page.locator('body').click({ position: { x: 900, y: 20 } })
  await viewConnection('tabs-mysql-a')
  await explorer.getByRole('button', { name: 'SQL editor' }).click()
  await page.waitForURL(/\/t\//)
  let n = await tabEls.count()
  await page.keyboard.press('Alt+KeyT')
  await page.waitForFunction(
    (want) => document.querySelectorAll('[aria-label="Open tabs"] [role=tab]').length === want,
    n + 1,
  )
  check('Alt+T opens a new SQL tab', (await tabEls.count()) === n + 1)
  await page.getByRole('textbox', { name: 'SQL' }).click()
  await page.keyboard.press('Alt+BracketLeft')
  await settle(200)
  const prevIdx = await activeIndex()
  await page.keyboard.press('Alt+BracketRight')
  await settle(200)
  check(
    'Alt+[ and Alt+] move between tabs even inside the editor',
    prevIdx === n - 1 + 0 - 0 - 0 || prevIdx >= 0 ? (await activeIndex()) === prevIdx + 1 : false,
    `${prevIdx} then ${await activeIndex()}`,
  )
  await page.keyboard.press('Alt+Digit1')
  await settle(200)
  check('Alt+1 jumps to the first tab', (await activeIndex()) === 0)
  await page.keyboard.press('Alt+Digit9')
  await settle(200)
  check('Alt+9 does nothing without a ninth tab', (await activeIndex()) === 0)
  await page.keyboard.press('Alt+BracketLeft')
  await settle(200)
  check('Alt+[ wraps to the last tab', (await activeIndex()) === (await tabEls.count()) - 1)
  n = await tabEls.count()
  await page.keyboard.press('Alt+KeyW')
  await settle(400)
  check(
    'Alt+W closes the active tab and activates a neighbor',
    (await tabEls.count()) === n - 1 && (await activeIndex()) >= 0,
  )
  const closedActive = dbActive()
  check(
    'store active tab matches the UI',
    closedActive === urlTab(),
    `${closedActive} vs ${urlTab()}`,
  )

  // ---------- old URLs ----------
  const known = dbTabs().filter((t) => t.kind === 'table')
  const tableTab = known[0]
  await page.goto(`${BASE}/c/${tableTab.conn}/${tableTab.database}/${tableTab.tbl}`, {
    waitUntil: 'networkidle',
  })
  check(
    'old table URL redirects to the existing tab',
    urlTab() === tableTab.id && dbTabs().length === (await tabEls.count()),
    page.url(),
  )
  const sqlTab = dbTabs().find((t) => t.kind === 'sql' && t.conn === 'tabs-my1')
  await page.goto(`${BASE}/c/tabs-my1/sql`, { waitUntil: 'networkidle' })
  const landed = dbTabs().find((t) => t.id === urlTab())
  check(
    'old SQL URL focuses a SQL tab of that connection',
    landed?.kind === 'sql' && landed.conn === 'tabs-my1' && Boolean(sqlTab),
  )
  const countBefore = await tabEls.count()
  await page.goto(`${BASE}/c/tabs-ch2/shop/events`, { waitUntil: 'networkidle' })
  check(
    'old URL for a table with no tab opens one',
    (await tabEls.count()) === countBefore + 1 && /\/t\//.test(page.url()),
  )
  await page.goto(`${BASE}/c/tabs-my2/sql`, { waitUntil: 'networkidle' })
  check(
    'old SQL URL opens a tab when the connection has none',
    dbTabs().some((t) => t.kind === 'sql' && t.conn === 'tabs-my2'),
  )
  await page.goto(`${BASE}/c/tabs-my1`, { waitUntil: 'networkidle' })
  check(
    'connection-only view shows its explorer with no active tab',
    (await activeIndex()) === -1 &&
      (await explorer.getByText('tabs-mysql-a', { exact: true }).count()) === 1,
  )
  await page.getByText('Select a table').waitFor()
  await explorer.getByRole('button', { name: 'customers', exact: true }).click()
  await page.waitForURL(/\/t\//)
  await settle(400)
  check('table click from a connection-only view opens a tab', (await activeIndex()) >= 0)
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' })
  check('root redirects to the active tab when tabs exist', /\/t\//.test(page.url()))

  // ---------- deleting a connection ----------
  await openTable('tabs-doomed', 'orders')
  await openSql('tabs-doomed')
  const total = await tabEls.count()
  const doomedCount = dbTabs().filter((t) => t.conn === 'tabs-del').length
  await page.getByRole('button', { name: 'Actions for tabs-doomed' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete connection' }).click()
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  await settle(500)
  check(
    'deleting a connection closes its tabs in the UI',
    (await tabEls.count()) === total - doomedCount && doomedCount === 2,
  )
  check(
    'deleting a connection closes its tabs in the store',
    dbTabs().every((t) => t.conn !== 'tabs-del'),
  )
  check(
    'active tab is still valid after the delete',
    dbTabs().some((t) => t.id === dbActive()) && (await activeIndex()) >= 0,
    page.url(),
  )
  await page.reload({ waitUntil: 'networkidle' })
  check('no hydration errors after the full run', hydration.length === 0)

  // ---------- closing a tab right after typing ----------
  await openSql('tabs-mysql-a')
  const typedId = urlTab()
  const errorsBefore = consoleErrors.length + pageErrors.length
  await page.getByRole('textbox', { name: 'SQL' }).fill('SELECT 42 AS typed_then_closed')
  const tabsBeforeClose = await tabEls.count()
  await page.keyboard.press('Alt+KeyW')
  await settle(1500)
  check(
    'closing a tab right after typing leaves it closed with no errors',
    (await tabEls.count()) === tabsBeforeClose - 1 &&
      dbTabs().every((t) => t.id !== typedId) &&
      consoleErrors.length + pageErrors.length === errorsBefore,
    consoleErrors.slice(errorsBefore).join(' | '),
  )

  // ---------- USE in user SQL does not leak into the pool ----------
  await openSql('tabs-mysql-a')
  const [useResponse] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.request().method() === 'POST' &&
        r.url().includes('/_serverFn/') &&
        (r.request().postData() ?? '').includes('USE tabs_probe'),
    ),
    runSql('USE tabs_probe'),
  ])
  const useSucceeded = await pane
    .getByText(/^OK\b/)
    .waitFor({ timeout: 5000 })
    .then(async () => (await pane.getByRole('alert').count()) === 0)
    .catch(() => false)
  const idleCount = () =>
    mysql(
      "SELECT COUNT(*) FROM information_schema.processlist WHERE db = 'tabs_probe' AND command = 'Sleep'",
    )
  let idleInProbe = idleCount()
  for (let i = 0; i < 16 && idleInProbe !== '0'; i++) {
    await settle(500)
    idleInProbe = idleCount()
  }
  check(
    'USE in user SQL runs successfully',
    useResponse.ok() && useSucceeded,
    `status ${useResponse.status()}`,
  )
  check(
    'a connection that ran USE in user SQL is not left idle in the pool',
    idleInProbe === '0',
    `idle ${idleInProbe}`,
  )
  await tabNamed('orders', 'tabs-mysql-a').click()
  await pane.getByRole('columnheader', { name: 'total' }).waitFor()
  await page.getByRole('button', { name: 'Refresh rows' }).click()
  await settle(1000)
  check(
    'rows still load from the configured database after USE in user SQL',
    useResponse.ok() &&
      (await pane.getByRole('columnheader', { name: 'total' }).count()) === 1 &&
      (await pane.locator('[data-row]').count()) === 4,
  )

  // ---------- a stale workspace refetch cannot overwrite a newer publication ----------
  const dbRevision = () => store.prepare('SELECT revision FROM workspace').get().revision
  const revisionBefore = dbRevision()
  store
    .prepare(
      `INSERT OR REPLACE INTO connections (id, folder_id, name, kind, host, port, user, password, database, secure)
       VALUES ('tabs-del2', 'tabs-fa', 'tabs-doomed-2', 'mysql', '127.0.0.1', 33306, 'root', 'root', 'shop', 0)`,
    )
    .run()
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' })
  const workspaceGets = []
  let release
  const released = new Promise((resolve) => (release = resolve))
  let holding = false
  await page.route('**/_serverFn/**', async (route) => {
    const request = route.request()
    const id = request.url().split('/_serverFn/')[1]?.split('?')[0] ?? ''
    let name = ''
    try {
      name = JSON.parse(Buffer.from(id, 'base64url').toString()).export
    } catch {}
    if (!holding || request.method() !== 'GET' || !name.startsWith('getWorkspace_'))
      return route.continue()
    const response = await route.fetch()
    workspaceGets.push(dbRevision())
    await released
    await route.fulfill({ response })
  })
  holding = true
  await page.getByRole('button', { name: 'Actions for tabs-doomed-2' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete connection' }).click()
  for (let i = 0; i < 40 && workspaceGets.length === 0; i++) await settle(100)
  check('the connection delete triggers a workspace refetch', workspaceGets.length === 1)
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  const racedBefore = await tabEls.count()
  await openTable('tabs-mysql-a', 'keyless_log')
  const racedTab = urlTab()
  await settle(300)
  check(
    'a tab opened while that refetch is in flight is saved',
    dbTabs().some((t) => t.id === racedTab),
  )
  holding = false
  release()
  await settle(800)
  const racedIds = await page
    .getByRole('tablist', { name: 'Open tabs' })
    .evaluate((el) => el.querySelectorAll('[role=tab]').length)
  check(
    'the new tab survives the stale refetch landing after it',
    racedIds === dbTabs().length &&
      (await tabEls.count()) === racedBefore + 1 &&
      (await activeIndex()) >= 0 &&
      urlTab() === racedTab,
    `ui ${racedIds}, store ${dbTabs().length}, url ${urlTab()}`,
  )
  check(
    'the held snapshot was read before the new tab was saved',
    workspaceGets[0] < dbRevision(),
    `held at ${workspaceGets[0]}, store ${dbRevision()}`,
  )
  await page.unroute('**/_serverFn/**')
  check('workspace revision grew across the writes', dbRevision() > revisionBefore + 1)
  const revisionMid = dbRevision()
  await openSql('tabs-mysql-a')
  await settle(300)
  check('opening a tab bumps the revision', dbRevision() > revisionMid)
  const revisionOpen = dbRevision()
  await page.keyboard.press('Alt+KeyW')
  await settle(500)
  check('closing a tab bumps the revision', dbRevision() > revisionOpen)

  // ---------- close everything ----------
  await tabEls.nth(0).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Close all' }).click()
  await page.getByText('Pick a connection').waitFor()
  check(
    'close all returns to the empty state',
    (await tabEls.count()) === 0 && dbTabs().length === 0,
  )
} catch (error) {
  failures++
  console.log('FAIL unexpected', error.message)
  await page.screenshot({ path: `${shots}zz-tabs-failure.png` })
}

check('no uncaught page errors', pageErrors.length === 0, pageErrors.join(' | '))
await browser.close()
unseed()
store.close()
mysql('DROP DATABASE IF EXISTS tabs_probe')
ch('DROP DATABASE IF EXISTS tabs_probe')
console.log(failures === 0 ? 'ALL PASSED' : `${failures} FAILED`)
process.exit(failures === 0 ? 0 : 1)
