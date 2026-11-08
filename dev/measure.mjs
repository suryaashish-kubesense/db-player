import { chromium } from 'playwright'
const BASE = process.env.BASE_URL ?? 'http://localhost:3700'
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
let t0 = 0
const log = []
page.on('request', (r) => {
  r._s = Date.now()
})
page.on('requestfinished', (r) => {
  const u = r.url().replace(BASE, '')
  if (/\/_serverFn|\.tsx|\.ts\b|stylex/.test(u))
    log.push(`  +${r._s - t0}..+${Date.now() - t0}ms (${Date.now() - r._s}) ${u.slice(0, 80)}`)
})
await page.goto(BASE)
await page.waitForLoadState('networkidle')
async function step(label, action, ready) {
  log.length = 0
  t0 = Date.now()
  await action()
  const urlAt = Date.now() - t0
  await ready.waitFor({ timeout: 15000 })
  console.log(
    `\n== ${label}: click-return +${urlAt}ms, content visible +${Date.now() - t0}ms, url ${page.url().replace(BASE, '')}`,
  )
  log.forEach((l) => console.log(l))
}
await step(
  'click mysql connection',
  () => page.getByText('mysql-shop').first().click(),
  page.getByText('Select a table'),
)
await page.waitForTimeout(800)
await step(
  'click table',
  () => page.getByText('orders', { exact: true }).first().click(),
  page.getByRole('tab', { name: 'Structure' }),
)
await step(
  'click SQL editor',
  () => page.getByText('SQL editor').first().click(),
  page.locator('.cm-editor, textarea').first(),
)
await step(
  'click table again',
  () => page.getByText('orders', { exact: true }).first().click(),
  page.getByRole('tab', { name: 'Structure' }),
)
await browser.close()
