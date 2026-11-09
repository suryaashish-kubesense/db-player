// Drives the foreign-key arrows end to end against a throwaway server and the docker MySQL:
// DB_PLAYER_DATA=/tmp/dbp-scratch/fk/db.sqlite vp dev --port 3701
// BASE_URL=http://localhost:3701 DB_PLAYER_DATA=/tmp/dbp-scratch/fk/db.sqlite node dev/fk-check.mjs
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright'

const BASE = process.env.BASE_URL ?? 'http://localhost:3701'
const appDb = process.env.DB_PLAYER_DATA ?? '/tmp/dbp-scratch/fk/db.sqlite'
const shots = process.env.SHOTS ?? new URL('./screenshots/', import.meta.url).pathname
mkdirSync(shots, { recursive: true })

const mysql = (sql) =>
  execFileSync(
    'docker',
    ['exec', 'dbp-mysql', 'mysql', '-uroot', '-proot', '-N', '-B', '-e', sql],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
  ).trim()

let failures = 0
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
  if (!ok) failures++
}

const D1 = 'aaaaaaaa-1111-4111-8111-111111111111'
const D2 = 'bbbbbbbb-2222-4222-8222-222222222222'
const TRICKY = "it's a \\ test"

await fetch(BASE)

mysql(`
DROP DATABASE IF EXISTS fkcheck;
DROP DATABASE IF EXISTS fkcheck_ref;
CREATE DATABASE fkcheck_ref;
CREATE DATABASE fkcheck;
CREATE TABLE fkcheck_ref.countries (code CHAR(2) PRIMARY KEY, name VARCHAR(40) NOT NULL);
INSERT INTO fkcheck_ref.countries VALUES ('GB', 'United Kingdom'), ('FR', 'France');
CREATE TABLE fkcheck.dashboards (uuid CHAR(36) PRIMARY KEY, title VARCHAR(60) NOT NULL);
INSERT INTO fkcheck.dashboards VALUES ('${D1}', 'Overview'), ('${D2}', 'Latency');
CREATE TABLE fkcheck.panels (
  id INT AUTO_INCREMENT PRIMARY KEY,
  dashboard_uuid CHAR(36) NULL,
  parent_id INT NULL,
  country CHAR(2) NULL,
  title VARCHAR(60) NOT NULL,
  CONSTRAINT fk_panel_dashboard FOREIGN KEY (dashboard_uuid) REFERENCES fkcheck.dashboards (uuid),
  CONSTRAINT fk_panel_parent FOREIGN KEY (parent_id) REFERENCES fkcheck.panels (id),
  CONSTRAINT fk_panel_country FOREIGN KEY (country) REFERENCES fkcheck_ref.countries (code)
);
INSERT INTO fkcheck.panels (dashboard_uuid, parent_id, country, title) VALUES
  ('${D1}', NULL, 'GB', 'root'),
  ('${D2}', 1, NULL, 'child'),
  (NULL, 1, 'FR', 'orphan');
CREATE TABLE fkcheck.tenant_users (
  tenant_id INT NOT NULL, user_no INT NOT NULL, name VARCHAR(40) NOT NULL,
  PRIMARY KEY (tenant_id, user_no)
);
INSERT INTO fkcheck.tenant_users VALUES (1, 1, 'Ann'), (1, 2, 'Bob'), (2, 1, 'Cy');
CREATE TABLE fkcheck.memberships (
  id INT AUTO_INCREMENT PRIMARY KEY,
  tenant_id INT NULL, user_no INT NULL, role VARCHAR(20) NOT NULL,
  CONSTRAINT fk_member_user FOREIGN KEY (tenant_id, user_no) REFERENCES fkcheck.tenant_users (tenant_id, user_no)
);
INSERT INTO fkcheck.memberships (tenant_id, user_no, role) VALUES (1, 2, 'admin'), (2, 1, 'viewer'), (1, NULL, 'half');
CREATE TABLE fkcheck.labels (label VARCHAR(40) PRIMARY KEY, color VARCHAR(10) NOT NULL);
INSERT INTO fkcheck.labels VALUES ('plain', 'red'), ('${TRICKY.replaceAll('\\', '\\\\').replaceAll("'", "''")}', 'blue');
CREATE TABLE fkcheck.tagged (
  id INT AUTO_INCREMENT PRIMARY KEY, label VARCHAR(40) NOT NULL,
  CONSTRAINT fk_tagged_label FOREIGN KEY (label) REFERENCES fkcheck.labels (label)
);
INSERT INTO fkcheck.tagged (label) VALUES ('plain'), ('${TRICKY.replaceAll('\\', '\\\\').replaceAll("'", "''")}');
CREATE TABLE fkcheck.wide (
  id BIGINT UNSIGNED PRIMARY KEY, note VARCHAR(20) NOT NULL
);
INSERT INTO fkcheck.wide VALUES (9007199254740993, 'big'), (9007199254740994, 'bigger');
CREATE TABLE fkcheck.wide_refs (
  id INT AUTO_INCREMENT PRIMARY KEY, wide_id BIGINT UNSIGNED NOT NULL,
  CONSTRAINT fk_wide FOREIGN KEY (wide_id) REFERENCES fkcheck.wide (id)
);
INSERT INTO fkcheck.wide_refs (wide_id) VALUES (9007199254740993), (9007199254740994);
`)

const store = new DatabaseSync(appDb)
const clean = () => {
  store.exec(
    "DELETE FROM tabs WHERE connection_id = 'fk-my'; DELETE FROM connections WHERE id = 'fk-my'; UPDATE workspace SET active_tab_id = NULL WHERE active_tab_id NOT IN (SELECT id FROM tabs)",
  )
}
clean()
store
  .prepare(
    `INSERT INTO connections (id, folder_id, name, kind, host, port, user, password, database, secure)
     VALUES ('fk-my', NULL, 'fk-mysql', 'mysql', '127.0.0.1', 33306, 'root', 'root', 'fkcheck', 0)`,
  )
  .run()

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const pageErrors = []
page.on('pageerror', (e) => pageErrors.push(e.message))

const pane = page.locator('[role=tabpanel]:visible')
const explorer = page.getByRole('navigation', { name: 'Explorer' })
const tabEls = page.getByRole('tablist', { name: 'Open tabs' }).getByRole('tab')
const settle = (ms = 600) => page.waitForTimeout(ms)
const cell = (row, col) => pane.locator(`[data-row="${row}"] [role=gridcell]`).nth(col)
const text = async (row, col) => (await cell(row, col).innerText()).trim()
const arrow = (row, col) => cell(row, col).getByRole('button', { name: /^Open / })
const arrowCount = (row, col) => arrow(row, col).count()
const whereBox = () => pane.getByRole('textbox', { name: 'Row filter' })
const tabTitles = () => tabEls.evaluateAll((els) => els.map((e) => e.innerText.split('\n')[0]))
const activeTitle = () =>
  tabEls.evaluateAll(
    (els) => els.find((e) => e.getAttribute('aria-selected') === 'true')?.innerText.split('\n')[0],
  )
const dataRows = () => pane.locator('[data-row]').count()
const rowsLabel = (n) => pane.getByText(new RegExp(`of ${n} ·`))
const pick = (row) => page.getByRole('checkbox', { name: `Select row ${row + 1}`, exact: true })

async function openFromExplorer(table) {
  await explorer.getByRole('button', { name: table, exact: true }).click()
  await pane.locator('[data-row="0"]').waitFor()
}

async function showTab(title) {
  await tabEls.nth((await tabTitles()).indexOf(title)).click()
  await settle(300)
}

/** The tab shows one row, and the filter box holds the filter. */
async function showsOnly(where, firstCellText, label) {
  await whereBox().waitFor()
  await rowsLabel(1)
    .waitFor({ timeout: 8000 })
    .catch(() => {})
  const box = await whereBox().inputValue()
  const n = await dataRows()
  const first = await text(0, 0)
  check(label, box === where && n === 1 && first === firstCellText, `${box} | ${n} row | ${first}`)
}

try {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.getByRole('link', { name: /fk-mysql/ }).click()
  await explorer.getByText('fk-mysql', { exact: true }).waitFor()

  // ---------- arrows ----------
  await openFromExplorer('panels')
  await rowsLabel(3).waitFor()
  check(
    'arrows show on foreign key cells with a value',
    (await arrowCount(0, 1)) === 1 &&
      (await arrowCount(0, 3)) === 1 &&
      (await arrowCount(1, 2)) === 1,
  )
  check(
    'no arrow on a NULL foreign key cell',
    (await arrowCount(0, 2)) === 0 &&
      (await arrowCount(1, 3)) === 0 &&
      (await arrowCount(2, 1)) === 0,
  )
  check(
    'no arrow on cells outside a foreign key',
    (await arrowCount(0, 0)) === 0 && (await arrowCount(0, 4)) === 0,
  )
  check(
    'the arrow names the target row for a screen reader',
    (await arrow(0, 1).getAttribute('aria-label')) === 'Open dashboards row aaaaaaaa…' &&
      (await arrow(1, 2).getAttribute('aria-label')) === 'Open panels row 1' &&
      (await arrow(0, 3).getAttribute('aria-label')) === 'Open countries row GB',
    await arrow(0, 1).getAttribute('aria-label'),
  )
  const textLeft = (row, col) =>
    cell(row, col).evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el.firstChild)
      return range.getBoundingClientRect().left
    })
  const textBefore = await textLeft(0, 1)
  await page.mouse.move(600, 500)
  await cell(0, 1).hover()
  const textHover = await textLeft(0, 1)
  check(
    'hovering a cell does not move its text',
    textBefore === textHover,
    `${textBefore} ${textHover}`,
  )
  check(
    'the arrow is faint at rest and clearer on hover',
    await (async () => {
      await page.mouse.move(5, 5)
      await settle(300)
      const rest = await arrow(0, 1).evaluate((el) => Number(getComputedStyle(el).opacity))
      await arrow(0, 1).hover()
      await settle(300)
      const over = await arrow(0, 1).evaluate((el) => Number(getComputedStyle(el).opacity))
      return rest < 0.5 && over === 1
    })(),
  )
  await page.screenshot({ path: `${shots}/fk-arrows.png` })

  // a double click and a keyboard Enter on the arrow
  await arrow(0, 1).evaluate((el) =>
    el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })),
  )
  await settle(200)
  check(
    'a double click on the arrow starts no cell edit',
    (await page.getByRole('textbox', { name: /^Edit / }).count()) === 0 &&
      (await activeTitle()) === 'panels',
  )

  // a draft copy has no arrows, its source keeps them
  await pick(0).click()
  await page.getByRole('button', { name: /^Duplicate 1 row$/ }).click()
  await pane.locator('[data-draft]').waitFor()
  check(
    'a draft row has no arrows and its source keeps them',
    (await pane.locator('[data-draft] [role=gridcell]').getByRole('button').count()) === 0 &&
      (await arrowCount(0, 1)) === 1,
  )
  await page.keyboard.press('Escape')
  await pane.locator('[data-draft]').waitFor({ state: 'detached' })
  await pick(0).click()

  // ---------- cross-table ----------
  await arrow(0, 1).click()
  await settle()
  check(
    'a cross-table arrow opens the target table in a new tab after this one',
    (await activeTitle()) === 'dashboards' && (await tabTitles()).join() === 'panels,dashboards',
    (await tabTitles()).join(),
  )
  await showsOnly(`\`uuid\` = '${D1}'`, D1, 'cross-table: WHERE box and grid show exactly the row')
  check(
    'the click did not select or edit the source row',
    await (async () => {
      await showTab('panels')
      return (
        (await pick(0).isChecked()) === false &&
        (await page.getByRole('textbox', { name: /^Edit / }).count()) === 0
      )
    })(),
  )

  // ---------- again, a different value, tab already open ----------
  await arrow(1, 1).click()
  await settle()
  check(
    'the open target tab is reused',
    (await activeTitle()) === 'dashboards' && (await tabTitles()).join() === 'panels,dashboards',
  )
  await showsOnly(`\`uuid\` = '${D2}'`, D2, 'second click updates the filter of the open tab')
  await page.screenshot({ path: `${shots}/fk-followed.png` })

  // ---------- self-referencing ----------
  await showTab('panels')
  await arrow(1, 2).click()
  await settle()
  check(
    'a self-referencing arrow stays in the same tab',
    (await tabTitles()).join() === 'panels,dashboards' && (await activeTitle()) === 'panels',
  )
  await showsOnly('`id` = 1', '1', 'self reference: the filter selects the parent row')
  check('the parent row is the root panel', (await text(0, 4)) === 'root')

  // ---------- keyboard ----------
  await whereBox().fill('')
  await rowsLabel(3).waitFor()
  await arrow(2, 3).focus()
  await page.keyboard.press('Enter')
  await settle()
  check('Enter on a focused arrow follows it', (await activeTitle()) === 'countries')
  await showsOnly(
    "`code` = 'FR'",
    'FR',
    "cross-database: the other database's table opens filtered",
  )
  check(
    'the target tab is in the other database',
    store.prepare("SELECT database FROM tabs WHERE table_name = 'countries'").get()?.database ===
      'fkcheck_ref',
  )

  // ---------- composite ----------
  await openFromExplorer('memberships')
  await rowsLabel(3).waitFor()
  check(
    'a composite key gets an arrow on each of its columns when both parts are set',
    (await arrowCount(0, 1)) === 1 && (await arrowCount(0, 2)) === 1,
  )
  check(
    'a composite key with a NULL part gets no arrow',
    (await arrowCount(2, 1)) === 0 && (await arrowCount(2, 2)) === 0,
  )
  await arrow(0, 2).click()
  await settle()
  check('a composite arrow opens the referenced table', (await activeTitle()) === 'tenant_users')
  await showsOnly('`tenant_id` = 1 AND `user_no` = 2', '1', 'composite: both columns in the filter')
  check(
    'the composite target is the one referenced row',
    (await text(0, 1)) === '2' && (await text(0, 2)) === 'Bob',
  )

  // ---------- quoting ----------
  await openFromExplorer('tagged')
  await rowsLabel(2).waitFor()
  const trickyRow = (await text(0, 1)) === TRICKY ? 0 : 1
  check('the row with the awkward text is on screen', (await text(trickyRow, 1)) === TRICKY)
  await arrow(trickyRow, 1).click()
  await settle()
  const expected = `\`label\` = 'it''s a \\\\ test'`
  await showsOnly(expected, TRICKY, 'a quote and a backslash are escaped')

  // ---------- big integers stay exact ----------
  await openFromExplorer('wide_refs')
  await rowsLabel(2).waitFor()
  await arrow(0, 1).click()
  await settle()
  await showsOnly(
    '`id` = 9007199254740993',
    '9007199254740993',
    'a BIGINT above 2^53 is not rounded',
  )

  // ---------- the filter is part of the tab ----------
  await page.reload({ waitUntil: 'networkidle' })
  await pane.locator('[data-row="0"]').waitFor()
  check(
    'the filter survives a reload',
    (await whereBox().inputValue()) === '`id` = 9007199254740993' && (await dataRows()) === 1,
  )
  await openFromExplorer('wide')
  check(
    'opening a table from the explorer keeps the filter of its open tab',
    (await whereBox().inputValue()) === '`id` = 9007199254740993' && (await dataRows()) === 1,
  )
  await whereBox().fill("`note` = 'bigger'")
  await settle(1200)
  await page.reload({ waitUntil: 'networkidle' })
  await pane.locator('[data-row="0"]').waitFor()
  check(
    'a typed filter is stored too',
    (await whereBox().inputValue()) === "`note` = 'bigger'" && (await text(0, 1)) === 'bigger',
  )

  // ---------- the other drivers ----------
  check('no page errors', pageErrors.length === 0, pageErrors.join(' | '))
} catch (error) {
  console.error(error)
  await page.screenshot({ path: `${shots}/failure.png` })
  failures++
} finally {
  clean()
  mysql('DROP DATABASE IF EXISTS fkcheck; DROP DATABASE IF EXISTS fkcheck_ref')
  await browser.close()
}

console.log(failures === 0 ? 'ALL PASSED' : `${failures} FAILED`)
process.exit(failures === 0 ? 0 : 1)
