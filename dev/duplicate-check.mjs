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
CREATE TABLE dupcheck.users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(80) NULL,
  name VARCHAR(60) NOT NULL,
  UNIQUE KEY user_email_key (email)
);
INSERT INTO dupcheck.users (email, name) VALUES
  ('ann@example.com', 'Ann'), ('bob@example.com', 'Bob'), (NULL, 'Dan'), ('cy@example.com', 'Cy');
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

const draftRow = pane.locator('[data-draft]')
const noErrorShown = async () =>
  (await page.getByRole('status').count()) === 0 &&
  (await page.getByRole('alert').count()) === 0 &&
  (await pane.locator('[data-conflict]').count()) === 0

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
  await draftRow.waitFor()
  check(
    'duplicate shows a draft below its source with the same values',
    (await pane.locator('[data-row="3"]').getAttribute('data-draft')) === '' &&
      (await text(3, 0)) === 'auto' &&
      (await text(3, 1)) === original[1] &&
      (await text(3, 2)) === original[2] &&
      (await text(2, 0)) === original[0],
    `${await text(3, 0)} ${await text(3, 1)} ${await text(3, 2)}`,
  )
  check('the draft shows no error, banner or highlight', await noErrorShown())
  check(
    'duplicate inserts nothing',
    mysql('SELECT COUNT(*) FROM dupcheck.items') === '500' &&
      (await pane.getByText(/of 500 ·/).count()) === 1,
  )
  check(
    'the first draft has the keyboard focus',
    await draftRow.evaluate((el) => el === document.activeElement),
  )
  await page.getByRole('button', { name: 'Save row' }).click()
  await pane.getByText(/of 501 ·/).waitFor()
  await draftRow.waitFor({ state: 'detached' })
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
  await draftRow.waitFor()
  await page.getByRole('button', { name: 'Save row' }).click()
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
  await pane.locator('[data-draft]').nth(1).waitFor()
  check(
    'two drafts, each under its own source, nothing inserted',
    (await draftRow.count()) === 2 &&
      (await pane.locator('[data-row="1"]').getAttribute('data-draft')) === '' &&
      (await pane.locator('[data-row="7"]').getAttribute('data-draft')) === '' &&
      (await text(1, 1)) === names[0] &&
      (await text(7, 1)) === names[1] &&
      mysql('SELECT COUNT(*) FROM dupcheck.items') === '502',
  )
  await page.getByRole('button', { name: 'Save row' }).first().click()
  await pane.getByText(/of 503 ·/).waitFor()
  check(
    'saving one draft leaves the other unsaved',
    (await draftRow.count()) === 1 && mysql('SELECT COUNT(*) FROM dupcheck.items') === '503',
  )
  await page.getByRole('button', { name: 'Save row' }).click()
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
    'the last saved copy is selected',
    (await pick(7).isChecked()) && !(await pick(0).isChecked()),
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
  await draftRow.waitFor()
  await page.getByRole('button', { name: 'Save row' }).click()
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

  // ---------- natural key: a refused save turns into an error on the draft ----------
  await openTable('dup-mysql', 'codes')
  await pick(0).click()
  await duplicateButton(1).click()
  await draftRow.waitFor()
  check('no dialog opens for a duplicate', (await page.getByRole('dialog').count()) === 0)
  check(
    'the draft sits directly below its source with the same values',
    (await text(0, 0)) === 'alpha' &&
      (await text(1, 0)) === 'alpha' &&
      (await text(1, 1)) === 'First' &&
      (await pane.locator('[data-row="1"]').getAttribute('data-draft')) === '',
  )
  check('no error is shown before Save', await noErrorShown())
  check('nothing was inserted', mysql('SELECT COUNT(*) FROM dupcheck.codes') === '2')
  check('a draft cannot be selected', (await pick(1).count()) === 0)
  await page.getByRole('button', { name: 'Save row' }).click()
  await page.getByRole('status').waitFor()
  check(
    'only the key cell is marked as conflicting after Save',
    (await cell(1, 0).getAttribute('data-conflict')) === '' &&
      (await cell(1, 1).getAttribute('data-conflict')) === null,
  )
  check(
    'the database message is readable',
    /Duplicate entry/i.test(await page.getByRole('status').innerText()) &&
      /could not be saved/.test(await page.getByRole('status').innerText()),
  )
  check('the refused save inserted nothing', mysql('SELECT COUNT(*) FROM dupcheck.codes') === '2')
  await cell(1, 0).dblclick()
  const codeInput = page.getByRole('textbox', { name: 'Edit code' })
  await codeInput.fill('alpha-2')
  await codeInput.press('Enter')
  await draftRow.waitFor({ state: 'detached' })
  await settle()
  check(
    'saving with a new key inserts the row',
    mysql("SELECT label FROM dupcheck.codes WHERE code = 'alpha-2'") === 'First',
  )
  check(
    'the saved draft is a normal copy below its source',
    (await text(0, 0)) === 'alpha' &&
      (await text(1, 0)) === 'alpha-2' &&
      (await text(1, 1)) === 'First',
  )
  check('the status line is gone', (await page.getByRole('status').count()) === 0)

  // ---------- unique email next to an auto-increment id ----------
  await openTable('dup-mysql', 'users')
  await pane.getByText(/of 4 ·/).waitFor()
  await page.emulateMedia({ colorScheme: 'light' })
  await pick(0).click()
  await duplicateButton(1).click()
  await draftRow.waitFor()
  check(
    'draft has the same values, id shown as auto',
    (await text(1, 0)) === 'auto' &&
      (await text(1, 1)) === 'ann@example.com' &&
      (await text(1, 2)) === 'Ann' &&
      (await text(0, 1)) === 'ann@example.com',
    `${await text(1, 0)} ${await text(1, 1)} ${await text(1, 2)}`,
  )
  check('the unchanged duplicate shows no error, banner or highlight', await noErrorShown())
  check('the database still has 4 users', mysql('SELECT COUNT(*) FROM dupcheck.users') === '4')
  check(
    'the new draft has the keyboard focus',
    await draftRow.evaluate((el) => el === document.activeElement),
  )
  await settle(300)
  await page.screenshot({ path: `${shots}/duplicate-draft-new-light.png` })
  await page.emulateMedia({ colorScheme: 'dark' })
  await settle(300)
  await page.screenshot({ path: `${shots}/duplicate-draft-new-dark.png` })

  await page.keyboard.press('Escape')
  await draftRow.waitFor({ state: 'detached' })
  check(
    'Escape removes the draft and inserts nothing',
    mysql('SELECT COUNT(*) FROM dupcheck.users') === '4',
  )
  check('the source row is untouched', (await text(1, 1)) === 'bob@example.com')

  await duplicateButton(1).click()
  await draftRow.waitFor()
  await page.getByRole('button', { name: 'Discard row' }).click()
  await draftRow.waitFor({ state: 'detached' })
  check('the x action discards the draft', mysql('SELECT COUNT(*) FROM dupcheck.users') === '4')

  // Save without fixing: the error and the conflicting cell appear only now
  await duplicateButton(1).click()
  await draftRow.waitFor()
  await page.getByRole('button', { name: 'Save row' }).click()
  await page.getByRole('status').waitFor()
  check(
    'a refused save keeps the draft and marks the email cell',
    (await draftRow.count()) === 1 &&
      (await cell(1, 1).getAttribute('data-conflict')) === '' &&
      (await cell(1, 0).getAttribute('data-conflict')) === null &&
      (await cell(1, 2).getAttribute('data-conflict')) === null &&
      mysql('SELECT COUNT(*) FROM dupcheck.users') === '4',
  )
  check(
    'the status line names the key',
    /Duplicate entry 'ann@example.com' for key '(users\.)?user_email_key'/.test(
      await page.getByRole('status').innerText(),
    ),
  )
  await settle(300)
  await page.screenshot({ path: `${shots}/duplicate-draft-failed-dark.png` })
  await page.emulateMedia({ colorScheme: 'light' })
  await settle(300)
  await page.screenshot({ path: `${shots}/duplicate-draft-failed-light.png` })

  // edit two cells, then save with the Save action
  await cell(1, 2).dblclick()
  await page.getByRole('textbox', { name: 'Edit name' }).fill('Ann II')
  await cell(1, 1).dblclick()
  check(
    'leaving a cell keeps the edit in the draft',
    (await text(1, 2)) === 'Ann II',
    await text(1, 2),
  )
  const emailInput = page.getByRole('textbox', { name: 'Edit email' })
  await emailInput.fill('ann2@example.com')
  await page.getByRole('columnheader').first().focus()
  check(
    'still unsaved after leaving the editor',
    mysql('SELECT COUNT(*) FROM dupcheck.users') === '4',
  )
  await page.getByRole('button', { name: 'Save row' }).click()
  await draftRow.waitFor({ state: 'detached' })
  await settle()
  const saved = mysql(
    "SELECT CONCAT(id, '|', email, '|', name) FROM dupcheck.users WHERE email = 'ann2@example.com'",
  )
  check('Save inserts the edited row', /^\d+\|ann2@example.com\|Ann II$/.test(saved), saved)
  check(
    'the saved draft is a normal copy under its source, with the new id',
    (await text(0, 1)) === 'ann@example.com' &&
      (await text(1, 0)) === saved.split('|')[0] &&
      (await text(1, 1)) === 'ann2@example.com',
  )
  check('the saved copy is highlighted', await flashing(1))
  check('the status line is gone after the save', (await page.getByRole('status').count()) === 0)
  await settle(1800)

  // Escape in the cell editor cancels the edit and keeps the draft
  await page.getByRole('button', { name: 'Refresh rows' }).click()
  await settle(800)
  await pick(0).click()
  await duplicateButton(1).click()
  await draftRow.waitFor()
  await cell(1, 1).dblclick()
  await page.getByRole('textbox', { name: 'Edit email' }).fill('discard-me@example.com')
  await page.keyboard.press('Escape')
  check(
    'Escape in the editor drops the edit, not the draft',
    (await draftRow.count()) === 1 && (await text(1, 1)) === 'ann@example.com',
  )
  await page.keyboard.press('Escape')
  await draftRow.waitFor({ state: 'detached' })
  check('a second Escape discards the draft', (await draftRow.count()) === 0)

  // ---------- several rows: independent drafts ----------
  await page.getByRole('button', { name: 'Refresh rows' }).click()
  await settle(800)
  check('refresh drops drafts', (await draftRow.count()) === 0)
  const before = Number(mysql('SELECT COUNT(*) FROM dupcheck.users'))
  const userNames = []
  for (let i = 0; i < before; i++) userNames.push(await text(i, 2))
  const ann = userNames.indexOf('Ann')
  const dan = userNames.indexOf('Dan')
  const [lo, hi] = [Math.min(ann, dan), Math.max(ann, dan)]
  await pick(ann).click()
  await pick(dan).click()
  await duplicateButton(2).click()
  await pane.locator('[data-draft]').nth(1).waitFor()
  check(
    'two drafts, each under its own source, nothing inserted',
    (await draftRow.count()) === 2 &&
      (await text(ann < dan ? lo + 1 : hi + 2, 2)) === 'Ann' &&
      (await text(ann < dan ? hi + 2 : lo + 1, 2)) === 'Dan' &&
      mysql('SELECT COUNT(*) FROM dupcheck.users') === String(before) &&
      (await noErrorShown()),
  )
  await draftRow.filter({ hasText: 'Dan' }).getByRole('button', { name: 'Save row' }).click()
  await pane.getByText(new RegExp(`of ${before + 1} ·`)).waitFor()
  check(
    'saving Dan inserts only Dan and leaves the other draft quiet',
    mysql("SELECT COUNT(*) FROM dupcheck.users WHERE name = 'Dan'") === '2' &&
      mysql("SELECT COUNT(*) FROM dupcheck.users WHERE name = 'Ann'") === '1' &&
      (await draftRow.count()) === 1 &&
      (await page.getByRole('status').count()) === 0,
  )
  const danId = await text(ann + 3, 0)
  const copyId = await text(ann + 4, 0)
  check(
    'the saved Dan copy sits below Dan with its own id',
    (await text(ann + 3, 2)) === 'Dan' &&
      (await text(ann + 4, 2)) === 'Dan' &&
      copyId !== danId &&
      /^\d+$/.test(copyId),
    `${danId} ${copyId}`,
  )
  await draftRow.filter({ hasText: 'Ann' }).getByRole('button', { name: 'Save row' }).click()
  await page.getByRole('status').waitFor()
  check(
    'saving Ann is refused and only now shows the error',
    mysql("SELECT COUNT(*) FROM dupcheck.users WHERE name = 'Ann'") === '1' &&
      (await draftRow.count()) === 1 &&
      /Duplicate entry/.test(await page.getByRole('status').innerText()),
  )
  await page.getByRole('columnheader', { name: /^name/ }).click()
  await settle(800)
  check('a sort change drops drafts', (await draftRow.count()) === 0)

  // ---------- ClickHouse ----------
  await openTable('dup-ch', 'events')
  await pane.getByText(/of 3 ·/).waitFor()
  await pick(1).click()
  await duplicateButton(1).click()
  await draftRow.waitFor()
  check(
    'clickhouse duplicate inserts nothing',
    ch('SELECT count() FROM dupcheck.events') === '3' && (await noErrorShown()),
  )
  await page.getByRole('button', { name: 'Save row' }).click()
  await pane.getByText(/of 4 ·/).waitFor()
  check('clickhouse row count +1 after Save', ch('SELECT count() FROM dupcheck.events') === '4')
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
