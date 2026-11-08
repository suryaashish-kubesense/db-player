// Delays server functions so the loading indicators are visible, and captures them.
import { chromium } from 'playwright'

const BASE = process.env.BASE_URL ?? 'http://localhost:3700'
const shots = new URL('./screenshots/', import.meta.url).pathname
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
await page.goto(BASE)
await page.waitForLoadState('networkidle')
await page.getByText('mysql-shop').first().click()
await page.getByText('Select a table').waitFor()

let delayMs = 0
await page.route(/_serverFn/, async (route) => {
  await new Promise((r) => setTimeout(r, delayMs))
  await route.continue()
})

delayMs = 2500
await page.getByText('orders', { exact: true }).first().click()
await page.waitForTimeout(900)
await page.screenshot({ path: `${shots}loading-route-pending.png` })
await page.getByRole('tab', { name: 'Structure' }).waitFor({ timeout: 10000 })
await page.waitForTimeout(500)

delayMs = 2500
await page.getByRole('button', { name: 'Refresh rows' }).click()
await page.waitForTimeout(900)
await page.screenshot({ path: `${shots}loading-refetch.png` })
await browser.close()
