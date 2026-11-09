// Drives row duplication end to end against a throwaway server and the docker databases:
// DB_PLAYER_DATA=/tmp/dbp-scratch/dup/db.sqlite vp dev --port 3701
// BASE_URL=http://localhost:3701 DB_PLAYER_DATA=/tmp/dbp-scratch/dup/db.sqlite node dev/duplicate-check.mjs
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright'

const BASE = process.env.BASE_URL ?? 'http://localhost:3701'
const appDb = process.env.DB_PLAYER_DATA ?? '/tmp/dbp-scratch/dup/db.sqlite'
const shots = process.env.SHOTS ?? new URL('./screenshots/', import.meta.url).pathname
mkdirSync(shots, { recursive: true })

const mysql = (sql) =>
  execFileSync(
    'docker',
    ['exec', 'dbp-mysql', 'mysql', '-uroot', '-proot', '-N', '-B', '-e', sql],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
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

mysql(`
DROP DATABASE IF EXISTS dupcheck;
CREATE DATABASE dupcheck;
CREATE TABLE dupcheck.items (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(60) NOT NULL,
  qty INT NOT NULL,
  doubled INT AS (qty * 2) STORED,
  meta JSON NULL,
  added DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO dupcheck.items (name, qty, meta)
SELECT CONCAT('item-', n), n, JSON_OBJECT('n', n)
FROM (SELECT a.N + b.N * 10 + c.N * 100 + 1 AS n
  FROM (SELECT 0 N UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9) a,
       (SELECT 0 N UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9) b,
       (SELECT 0 N UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4) c) t;
CREATE TABLE dupcheck.codes (code VARCHAR(20) PRIMARY KEY, label VARCHAR(60) NOT NULL);
INSERT INTO dupcheck.codes VALUES ('alpha', 'First'), ('beta', 'Second');
`)
ch('DROP DATABASE IF EXISTS dupcheck')
ch('CREATE DATABASE dupcheck')
ch(
  'CREATE TABLE dupcheck.events (id UInt64, who String, amount Nullable(Float64)) ENGINE = MergeTree ORDER BY id',
)
ch("INSERT INTO dupcheck.events VALUES (1, 'ann', 1.5), (2, 'bob', NULL), (3, 'cy', 3.25)")

const store = new DatabaseSync(appDb)
const clean = () => {
  store.exec(
    "DELETE FROM tabs WHERE connection_id LIKE 'dup-%'; DELETE FROM connections WHERE id LIKE 'dup-%'; UPDATE workspace SET active_tab_id = NULL WHERE active_tab_id NOT IN (SELECT id FROM tabs)",
  )
}
clean()
for (const [id, name, kind, port, user, password] of [
  ['dup-my', 'dup-mysql', 'mysql', 33306, 'root', 'root'],
  ['dup-ch', 'dup-ch', 'clickhouse', 18123, 'default', 'ch'],
])
  store
    .prepare(
      `INSERT INTO connections (id, folder_id, name, kind, host, port, user, password, database, secure)
       VALUES (?, NULL, ?, ?, '127.0.0.1', ?, ?, ?, 'dupcheck', 0)`,
    )
    .run(id, name, kind, port, user, password)

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const pageErrors = []
page.on('pageerror', (e) => pageErrors.push(e.message))

const pane = page.locator('[role=tabpanel]:visible')
const explorer = page.getByRole('navigation', { name: 'Explorer' })
const cell = (row, col) => pane.locator(`[data-row="${row}"] [role=gridcell]`).nth(col)
const text = async (row, col) => (await cell(row, col).innerText()).trim()
const settle = (ms = 600) => page.waitForTimeout(ms)
const pick = (row) => page.getByRole('checkbox', { name: `Select row ${row + 1}`, exact: true })
const duplicateButton = (n) =>
  page.getByRole('button', { name: new RegExp(`^Duplicate ${n} rows?$`) })

async function openTable(connection, table) {
  await page.getByRole('link', { name: new RegExp(connection) }).click()
  await explorer.getByText(connection, { exact: true }).waitFor()
  await explorer.getByRole('button', { name: table, exact: true }).click()
  await pane.locator('[data-row="0"]').waitFor()
}

async function flashing(row) {
  return page.evaluate(
    (r) =>
      document
        .getAnimations()
        .some(
          (a) =>
            a.animationName !== '' &&
            a.effect?.pseudoElement === '::before' &&
            a.effect.target?.closest?.(`[data-row="${r}"]`),
        ),
    row,
  )
}

async function holdFlash(name, scheme) {
  await page.emulateMedia({ colorScheme: scheme })
  await page.evaluate(() =>
    document.getAnimations().forEach((a) => {
      a.pause()
      a.currentTime = 150
    }),
  )
  await page.screenshot({ path: `${shots}/${name}-${scheme}.png` })
}

try {
  await page.goto(BASE, { waitUntil: 'networkidle' })

  // ---------- MySQL auto-increment ----------
  await openTable('dup-mysql', 'items')
  await pane.getByText(/of 500 ·/).waitFor()
  check(
    'duplicate is offered only with a selection',
    (await page.getByRole('button', { name: /^Duplicate/ }).count()) === 0,
  )

  await page.emulateMedia({ colorScheme: 'dark' })
  const original = [await text(2, 0), await text(2, 1), await text(2, 2)]
  await pick(2).click()
  await duplicateButton(1).click()
  await pane.getByText(/of 501 ·/).waitFor()
  const maxId = mysql('SELECT MAX(id) FROM dupcheck.items')
  const copyRow = [await text(3, 0), await text(3, 1), await text(3, 2)]
  check(
    'copy has a new id from the database',
    copyRow[0] === maxId && Number(maxId) > 500,
    copyRow[0],
  )
  check(
    'copy shows directly below its source with the same values',
    (await text(2, 0)) === original[0] && copyRow[1] === original[1] && copyRow[2] === original[2],
    `${original} -> ${copyRow}`,
  )
  check(
    'database holds the copy, computed column included',
    mysql(
      `SELECT CONCAT(name, '|', qty, '|', doubled, '|', JSON_EXTRACT(meta, '$.n')) FROM dupcheck.items WHERE id IN (${original[0]}, ${maxId}) ORDER BY id`,
    ) ===
      `${original[1]}|${original[2]}|${original[2] * 2}|${original[2]}\n${original[1]}|${original[2]}|${original[2] * 2}|${original[2]}`,
  )
  check('copy is highlighted', await flashing(3))
  check('selection moved to the copy', (await pick(3).isChecked()) && !(await pick(2).isChecked()))
  await holdFlash('duplicated-row', 'dark')
  await page.emulateMedia({ colorScheme: 'dark' })
  await settle(1800)
  check('highlight ends', !(await flashing(3)))
  check(
    'copy stays under its source after the refetch',
    (await text(3, 0)) === maxId && (await text(2, 0)) === original[0],
  )

  // second duplicate in light mode, for the screenshot
  await page.emulateMedia({ colorScheme: 'light' })
  await pick(3).click()
  await pick(0).click()
  await duplicateButton(1).click()
  await pane.getByText(/of 502 ·/).waitFor()
  await holdFlash('duplicated-row', 'light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await settle(1800)

  // ---------- two non-adjacent rows ----------
  await page.getByRole('button', { name: 'Refresh rows' }).click()
  await pane.getByText(/of 502 ·/).waitFor()
  await settle()
  check('refresh returns to server order', (await text(1, 0)) === '2', await text(1, 0))
  const top = [await text(0, 0), await text(5, 0)]
  const names = [await text(0, 1), await text(5, 1)]
  await pick(0).click()
  await pick(5).click()
  await duplicateButton(2).click()
  await pane.getByText(/of 504 ·/).waitFor()
  const a = await text(1, 0)
  const b = await text(7, 0)
  const rowsAfter = []
  for (let i = 0; i < 8; i++) rowsAfter.push(`${await text(i, 0)}:${await text(i, 1)}`)
  const flat = rowsAfter.join(' ')
  check(
    'each copy sits under its own source',
    (await text(0, 0)) === top[0] &&
      Number(a) > 500 &&
      (await text(1, 1)) === names[0] &&
      (await text(6, 0)) === top[1] &&
      Number(b) > Number(a) &&
      (await text(7, 1)) === names[1],
    flat,
  )
  check(
    'both copies are selected',
    (await pick(1).isChecked()) && (await pick(7).isChecked()) && !(await pick(0).isChecked()),
  )
  await settle(1800)

  // ---------- editing and deleting a pinned copy ----------
  const sourceName = await text(0, 1)
  await cell(1, 1).dblclick()
  const input = page.getByRole('textbox', { name: 'Edit name' })
  await input.fill('edited copy')
  await input.press('Enter')
  await input.waitFor({ state: 'detached' })
  await settle(1000)
  check(
    'editing a pinned copy changes only the copy',
    mysql(`SELECT name FROM dupcheck.items WHERE id = ${a}`) === 'edited copy' &&
      mysql(`SELECT name FROM dupcheck.items WHERE id = ${top[0]}`) === sourceName,
  )
  check(
    'the edited copy stays under its source',
    (await text(1, 0)) === a &&
      (await text(1, 1)) === 'edited copy' &&
      (await text(0, 1)) === sourceName,
  )

  if (await pick(7).isChecked()) await pick(7).click()
  if (!(await pick(1).isChecked())) await pick(1).click()
  await page.getByRole('button', { name: /^Delete 1 row$/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete rows' }).click()
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  await settle(1000)
  check(
    'deleting the copy leaves the original',
    mysql(`SELECT COUNT(*) FROM dupcheck.items WHERE id = ${a}`) === '0' &&
      mysql(`SELECT COUNT(*) FROM dupcheck.items WHERE id = ${top[0]}`) === '1',
  )
  check('the other copy is still pinned', (await text(5, 0)) === top[1] && (await text(6, 0)) === b)

  // ---------- page change ----------
  await pick(0).click()
  await duplicateButton(1).click()
  await pane.getByText(/of 504 ·/).waitFor()
  check('copy pinned under row 1', (await text(1, 0)) !== '2')
  await page.getByRole('button', { name: 'Next page' }).click()
  await settle(800)
  await page.getByRole('button', { name: 'Previous page' }).click()
  await settle(800)
  check(
    'page change returns to server order',
    (await text(0, 0)) === '1' && (await text(1, 0)) === '2' && (await text(2, 0)) === '3',
    `${await text(0, 0)} ${await text(1, 0)} ${await text(2, 0)}`,
  )

  // ---------- natural key ----------
  await openTable('dup-mysql', 'codes')
  await pick(0).click()
  await duplicateButton(1).click()
  const dialog = page.getByRole('dialog')
  await dialog.waitFor()
  const error = await dialog.getByRole('alert').innerText()
  check('database error surfaces in the dialog', /Duplicate entry/i.test(error), error)
  check(
    'insert dialog is prefilled with the row',
    (await dialog.getByRole('textbox', { name: 'code', exact: true }).inputValue()) === 'alpha' &&
      (await dialog.getByRole('textbox', { name: 'label', exact: true }).inputValue()) === 'First',
  )
  check('nothing was inserted', mysql('SELECT COUNT(*) FROM dupcheck.codes') === '2')
  await dialog.getByRole('textbox', { name: 'code', exact: true }).fill('alpha-2')
  await dialog.getByRole('button', { name: 'Insert row' }).click()
  await dialog.waitFor({ state: 'detached' })
  await settle()
  check(
    'saving with a new key inserts the row',
    mysql("SELECT label FROM dupcheck.codes WHERE code = 'alpha-2'") === 'First',
  )

  // ---------- ClickHouse ----------
  await openTable('dup-ch', 'events')
  await pane.getByText(/of 3 ·/).waitFor()
  await pick(1).click()
  await duplicateButton(1).click()
  await pane.getByText(/of 4 ·/).waitFor()
  check('clickhouse row count +1', ch('SELECT count() FROM dupcheck.events') === '4')
  check(
    'clickhouse copy shows below its source with the same values',
    (await text(1, 1)) === 'bob' && (await text(2, 1)) === 'bob' && (await text(2, 0)) === '2',
    `${await text(1, 1)} ${await text(2, 1)}`,
  )
  check(
    'clickhouse holds both rows',
    ch("SELECT count() FROM dupcheck.events WHERE id = 2 AND who = 'bob' AND amount IS NULL") ===
      '2',
  )

  check('no page errors', pageErrors.length === 0, pageErrors.join(' | '))
} catch (error) {
  console.error(error)
  await page.screenshot({ path: `${shots}/failure.png` })
  failures++
} finally {
  clean()
  mysql('DROP DATABASE IF EXISTS dupcheck')
  ch('DROP DATABASE IF EXISTS dupcheck')
  await browser.close()
}

console.log(failures === 0 ? 'ALL PASSED' : `${failures} FAILED`)
process.exit(failures === 0 ? 0 : 1)
