import { execSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import type { Browser, BrowserContext, Page } from 'playwright-core'
import { fakeClaude } from './fake-claude.ts'
import { ROOT, testServer } from './helpers.ts'

/** Chạy giao diện đã dựng với máy chủ thật. Cần `npm run build` và Chromium của Playwright. */
const require = createRequire(import.meta.url)
const load = () => { for (const p of ['playwright', `${execSync('npm root -g').toString().trim()}/playwright`]) try { return require(p) as typeof import('playwright-core') } catch { /* thử tiếp */ } return null }
const pw = load()
export const ready = !!pw && existsSync(join(ROOT, 'app/dist/index.html'))

/** @param mic Tệp trong tests/fixtures phát vào micro giả. */
export async function launch(mic: string) {
  const f = await fakeClaude()
  const s = await testServer({ claude: f.url })
  const base = await s.app.listen({ port: 0, host: '127.0.0.1' })
  const b: Browser = await pw!.chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${join(ROOT, 'tests/fixtures', mic)}`, '--autoplay-policy=no-user-gesture-required'] })
  const errors: string[] = []
  const open = async (o: object = {}): Promise<[BrowserContext, Page]> => {
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, permissions: ['microphone'], serviceWorkers: 'block', hasTouch: true, ...o })
    const p = await c.newPage()
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (m) => { if (m.type() === 'error' && !/status of (4|5)\d\d|ERR_INTERNET|ERR_FAILED|Failed to fetch/.test(m.text())) errors.push(m.text()) })
    return [c, p]
  }
  const start = async (p: Page, level = 'Biết pinyin') => {
    await p.goto(base); await p.getByText('Bắt đầu học').click(); await p.getByRole('radio', { name: new RegExp(`^${level}`) }).click()
    await p.getByText('Tiếp tục').click(); await p.getByText('Nhẹ nhàng').click(); await p.getByRole('heading', { name: 'Hôm nay' }).waitFor()
  }
  const register = async (p: Page, email: string) => {
    await p.goto(`${base}/dang-nhap`); await p.getByText('Chưa có tài khoản').click()
    await p.getByLabel('Tên của bạn').fill('Minh'); await p.getByLabel('Email').fill(email); await p.getByLabel('Mật khẩu').fill('matkhau-123')
    await p.getByRole('button', { name: 'Tạo tài khoản' }).click(); await p.getByText('Chào Minh').first().waitFor()
  }
  return { f, s, b, base, errors, open, start, register, close: async () => { await b.close(); await s.close(); await f.close() } }
}
