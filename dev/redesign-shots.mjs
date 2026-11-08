// Captures the main screens in both themes, then checks theme and layout survive a reload
// and are rendered by the server (no flash). Theme is picked through the Settings dialog.
import { chromium } from 'playwright'

const BASE = process.env.BASE_URL ?? 'http://localhost:3700'
const shots = new URL('./screenshots/', import.meta.url).pathname
const browser = await chromium.launch()
let failures = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
  if (!ok) failures++
}

for (const theme of ['dark', 'light']) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  const shot = (name) => page.screenshot({ path: `${shots}redesign-${theme}-${name}.png` })
  await page.goto(BASE, { waitUntil: 'networkidle' })

  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('dialog').waitFor()
  await page.getByRole('radio', { name: theme === 'dark' ? 'Dark' : 'Light' }).click()
  await page.waitForFunction((t) => document.documentElement.dataset.theme === t, theme)
  await page.waitForTimeout(400)
  await shot('settings')
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  await shot('empty')

  await page.getByRole('link', { name: /mysql-shop/ }).click()
  await page.getByRole('link', { name: 'orders', exact: true }).click()
  await page.locator('[data-row="0"]').waitFor()
  await page.getByRole('checkbox', { name: 'Select row 2' }).click()
  await page.getByRole('checkbox', { name: 'Select row 3' }).click()
  await page.getByRole('link', { name: 'orders', exact: true }).hover()
  await page.waitForTimeout(400)
  await shot('sidebar-table')

  await page.getByRole('link', { name: 'SQL editor' }).click()
  await page
    .getByRole('textbox', { name: 'SQL' })
    .fill('SELECT id, customer_id, total, status FROM shop.orders LIMIT 20')
  await page.keyboard.press('ControlOrMeta+Enter')
  await page.getByText(/\d+ rows ·/).waitFor()
  await page.waitForTimeout(400)
  await shot('sql')

  await page.getByRole('button', { name: 'New connection' }).first().click()
  await page.getByRole('dialog').waitFor()
  await page.waitForTimeout(400)
  await shot('connection-dialog')
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'detached' })

  const sidebar = page.getByRole('complementary')
  const box = await sidebar.boundingBox()
  await page.mouse.move(box.x + box.width, 300)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width + 76, 300, { steps: 6 })
  await page.mouse.up()
  await page.getByRole('link', { name: 'orders', exact: true }).click()
  await page.locator('[data-row="0"]').waitFor()
  await page.waitForTimeout(300)
  await shot('resized')
  const widthAfter = (await sidebar.boundingBox()).width
  check(
    `${theme}: sidebar drag widens it`,
    Math.abs(widthAfter - (box.width + 76)) <= 1,
    `${box.width} -> ${widthAfter}`,
  )

  let html = await (await ctx.request.get(BASE)).text()
  check(`${theme}: server HTML carries data-theme`, html.includes(`data-theme="${theme}"`))
  check(
    `${theme}: server HTML renders the saved width`,
    html.includes(`${Math.round(widthAfter)}px`),
  )
  await page.reload({ waitUntil: 'networkidle' })
  check(
    `${theme}: width kept on reload`,
    Math.abs((await page.getByRole('complementary').boundingBox()).width - widthAfter) <= 1,
  )

  await page.keyboard.press('ControlOrMeta+b')
  await page.getByRole('complementary').waitFor({ state: 'detached' })
  await page.waitForTimeout(100)
  await shot('collapsed')
  html = await (await ctx.request.get(BASE)).text()
  check(`${theme}: collapsed state is server-rendered`, !html.includes('<aside'))
  await page.reload({ waitUntil: 'networkidle' })
  check(`${theme}: collapsed kept on reload`, (await page.getByRole('complementary').count()) === 0)
  await page.keyboard.press('ControlOrMeta+,')
  await page.getByRole('dialog').waitFor()
  check(
    `${theme}: Settings opens while sidebar hidden`,
    (await page.getByRole('dialog').count()) === 1,
  )
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  await page.keyboard.press('ControlOrMeta+b')
  await page.getByRole('complementary').waitFor()
  check(`${theme}: no stray dialog after reopen`, (await page.getByRole('dialog').count()) === 0)
  check(
    `${theme}: width survives collapse and reopen`,
    Math.abs((await page.getByRole('complementary').boundingBox()).width - widthAfter) <= 1,
  )
  await page.getByRole('separator', { name: 'Resize sidebar' }).dblclick()
  await page.waitForTimeout(100)
  check(
    `${theme}: double-click resets width`,
    Math.round((await page.getByRole('complementary').boundingBox()).width) === 264,
  )
  await ctx.close()
}

const sys = await browser.newContext({ colorScheme: 'light' })
const sp = await sys.newPage()
await sp.goto(BASE)
check(
  'system follows OS light',
  (await sp.evaluate(() => getComputedStyle(document.body).backgroundColor)) ===
    'rgb(255, 255, 255)',
)
await sp.emulateMedia({ colorScheme: 'dark' })
check(
  'system follows OS dark',
  (await sp.evaluate(() => getComputedStyle(document.body).backgroundColor)) === 'rgb(0, 0, 0)',
)
await browser.close()
process.exit(failures ? 1 : 0)
