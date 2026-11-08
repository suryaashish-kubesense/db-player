// End to end check against the dev server (3700) and the docker databases from dev/db-up.sh.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright'

const BASE = process.env.BASE_URL ?? 'http://localhost:3700'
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

async function settled(read, expected, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs
  let value = read()
  while (value !== expected && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 200))
    value = read()
  }
  return value
}

const appDb =
  process.env.DB_PLAYER_DATA ?? new URL('../data/db-player.sqlite', import.meta.url).pathname
if (existsSync(appDb)) {
  const db = new DatabaseSync(appDb)
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE name IN ('connections', 'folders')")
    .all()
  if (tables.length === 2) {
    db.exec(
      "DELETE FROM tabs WHERE connection_id IN (SELECT id FROM connections WHERE name IN ('mysql-shop','ch-shop'))",
    )
    db.exec(
      "DELETE FROM connections WHERE name IN ('mysql-shop','ch-shop'); DELETE FROM folders WHERE name IN ('Local','Local DBs','Scratch');",
    )
    db.exec(
      'UPDATE workspace SET active_tab_id = NULL WHERE active_tab_id NOT IN (SELECT id FROM tabs)',
    )
  }
  db.close()
}

let failures = 0
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
  if (!ok) failures++
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const pageErrors = []
page.on('pageerror', (e) => pageErrors.push(e.message))
const shot = (name) => page.screenshot({ path: `${shots}${name}.png` })

async function pick(label, option) {
  await page.getByRole('combobox', { name: label }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

async function createConnection({ name, kind, port, user, password, database, folder }) {
  await page.getByRole('button', { name: 'New connection' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill(name)
  if (kind !== 'MySQL') await pick('Type', kind)
  if (folder) await pick('Folder', folder)
  await dialog.locator('input[name=port]').fill(String(port))
  await dialog.locator('input[name=user]').fill(user)
  await dialog.locator('input[name=password]').fill(password)
  await dialog.locator('input[name=database]').fill(database)
  await dialog.getByRole('button', { name: 'Test connection' }).click()
  await dialog.getByRole('status').filter({ hasText: 'Connected' }).waitFor()
  await shot(`connection-form-${kind.toLowerCase()}`)
  await dialog.getByRole('button', { name: 'Create connection' }).click()
  await dialog.waitFor({ state: 'detached' })
}

const pane = page.locator('[role=tabpanel]:visible')
const explorer = page.getByRole('navigation', { name: 'Explorer' })
const table = (name) => explorer.getByRole('button', { name, exact: true })

const cell = (row, col) => pane.locator(`[data-row="${row}"] [role=gridcell]`).nth(col)

async function editCell(row, col, text, ariaName) {
  await cell(row, col).dblclick()
  const input = page.getByRole('textbox', { name: `Edit ${ariaName}` })
  await input.fill(text)
  await input.press('Enter')
  await page.getByRole('textbox', { name: `Edit ${ariaName}` }).waitFor({ state: 'detached' })
}

async function runSql(sql) {
  const editor = page.getByRole('textbox', { name: 'SQL' })
  await editor.fill(sql)
  await editor.press('ControlOrMeta+Enter')
}

try {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'New connection' }).first().waitFor()
  await shot('01-empty')

  // folders
  await page.getByRole('button', { name: 'New folder' }).click()
  await page.getByRole('dialog').getByRole('textbox', { name: 'Name' }).fill('Local')
  await page.getByRole('dialog').getByRole('radio', { name: 'green' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Create folder' }).click()
  await page.getByRole('button', { name: 'Local', exact: false }).first().waitFor()
  check('folder created', (await page.getByText('Local', { exact: true }).count()) > 0)

  await page.getByRole('button', { name: 'Actions for folder Local' }).click()
  await page.getByRole('menuitem', { name: 'Rename / recolor...' }).click()
  await page.getByRole('dialog').getByRole('textbox', { name: 'Name' }).fill('Local DBs')
  await page.getByRole('dialog').getByRole('radio', { name: 'blue' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await page.getByText('Local DBs', { exact: true }).waitFor()
  check('folder renamed and recolored', true)

  await page.getByRole('button', { name: 'New folder' }).click()
  await page.getByRole('dialog').getByRole('textbox', { name: 'Name' }).fill('Scratch')
  await page.getByRole('dialog').getByRole('radio', { name: 'orange' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Create folder' }).click()
  await page.getByText('Scratch', { exact: true }).waitFor()

  // connections
  await createConnection({
    name: 'mysql-shop',
    kind: 'MySQL',
    port: 33306,
    user: 'root',
    password: 'root',
    database: 'shop',
    folder: 'Local DBs',
  })
  await createConnection({
    name: 'ch-shop',
    kind: 'ClickHouse',
    port: 18123,
    user: 'default',
    password: 'ch',
    database: 'shop',
    folder: 'Local DBs',
  })
  check(
    'both connections listed',
    (await page.getByRole('link', { name: /mysql-shop|ch-shop/ }).count()) === 2,
  )
  const chPort = await page
    .getByRole('button', { name: 'New connection' })
    .first()
    .click()
    .then(async () => {
      await pick('Type', 'ClickHouse')
      const v = await page.getByRole('dialog').locator('input[name=port]').inputValue()
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
      return v
    })
  check('kind select sets default port 8123', chPort === '8123', chPort)
  await shot('02-sidebar')

  // edit connection keeps password
  await page.getByRole('button', { name: 'Actions for mysql-shop' }).click()
  await page.getByRole('menuitem', { name: 'Edit...' }).click()
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: 'Name', exact: true })
    .fill('mysql-shop')
  await page.getByRole('dialog').getByRole('button', { name: 'Test connection' }).click()
  await page.getByRole('dialog').getByRole('status').filter({ hasText: 'Connected' }).waitFor()
  check('edit dialog tests with stored password (empty password field)', true)
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await page.getByRole('dialog').waitFor({ state: 'detached' })

  // ---------- MySQL ----------
  await page.getByRole('link', { name: /mysql-shop/ }).click()
  await table('customers').waitFor()
  await table('customers').click()
  await pane.locator('[data-row="0"]').waitFor()
  check(
    'mysql grid shows rows',
    (await cell(0, 1).innerText()) === 'Ada Lovelace',
    await cell(0, 1).innerText(),
  )
  check(
    'mysql header shows type',
    (await page.getByRole('columnheader', { name: /name/ }).first().innerText()).includes(
      'varchar(100)',
    ),
  )
  check('mysql total 1004 rows paginated', (await pane.getByText(/of 1004/).count()) === 1)
  await shot('03-mysql-table')

  await editCell(0, 1, 'Ada Byron', 'name')
  await page.waitForTimeout(600)
  check(
    'mysql inline edit persisted in DB',
    mysql('SELECT name FROM shop.customers WHERE id=1') === 'Ada Byron',
  )

  await cell(0, 1).dblclick()
  await page.getByRole('textbox', { name: 'Edit name' }).fill('Should not save')
  await page.keyboard.press('Escape')
  check(
    'Esc cancels edit',
    mysql('SELECT name FROM shop.customers WHERE id=1') === 'Ada Byron' &&
      (await cell(0, 1).innerText()) === 'Ada Byron',
  )

  await editCell(2, 2, '', 'email')
  await page.waitForTimeout(600)
  check(
    'empty text in nullable column saves NULL',
    mysql('SELECT email IS NULL FROM shop.customers WHERE id=3') === '1',
  )

  await page.getByRole('button', { name: 'Add row' }).click()
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: 'name', exact: true })
    .fill('Inserted Person')
  await page.getByRole('dialog').getByRole('button', { name: 'Insert row' }).click()
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  await page.waitForTimeout(500)
  check(
    'mysql insert row',
    mysql("SELECT COUNT(*) FROM shop.customers WHERE name='Inserted Person'") === '1',
  )

  await page.getByRole('textbox', { name: 'Row filter' }).fill("name = 'Inserted Person'")
  await pane.getByText(/of 1 ·/).waitFor()
  await page.getByRole('checkbox', { name: 'Select row 1' }).click()
  await page.getByRole('button', { name: /^Delete 1 row/ }).click()
  await shot('04-mysql-delete-confirm')
  await page.getByRole('dialog').getByRole('button', { name: 'Delete rows' }).click()
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  await page.waitForTimeout(500)
  check(
    'mysql delete selected row',
    mysql("SELECT COUNT(*) FROM shop.customers WHERE name='Inserted Person'") === '0',
  )

  await page.getByRole('textbox', { name: 'Row filter' }).fill('')
  await page.getByRole('columnheader', { name: /name/ }).first().click()
  await page.waitForTimeout(600)
  check('sort by header', (await cell(0, 1).innerText()).startsWith('Ada'))

  await page.getByRole('checkbox', { name: 'Select row 1', exact: true }).click()
  mysql("INSERT INTO shop.customers (name) VALUES ('AAA stale')")
  await page.getByRole('button', { name: 'Refresh rows' }).click()
  await pane.getByText('AAA stale', { exact: true }).waitFor()
  check(
    'row selection cleared after rows refresh',
    (await page.getByRole('button', { name: /^Delete \d+ rows?/ }).count()) === 0 &&
      !(await page.getByRole('checkbox', { name: 'Select row 1', exact: true }).isChecked()),
  )
  mysql("DELETE FROM shop.customers WHERE name='AAA stale'")

  await page.getByRole('tab', { name: 'Structure' }).click()
  check(
    'structure tab lists columns',
    (await page.getByRole('cell', { name: 'created_at' }).count()) === 1,
  )
  await shot('05-mysql-structure')
  await page.getByRole('tab', { name: 'Data' }).click()

  // composite key table + keyless table
  await table('keyless_log').click()
  await pane.getByText(/Read-only: This table has no primary key/).waitFor()
  check(
    'keyless table disables editing with reason',
    await page.getByRole('button', { name: 'Add row' }).isDisabled(),
  )
  await shot('06-mysql-keyless')

  // explorer filter + Mod+K
  await page.keyboard.press('ControlOrMeta+k')
  await page.getByRole('textbox', { name: 'Filter databases and tables' }).type('order')
  await page.waitForTimeout(500)
  check(
    'explorer filter (debounced)',
    (await table('customers').count()) === 0 && (await table('order_items').count()) === 1,
  )
  await page.getByRole('textbox', { name: 'Filter databases and tables' }).fill('')

  // SQL editor
  await explorer.getByRole('button', { name: /SQL editor/ }).click()
  await runSql('SELECT id, name, country FROM shop.customers ORDER BY id LIMIT 5')
  await pane.getByText(/5 rows ·/).waitFor()
  check('mysql sql editor result + count', true)
  await runSql('SELEKT nope')
  await page.getByRole('alert').waitFor()
  check(
    'mysql sql error shown readable',
    (await page.getByRole('alert').innerText()).includes('SQL syntax'),
    (await page.getByRole('alert').innerText()).slice(0, 80),
  )
  await shot('07-mysql-sql-error')
  await runSql("UPDATE shop.customers SET country='CA' WHERE id=2")
  await pane.getByText(/1 rows affected/).waitFor()
  check('mysql DML via editor', mysql('SELECT country FROM shop.customers WHERE id=2') === 'CA')
  await runSql('SELECT * FROM shop.customers')
  await pane.getByText(/truncated at 1000/).waitFor()
  check('row cap 1000 truncation flag', true)
  await runSql('SELECT 1 AS a UNION SELECT 2')
  await pane.getByText(/2 rows ·/).waitFor()
  const capStarted = Date.now()
  await runSql(
    'SELECT a.column_name FROM information_schema.columns a, information_schema.columns b',
  )
  await pane.getByText(/truncated at 1000/).waitFor({ timeout: 15000 })
  const capMs = Date.now() - capStarted
  check('huge mysql result stops at the cap without buffering', capMs < 5000, `${capMs} ms`)
  await runSql('SELECT 1 AS a UNION SELECT 2 UNION SELECT 3')
  await pane.getByText(/3 rows ·/).waitFor()
  check('mysql pool still serves queries after a capped result', true)
  await shot('08-mysql-sql')

  // ---------- ClickHouse ----------
  await page.getByRole('link', { name: /ch-shop/ }).click()
  await table('events').waitFor()
  await table('events').click()
  await pane.locator('[data-row="0"]').waitFor()
  check(
    'clickhouse grid shows rows',
    (await cell(0, 2).innerText()) === 'user0',
    await cell(0, 2).innerText(),
  )
  check('clickhouse total 2500', (await pane.getByText(/of 2500/).count()) === 1)
  await shot('09-clickhouse-table')

  await editCell(1, 2, 'renamed', 'user')
  const renamed = await settled(() => ch('SELECT user FROM shop.events WHERE id=2'), 'renamed')
  check('clickhouse inline edit persisted (ALTER UPDATE)', renamed === 'renamed', renamed)

  await editCell(2, 4, '', 'amount')
  const isNull = await settled(() => ch('SELECT isNull(amount) FROM shop.events WHERE id=3'), '1')
  check('clickhouse nullable set NULL', isNull === '1', isNull)

  await page.getByRole('button', { name: 'Add row' }).click()
  await page.getByRole('dialog').getByRole('textbox', { name: 'id', exact: true }).fill('99999')
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: 'ts', exact: true })
    .fill('2026-06-01 12:00:00')
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: 'user', exact: true })
    .fill('inserted')
  await page.getByRole('dialog').getByRole('textbox', { name: 'action', exact: true }).fill('buy')
  await page.getByRole('dialog').getByRole('button', { name: 'Insert row' }).click()
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  await page.waitForTimeout(800)
  check(
    'clickhouse insert (JSONEachRow)',
    ch('SELECT count() FROM shop.events WHERE id=99999') === '1',
  )

  await page.getByRole('textbox', { name: 'Row filter' }).fill('id = 99999')
  await pane.getByText(/of 1 ·/).waitFor()
  await page.getByRole('checkbox', { name: 'Select row 1' }).click()
  await page.getByRole('button', { name: /^Delete 1 row/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete rows' }).click()
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  await page.waitForTimeout(800)
  check(
    'clickhouse delete (ALTER DELETE)',
    ch('SELECT count() FROM shop.events WHERE id=99999') === '0',
  )
  await page.getByRole('textbox', { name: 'Row filter' }).fill('')

  await table('log_buffer').click()
  await pane.getByText(/Read-only: Engine Log/).waitFor()
  check('clickhouse non-MergeTree read-only reason', true)
  await shot('10-clickhouse-readonly')

  await explorer.getByRole('button', { name: /SQL editor/ }).click()
  await runSql('SELECT action, count() AS n FROM shop.events GROUP BY action ORDER BY action')
  await pane.getByText(/3 rows ·/).waitFor()
  check('clickhouse sql result', true)
  await runSql('SELECT nope FROM shop.events')
  await page.getByRole('alert').waitFor()
  check(
    'clickhouse sql error shown readable',
    /nope|Unknown/.test(await page.getByRole('alert').innerText()),
  )
  await shot('11-clickhouse-sql')

  // ---------- folder ops ----------
  await page.getByRole('button', { name: 'Actions for mysql-shop' }).click()
  await page.getByRole('menuitem', { name: 'Move to folder' }).hover()
  await page.getByRole('menuitem', { name: 'Scratch' }).click()
  await page.waitForTimeout(500)
  await shot('12-moved')
  await page.getByRole('button', { name: 'Actions for folder Scratch' }).click()
  await page.getByRole('menuitem', { name: 'Delete folder' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete folder' }).click()
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  await page.getByText('Ungrouped', { exact: true }).waitFor()
  check(
    'folder delete moves connection to Ungrouped',
    (await page.getByText('Ungrouped', { exact: true }).count()) === 1,
  )
  await shot('13-ungrouped')

  // restore seed rows touched by the run
  mysql(
    "UPDATE shop.customers SET name='Ada Lovelace' WHERE id=1; UPDATE shop.customers SET email='linus@example.com' WHERE id=3; UPDATE shop.customers SET country='US' WHERE id=2",
  )
  ch("ALTER TABLE shop.events UPDATE user='user1' WHERE id=2 SETTINGS mutations_sync=2")
  ch('ALTER TABLE shop.events UPDATE amount=3.0 WHERE id=3 SETTINGS mutations_sync=2')
} catch (error) {
  failures++
  console.log('FAIL unexpected', error.message)
  await shot('zz-failure')
}

check('no uncaught page errors', pageErrors.length === 0, pageErrors.join(' | '))
await browser.close()
console.log(failures === 0 ? 'ALL PASSED' : `${failures} FAILED`)
process.exit(failures === 0 ? 0 : 1)
