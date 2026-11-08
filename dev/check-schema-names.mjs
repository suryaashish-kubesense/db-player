// Database and table names that collide with Object.prototype keys (`__proto__`, `constructor`).
// Creates them on the docker MySQL from dev/db-up.sh, checks the schema keeps them as data without
// touching Object.prototype, checks the SQL editor offers them, then drops them. Run against a
// throwaway server:
// BASE_URL=http://localhost:3701 DB_PLAYER_DATA=/tmp/scratch.sqlite node dev/check-schema-names.mjs
import { execFileSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright'
import { groupColumns } from '../src/server/drivers/shared.ts'

const BASE = process.env.BASE_URL ?? 'http://localhost:3701'
const appDb = process.env.DB_PLAYER_DATA
if (!appDb) throw new Error('Set DB_PLAYER_DATA to the throwaway server database.')

const mysql = (sql) =>
  execFileSync('docker', ['exec', 'dbp-mysql', 'mysql', '-uroot', '-proot', '-e', sql], {
    stdio: ['ignore', 'ignore', 'ignore'],
  })
const DROP = 'DROP DATABASE IF EXISTS `__proto__`; DROP DATABASE IF EXISTS dbp_names;'

let failures = 0
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
  if (!ok) failures++
}

let schema
try {
  schema = groupColumns([
    { db: '__proto__', tbl: 'polluted', col: 'id', type: 'int' },
    { db: 'dbp_names', tbl: 'constructor', col: 'id', type: 'int' },
    { db: 'dbp_names', tbl: '__proto__', col: 'id', type: 'int' },
  ])
} catch (e) {
  schema = {}
  check('groupColumns accepts a table named constructor', false, e.message)
}
check('Object.prototype stays clean', {}.polluted === undefined)
delete Object.prototype.polluted
check(
  'database __proto__ is kept as data',
  Object.keys(schema).includes('__proto__') &&
    Object.keys(schema['__proto__'] ?? {}).includes('polluted'),
  JSON.stringify(Object.keys(schema)),
)
check(
  'tables constructor and __proto__ are kept as data',
  ['constructor', '__proto__'].every((t) => Array.isArray(schema.dbp_names?.[t])),
)

mysql(
  `${DROP} CREATE DATABASE \`__proto__\`; CREATE TABLE \`__proto__\`.\`polluted\` (id INT);
   CREATE DATABASE dbp_names; CREATE TABLE dbp_names.\`constructor\` (id INT);
   CREATE TABLE dbp_names.\`__proto__\` (id INT);`,
)
const db = new DatabaseSync(appDb)
db.prepare(
  `INSERT OR REPLACE INTO connections (id, folder_id, name, kind, host, port, user, password, database, secure)
   VALUES ('names-mysql', NULL, 'names-mysql', 'mysql', '127.0.0.1', 33306, 'root', 'root', 'shop', 0)`,
).run()
db.close()

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 700 } })
  await page.goto(`${BASE}/c/names-mysql/sql`, { waitUntil: 'networkidle' })

  const editor = page.getByRole('textbox', { name: 'SQL' })
  const popup = page.locator('.cm-tooltip-autocomplete')
  const offers = async (text) => {
    await editor.focus()
    await page.keyboard.press('Escape')
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.press('Delete')
    await page.keyboard.type(text, { delay: 15 })
    await popup.waitFor({ timeout: 4000 }).catch(() => {})
    return popup.locator('.cm-completionLabel').allInnerTexts()
  }
  let got = await offers('SELECT * FROM dbp_names.')
  check(
    'editor offers tables constructor and __proto__',
    got.includes('constructor') && got.includes('__proto__'),
    got.join(','),
  )
  got = await offers('SELECT * FROM `__proto__`.')
  check('editor offers the tables of database __proto__', got.includes('polluted'), got.join(','))
} finally {
  await browser.close()
  mysql(DROP)
}
process.exit(failures ? 1 : 0)
