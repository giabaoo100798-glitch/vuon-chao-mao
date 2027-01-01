// Vẽ biểu tượng: nét chữ 中 (Make Me a Hanzi) trên ô tập viết.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
let pw
try { pw = require('playwright') } catch { pw = require(`${execSync('npm root -g').toString().trim()}/playwright`) }
const root = new URL('../app/', import.meta.url).pathname
const { strokes } = JSON.parse(readFileSync(`${root}public/content/strokes/4e2d.json`, 'utf8'))
const svg = ({ size = 1024, radius = 220, scale = 0.72, bg = true, grid = true }) => {
  const k = scale, o = (1024 - 1024 * k) / 2
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="${size}" height="${size}">${bg ? `<rect width="1024" height="1024" rx="${radius}" fill="#0b6a57"/>` : ''}${grid ? '<path d="M512 110V914M110 512H914" stroke="#fff" stroke-opacity=".28" stroke-width="9" stroke-dasharray="34 30"/>' : ''}<g transform="translate(${o} ${o + 900 * k}) scale(${k} ${-k})">${strokes.map((d, i) => `<path d="${d}" fill="${i === strokes.length - 1 && bg ? '#ffb39f' : '#fff'}"/>`).join('')}</g></svg>`
}
for (const d of ['public/icons', 'assets']) mkdirSync(root + d, { recursive: true })
writeFileSync(`${root}public/icons/icon.svg`, svg({}))
const b = await pw.chromium.launch()
const shot = async (file, size, o) => {
  const p = await b.newPage({ viewport: { width: size, height: size } })
  await p.setContent(`<body style="margin:0;background:transparent">${svg({ size, ...o })}`)
  await p.screenshot({ path: root + file, omitBackground: true }); await p.close()
}
await shot('public/icons/icon-192.png', 192, {}); await shot('public/icons/icon-512.png', 512, {})
await shot('public/icons/maskable-512.png', 512, { radius: 0, scale: 0.56 }); await shot('public/icons/apple-touch-icon.png', 180, { radius: 0 })
await shot('assets/icon-only.png', 1024, { radius: 0 }); await shot('assets/icon-foreground.png', 1024, { bg: false, scale: 0.46, grid: false })
await shot('assets/notify.png', 96, { bg: false, grid: false, scale: 1 })
await b.close()
