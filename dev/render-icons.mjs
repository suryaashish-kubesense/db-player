// Renders public/favicon-32.png and public/apple-touch-icon.png from public/favicon.svg.
// The touch icon is full-bleed because iOS rounds the corners itself.
// node dev/render-icons.mjs
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const publicDir = fileURLToPath(new URL('../public/', import.meta.url))
const svg = readFileSync(`${publicDir}favicon.svg`, 'utf8')
const icons = [
  { file: 'favicon-32.png', size: 32, markup: svg },
  { file: 'apple-touch-icon.png', size: 180, markup: svg.replace('rx="14"', 'rx="0"') },
]

const browser = await chromium.launch()
for (const { file, size, markup } of icons) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(
    `<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${markup}`,
  )
  await page.screenshot({ path: `${publicDir}${file}`, omitBackground: true })
  await page.close()
}
await browser.close()
