// Drives the Redis browser and console end to end against a throwaway server and the Redis Stack
// container from dev/db-up.sh (port 16380):
// DB_PLAYER_DATA=/tmp/dbp-scratch/redis/db.sqlite vp dev --port 3701
// BASE_URL=http://localhost:3701 node dev/redis-check.mjs
import { mkdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright'

const BASE = process.env.BASE_URL ?? 'http://localhost:3701'
const REDIS_PORT = process.env.REDIS_PORT ?? '16380'
const appDb = process.env.DB_PLAYER_DATA ?? '/tmp/dbp-scratch/redis/db.sqlite'
const shots = new URL('./screenshots/', import.meta.url).pathname
mkdirSync(shots, { recursive: true })

let failures = 0
let passes = 0
function check(name, ok, detail = '') {
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${String(detail).slice(0, 120)})` : ''}`,
  )
  if (ok) passes++
  else failures++
}

await fetch(BASE)
const store = new DatabaseSync(appDb)
store.exec(
  "DELETE FROM tabs WHERE connection_id IN (SELECT id FROM connections WHERE name = 'redis-dev'); DELETE FROM connections WHERE name = 'redis-dev'; UPDATE workspace SET active_tab_id = NULL WHERE active_tab_id NOT IN (SELECT id FROM tabs)",
)
store.close()

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const pageErrors = []
page.on('pageerror', (e) => pageErrors.push(e.message))
const shot = (name) => page.screenshot({ path: `${shots}redis-${name}.png` })

const explorer = page.getByRole('navigation', { name: 'Explorer' })
const keyList = page.getByRole('listbox', { name: 'Keys' })
const status = page.locator('[role=tabpanel]:visible')
const value = page.getByLabel('Value', { exact: true })

async function until(read, ok, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs
  let v = await read()
  while (!ok(v) && Date.now() < deadline) {
    await page.waitForTimeout(100)
    v = await read()
  }
  return v
}

async function pick(label, option) {
  await page.getByRole('combobox', { name: label }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

async function filterKeys(pattern) {
  await page.getByRole('textbox', { name: 'Key pattern' }).fill(pattern)
}

async function openKey(pattern, label = pattern) {
  await filterKeys(pattern)
  const option = keyList.getByRole('option').filter({ hasText: label }).first()
  await option.waitFor()
  await option.click()
}

const panelText = () => status.innerText()

try {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'New connection' }).first().waitFor()

  // connection dialog
  await page.getByRole('button', { name: 'New connection' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('redis-dev')
  await pick('Type', 'Redis')
  const port = await dialog.locator('input[name=port]').inputValue()
  check('Redis kind sets default port 6379', port === '6379', port)
  check(
    'dialog shows the Redis labels',
    (await dialog.getByText('Username (optional)').count()) === 1 &&
      (await dialog.getByText('Database index').count()) === 1,
  )
  check(
    'database index defaults to 0',
    (await dialog.locator('input[name=database]').inputValue()) === '0',
  )
  await dialog.locator('input[name=database]').fill('9x')
  check(
    'non-digits are dropped from the database index',
    (await dialog.locator('input[name=database]').inputValue()) === '9',
  )
  await dialog.locator('input[name=database]').fill('0')
  await dialog.locator('input[name=port]').fill(REDIS_PORT)
  await dialog.locator('input[name=password]').fill('wrong')
  await dialog.getByRole('button', { name: 'Test connection' }).click()
  const bad = await until(
    () => dialog.getByRole('status').innerText(),
    (t) => !t.startsWith('Testing'),
  )
  check('a wrong password is reported', /WRONGPASS|invalid|NOAUTH|AUTH/i.test(bad), bad)
  await dialog.locator('input[name=password]').fill('redis')
  await dialog.getByRole('button', { name: 'Test connection' }).click()
  const good = await until(
    () => dialog.getByRole('status').innerText(),
    (t) => !t.startsWith('Testing'),
  )
  check(
    'test connection reports the Redis version',
    /^Connected\. Server version \d+\.\d+/.test(good),
    good,
  )
  await shot('dialog')
  await dialog.getByRole('button', { name: 'Create connection' }).click()
  await dialog.waitFor({ state: 'detached' })

  // explorer
  await page.getByRole('link', { name: /redis-dev/ }).click()
  const db0 = explorer.getByRole('button', { name: /^db0/ })
  await db0.waitFor()
  const db0Text = await db0.innerText()
  check('explorer lists db0 with its key count', /db0\s+2\d,\d{3} keys/.test(db0Text), db0Text)
  const db1Text = await explorer.getByRole('button', { name: /^db1/ }).innerText()
  check('explorer lists db1 with its key count', /db1\s+3 keys/.test(db1Text), db1Text)
  check(
    'empty dbs are not listed',
    (await explorer.getByRole('button', { name: /^db2/ }).count()) === 0,
  )

  // key browser
  await db0.click()
  await keyList.getByRole('option').first().waitFor()
  const rendered = await keyList.getByRole('option').count()
  check('the key list is virtualized', rendered > 5 && rendered < 80, `${rendered} rows in the DOM`)
  const loaded = () =>
    status
      .getByText(/loaded/)
      .first()
      .innerText()
  check(
    'first SCAN page loads about 200 keys',
    /^2\d\d loaded/.test(await loaded()),
    await loaded(),
  )
  await keyList.evaluate((el) => el.scrollTo({ top: el.scrollHeight }))
  const more = await until(loaded, (t) => Number.parseInt(t.replace(/,/g, ''), 10) > 300)
  check(
    'scrolling to the end pages past the first SCAN page',
    Number.parseInt(more.replace(/,/g, ''), 10) > 300,
    more,
  )
  await shot('keys-loading')

  await filterKeys('str:*')
  await keyList.getByRole('option').filter({ hasText: 'str:plain' }).waitFor()
  const strCount = await until(
    () => keyList.getByRole('option').count(),
    (n) => n === 5,
  )
  check('the pattern filters server-side', strCount === 5, `${strCount} str:* keys`)

  await openKey('str:plain')
  await value.waitFor()
  check('string value renders', (await value.innerText()) === 'hello redis')
  check('a key with no TTL says so', (await panelText()).includes('no expiry'))

  await openKey('str:json')
  const pretty = await until(
    () => value.innerText(),
    (t) => t.includes('\n'),
  )
  check('a JSON string is pretty-printed', pretty.includes('  "name": "Ada"'), pretty.slice(0, 40))
  await status.getByRole('button', { name: 'Raw' }).click()
  check('the raw toggle shows the stored text', (await value.innerText()).startsWith('{"id":7'))

  await openKey('str:unicode')
  check(
    'unicode strings round-trip',
    (await until(
      () => value.innerText(),
      (t) => t.length > 0,
    )) === 'héllo wörld, 日本語',
  )

  await openKey('str:binary')
  const hex = await until(
    () => value.innerText(),
    (t) => t.includes('00000000'),
  )
  check('a binary string renders as a hex dump', /00000000\s+00 ff fe 80 41 42 c3/.test(hex), hex)
  check('binary values are flagged', (await panelText()).includes('binary'))

  const started = Date.now()
  await openKey('str:1mb')
  const big = await until(
    () => value.innerText(),
    (t) => t.length > 1000,
    15_000,
  )
  const tick = await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => r(performance.now()))),
  )
  check(
    'a 1 MB string renders capped',
    big.length === 256 * 1024,
    `${big.length} chars in ${Date.now() - started} ms`,
  )
  check('the cap is explained', (await panelText()).includes('Showing the first 256 KB of 1.0 MB'))
  const frame = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const t0 = performance.now()
        requestAnimationFrame(() => resolve(performance.now() - t0))
      }),
  )
  check(
    'the page stays responsive after the 1 MB string',
    frame < 500 && tick > 0,
    `${Math.round(frame)} ms to next frame`,
  )

  await openKey('ttl:week')
  await value.waitFor()
  check(
    'TTL shows on a key with an expiry',
    /TTL\s*6d 23h/.test(await panelText()),
    (await panelText()).match(/TTL[^\n]*/)?.[0],
  )
  check('the key row shows its TTL', /6d 23h/.test(await keyList.innerText()))

  await openKey('key with*', 'key with spaces')
  check(
    'a key with spaces and unicode opens',
    (await until(
      () => value.innerText(),
      (t) => t.length > 0,
    )) === 'value of the odd key',
  )

  await filterKeys('bin*')
  const binKey = keyList
    .getByRole('option')
    .filter({ hasText: /bin.*k/ })
    .first()
  await binKey.waitFor()
  const binLabel = await binKey.innerText()
  check('a binary key shows escaped bytes', binLabel.includes('\\x00\\xff'), binLabel)
  await binKey.click()
  check(
    'a binary key opens and is flagged',
    (await until(
      () => value.innerText(),
      (t) => t.length > 0,
    )) === 'value of a binary key' && (await panelText()).includes('binary key'),
  )

  await openKey('hash:big')
  await status.getByText(/of 5,000 items loaded/).waitFor()
  check(
    'a hash renders in the grid with its total',
    (await status.getByText(/\d+ of 5,000 items loaded/).innerText()).startsWith('200 of'),
    await status.getByText(/of 5,000 items/).innerText(),
  )
  {
    const row0 = await status.locator('[data-row="0"]').innerText()
    check('hash rows show field and value', /field:\d{4}\s+value \d+/.test(row0), row0)
  }
  await status.getByRole('button', { name: 'Load more' }).click()
  check(
    'Load more pages the hash',
    (
      await until(
        () => status.getByText(/of 5,000 items loaded/).innerText(),
        (t) =>
          t.startsWith('4') || t.startsWith('3') || (t.startsWith('2') && !t.startsWith('200')),
      )
    ).length > 0 &&
      !(await status.getByText(/of 5,000 items loaded/).innerText()).startsWith('200 of'),
  )
  await shot('value-hash')

  await openKey('hash:small')
  await status.locator('[data-row="2"]').waitFor()
  check(
    'a binary hash value shows as hex',
    (await status.locator('[data-row]').allInnerTexts()).some((t) => t.includes('0xdeadbeef')),
  )

  await openKey('list:big')
  await status.getByText(/of 1,000 items loaded/).waitFor()
  check(
    'a list shows its indexes and total',
    (await status.locator('[data-row="1"]').innerText()).replace(/\s+/g, ' ').includes('1 item 1'),
  )

  await openKey('set:colors')
  await status.getByText(/of 5 items loaded/).waitFor()
  check(
    'a set shows its members',
    (await status.locator('[data-row]').allInnerTexts()).join(' ').includes('magenta'),
  )

  await openKey('zset:scores')
  await status.getByText(/of 4 items loaded/).waitFor()
  const zrows = (await status.locator('[data-row]').allInnerTexts()).join('|').replace(/\s+/g, ' ')
  check('a zset lists members by score', /carol 7.*alice 10.*bob 25\.5.*dave 99/.test(zrows), zrows)

  await openKey('stream:events')
  await status.getByText(/of 300 entries loaded/).waitFor()
  const entry = (await status.locator('[data-row="0"], [data-row="1"]').allInnerTexts()).join('|')
  check(
    'a stream shows ids and field pairs',
    /\d+-\d+/.test(entry) && entry.includes('kind') && entry.includes('even'),
    entry.replace(/\s+/g, ' '),
  )
  await status.getByRole('button', { name: 'Load more' }).click()
  check(
    'the stream loads its last page',
    (
      await until(
        () => status.getByText(/entries loaded/).innerText(),
        (t) => t.startsWith('300 of'),
      )
    ).startsWith('300 of 300'),
  )
  check(
    'the last page removes Load more',
    (await status.getByRole('button', { name: 'Load more' }).count()) === 0,
  )

  await openKey('json:doc')
  const doc = await until(
    () => value.innerText(),
    (t) => t.includes('emails'),
  )
  check(
    'a JSON document is pretty-printed',
    doc.includes('  "user": {') && doc.includes('"a@x.io"'),
    doc.slice(0, 40),
  )
  check('the JSON type badge shows', (await panelText()).includes('json'))

  // dark and light screenshots of the browser
  await openKey('hash:big')
  await status.getByText(/of 5,000 items loaded/).waitFor()
  await filterKeys('*')
  await until(loaded, (t) => /^2\d\d loaded/.test(t))
  await keyList.getByRole('option').first().waitFor()
  for (const scheme of ['dark', 'light']) {
    await page.emulateMedia({ colorScheme: scheme })
    await page.waitForTimeout(250)
    await shot(`keys-${scheme}`)
  }
  await page.emulateMedia({ colorScheme: 'dark' })

  // a second database
  await explorer.getByRole('button', { name: /^db1/ }).click()
  await page.getByRole('tab', { name: /db1/ }).waitFor()
  check('db1 opens in its own tab', (await page.getByRole('tab').count()) === 2)
  await explorer.getByRole('button', { name: /^db0/ }).click()
  check('opening db0 again focuses its tab', (await page.getByRole('tab').count()) === 2)
  await page.getByRole('tab', { name: /db1/ }).click()
  await keyList.getByRole('option').first().waitFor()
  check('db1 lists its own keys', (await keyList.getByRole('option').count()) === 3)
  await page.getByRole('textbox', { name: 'Database index' }).fill('5')
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await page.getByRole('tab', { name: /db5/ }).waitFor()
  check('any db index can be opened', true)
  await page
    .getByRole('tab', { name: /db5/ })
    .click({ button: 'middle' })
    .catch(() => {})

  // console
  await explorer.getByRole('button', { name: /Console/ }).click()
  await page.getByRole('tab', { name: /Console 1/ }).waitFor()
  const input = page.getByRole('textbox', { name: 'Redis command' })
  await input.fill('hgeta')
  check(
    'typing a command name suggests completions',
    (await page.getByRole('option', { name: 'HGETALL' }).count()) === 1,
  )
  await input.press('Tab')
  check('Tab accepts the suggestion', (await input.inputValue()) === 'HGETALL ')
  await input.fill('PING')
  await input.press('Enter')
  const out = page.getByLabel('Console output')
  await out.getByText('"PONG"').waitFor()
  check('PING replies', true)
  await input.fill('HGETALL hash:small')
  await input.press('Enter')
  await out.getByText('"\\xde\\xad\\xbe\\xef"').waitFor()
  const hgetall = await out.innerText()
  check(
    'HGETALL prints field and value pairs',
    /1\) "name"\s+2\) "Ada"/.test(hgetall),
    hgetall.replace(/\n/g, '|'),
  )
  await input.fill('GET nothing:here')
  await input.press('Enter')
  await out.getByText('(nil)').waitFor()
  check('a missing key replies (nil)', true)
  await input.fill('SELECT 1')
  await input.press('Enter')
  await out.getByText(/SELECT is not on the read-only list/).waitFor()
  check('SELECT is refused with the reason', true)
  await input.fill('HGETALL str:plain')
  await input.press('Enter')
  await out.getByText(/WRONGTYPE/).waitFor()
  check('a Redis error reply is shown', true)
  await input.press('ArrowUp')
  check('ArrowUp recalls the last command', (await input.inputValue()) === 'HGETALL str:plain')
  check(
    'the console says it is read-only',
    (await page.getByText('Read-only. One command at a time.').count()) === 1,
  )
  for (const write of ['SET console:probe 1', 'DEL str:plain', 'FLUSHALL', 'KEYS bulk:0000*']) {
    await input.fill(write)
    await input.press('Enter')
    await out
      .getByText(new RegExp(`\\(error\\) ${write.split(' ')[0]} is not on the read-only list`))
      .waitFor()
    check(`the console refuses ${write.split(' ')[0]} with the read-only message`, true)
  }
  await input.fill('GET console:probe')
  await input.press('Enter')
  await out.getByText('(nil)').nth(1).waitFor()
  check('nothing was written by the refused commands', true)
  await input.fill('GET str:plain')
  await input.press('Enter')
  await out.getByText('"hello redis"').waitFor()
  check('the refused DEL left str:plain alone', true)
  await input.fill('HGETALL hash:big')
  await input.press('Enter')
  await out.getByText(/HGETALL would return 5,000 items and the limit is 1,000/).waitFor()
  check('the console refuses a read over the size limit', true)
  await input.fill('')
  await page.waitForTimeout(700)
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('tab', { name: /Console 1/ }).waitFor()
  await input.fill('HGETALL hash:small')
  await shot('console-pre')
  await input.press('Enter')
  await out.getByText('"\\xde\\xad\\xbe\\xef"').waitFor()
  for (const scheme of ['dark', 'light']) {
    await page.emulateMedia({ colorScheme: scheme })
    await page.waitForTimeout(250)
    await shot(`console-${scheme}`)
  }
  await page.emulateMedia({ colorScheme: 'dark' })

  // draft persistence
  await input.fill('HLEN hash:big')
  await page.waitForTimeout(800)
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('tab', { name: /Console 1/ }).waitFor()
  check(
    'the console draft survives a reload',
    (await page.getByRole('textbox', { name: 'Redis command' }).inputValue()) === 'HLEN hash:big',
  )

  // the key browser pages by itself and is not held to the console's limit
  await page.getByRole('tab', { name: /db0/ }).click()
  await openKey('hash:big')
  await status.getByText(/of 5,000 items loaded/).waitFor()
  check(
    'the key browser still opens the 5,000-field hash the console refuses',
    (await status.getByText(/\d+ of 5,000 items loaded/).innerText()).startsWith('200 of'),
  )
  await status.getByRole('button', { name: 'Load more' }).click()
  check(
    'and still pages it',
    !(
      await until(
        () => status.getByText(/of 5,000 items loaded/).innerText(),
        (t) => !t.startsWith('200 of'),
      )
    ).startsWith('200 of'),
  )
  // SQL connections are unaffected by Redis
  await page
    .getByRole('tab', { name: /db1/ })
    .click()
    .catch(() => {})
  check('no page errors', pageErrors.length === 0, pageErrors.join(' | '))
} catch (error) {
  console.error(error)
  await shot('failure').catch(() => {})
  check('the run finished without throwing', false, String(error.message ?? error).split('\n')[0])
}
await browser.close()
console.log(`${failures} FAILED, ${passes} passed`)
process.exit(failures ? 1 : 0)
