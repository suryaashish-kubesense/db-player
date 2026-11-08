// Captures the sidebar, table toolbar and SQL results header in both themes to
// dev/screenshots/numbers-{light,dark}.png, and checks those numbers render in the mono font.
import { chromium } from 'playwright'

const BASE = process.env.BASE_URL ?? 'http://localhost:3700'
const CONNECTION = process.env.CONNECTION ?? 'hyd-mysql'
const shots = new URL('./screenshots/', import.meta.url).pathname
const browser = await chromium.launch()
let failures = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
  if (!ok) failures++
}
const isMono = (locator) =>
  locator.evaluate((el) => {
    const s = getComputedStyle(el)
    return s.fontFamily.includes('Berkeley Mono') && s.fontVariantNumeric === 'tabular-nums'
  })

for (const theme of ['light', 'dark']) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await ctx.addCookies([{ name: 'dbp-theme', value: theme, url: BASE }])
  const page = await ctx.newPage()

  await page.goto(`${BASE}/c/${CONNECTION}/shop/orders`, { waitUntil: 'networkidle' })
  await page.locator('[data-row="0"]').waitFor()
  await page.getByRole('checkbox', { name: 'Select row 2' }).click()
  await page.getByRole('checkbox', { name: 'Select row 3' }).click()
  const deleteButton = page.getByRole('button', { name: /Delete 2 rows/ })
  check(`${theme}: delete count is mono`, await isMono(deleteButton.locator('span span')))
  const range = page.getByText(/ of \d+ · \d+ ms/)
  check(`${theme}: toolbar range is mono`, await isMono(range.locator('span').first()))
  const folderCount = page.locator('button[aria-expanded] span:last-child').first()
  check(`${theme}: folder count is mono`, await isMono(folderCount.locator('span')))
  await page.waitForTimeout(300)
  const table = await page.screenshot({ clip: { x: 0, y: 0, width: 1440, height: 420 } })

  await page.goto(`${BASE}/c/${CONNECTION}/sql`, { waitUntil: 'networkidle' })
  await page.getByRole('textbox', { name: 'SQL' }).fill('SELECT * FROM orders')
  await page.getByRole('button', { name: /Run/ }).click()
  const status = page.getByText(/\d+ rows? · \d+ ms/)
  await status.waitFor()
  check(`${theme}: SQL row count is mono`, await isMono(status.locator('span').first()))
  const header = await page.getByText('Results', { exact: true }).locator('..').boundingBox()
  const sql = await page.screenshot({
    clip: { x: header.x, y: header.y, width: header.width, height: 160 },
  })

  const sheet = await ctx.newPage()
  await sheet.setViewportSize({ width: 1440, height: 720 })
  await sheet.setContent(
    `<body style="margin:0">${[table, sql]
      .map((b) => `<img style="display:block" src="data:image/png;base64,${b.toString('base64')}">`)
      .join('')}</body>`,
  )
  await sheet.screenshot({ path: `${shots}numbers-${theme}.png`, fullPage: true })
  await ctx.close()
}
await browser.close()
process.exit(failures ? 1 : 0)
