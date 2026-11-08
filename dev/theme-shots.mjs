// Captures the same screens in both themes and checks the theme cookie renders server-side.
import { chromium } from 'playwright'

const BASE = process.env.BASE_URL ?? 'http://localhost:3700'
const shots = new URL('./screenshots/', import.meta.url).pathname
const browser = await chromium.launch()
let failures = 0
const check = (name, ok) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`)
  if (!ok) failures++
}

for (const theme of ['dark', 'light']) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: theme === 'dark' ? 'Dark' : 'Light', exact: true }).click()
  await page.waitForFunction((t) => document.documentElement.dataset.theme === t, theme)

  await page.getByText('mysql-shop').first().click()
  await page.getByText('orders', { exact: true }).first().click()
  await page.getByRole('tab', { name: 'Structure' }).waitFor()
  await page.getByRole('row').nth(1).waitFor()
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${shots}theme-${theme}-table.png` })

  await page.getByText('SQL editor').first().click()
  const editor = page.getByRole('textbox', { name: 'SQL' })
  await editor.fill('SELECT id, customer_id, total, status FROM shop.orders LIMIT 20')
  await page.keyboard.press('ControlOrMeta+Enter')
  await page
    .getByText(/rows?\b/i)
    .first()
    .waitFor()
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${shots}theme-${theme}-sql.png` })

  await page.getByRole('button', { name: 'New connection' }).click()
  await page.getByRole('dialog').waitFor()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${shots}theme-${theme}-dialog.png` })
  await page.keyboard.press('Escape')

  const html = await (await ctx.request.get(BASE)).text()
  check(
    `${theme}: server HTML carries data-theme before any JS`,
    html.includes(`data-theme="${theme}"`),
  )
  await page.reload({ waitUntil: 'commit' })
  await page.waitForFunction(() => document.readyState !== 'loading' || true)
  check(
    `${theme}: attribute present on reload`,
    (await page.evaluate(() => document.documentElement.dataset.theme)) === theme,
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
