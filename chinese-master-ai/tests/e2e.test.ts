import { execSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import type { Browser, BrowserContext, Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fakeClaude, type Fake } from './fake-claude.ts'
import { hasModels, ROOT, testServer } from './helpers.ts'

/** Chạy giao diện đã dựng với máy chủ thật. Cần `npm run build` và Chromium của Playwright. */
const require = createRequire(import.meta.url)
const load = () => { for (const p of ['playwright', `${execSync('npm root -g').toString().trim()}/playwright`]) try { return require(p) as typeof import('playwright-core') } catch { /* thử tiếp */ } return null }
const pw = load()
const ready = !!pw && existsSync(join(ROOT, 'app/dist/index.html'))

describe.skipIf(!ready)('ứng dụng trên trình duyệt', () => {
  let s: Awaited<ReturnType<typeof testServer>>
  let f: Fake
  let b: Browser
  let base: string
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
  beforeAll(async () => {
    f = await fakeClaude()
    s = await testServer({ claude: f.url })
    base = await s.app.listen({ port: 0, host: '127.0.0.1' })
    b = await pw!.chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${join(ROOT, 'tests/fixtures/xuexiao.wav')}`, '--autoplay-policy=no-user-gesture-required'] })
  }, 60000)
  afterAll(async () => { await b?.close(); await s?.close(); await f?.close() })

  it('học bài, làm kiểm tra đủ dạng câu, tiến độ được lưu sau khi tải lại', async () => {
    const [c, p] = await open()
    await start(p)
    await p.goto(`${base}/bai/hsk1-01`); await p.getByRole('button', { name: 'Bắt đầu' }).click()
    await p.getByText('Từ 1 / 14').waitFor()
    for (let i = 0; i < 13; i++) await p.getByRole('button', { name: 'Từ sau' }).click()
    await p.getByText('Bạn đã xem hết 14 từ').waitFor()
    await p.goto(`${base}/kiem-tra/bai/hsk1-01`)
    for (let i = 1; i <= 12; i++) {
      await p.getByText(`Câu ${i} / 12`).waitFor()
      const kind = (await p.getByText(`Câu ${i} / 12`).textContent())!.split('· ')[1]
      if (kind === 'Nói') { await p.getByText('Bỏ qua').click(); continue }
      if (kind === 'Sắp xếp câu') {
        const n = await p.locator('.chips .token').count()
        for (let k = 0; k < n; k++) await p.locator('.chips .token').nth(k).click()
        await p.getByRole('button', { name: 'Kiểm tra' }).click()
      } else if (kind === 'Dịch câu') await p.getByText('Chưa biết').click()
      else await p.locator('.opt').first().click()
      await p.getByText('Giải thích:').waitFor()
      await p.getByRole('button', { name: /Câu tiếp|Xem kết quả/ }).click()
    }
    await p.getByRole('heading', { name: 'Kết quả' }).waitFor()
    await p.goto(`${base}/tien-do`); await p.getByRole('cell', { name: 'Bạn tên là gì?' }).waitFor()
    await p.goto(`${base}/on-tap`); expect(await p.locator('.fig b').first().textContent()).toBe('14')
    await p.goto(`${base}/on-tap/the`)
    for (let i = 0; i < 3; i++) { await p.getByText('Hiện đáp án').click(); await p.getByRole('button', { name: /^Dễ/ }).click() }
    await p.goto(`${base}/on-tap`); expect(await p.locator('.fig b').nth(1).textContent()).toBe('3')
    await c.close()
  }, 60000)

  it('viết chữ: tự viết đúng nét được điểm cao, viết bừa điểm thấp', async () => {
    const [c, p] = await open()
    await start(p)
    await p.goto(`${base}/viet/${encodeURIComponent('十')}`); await p.getByText('Tự viết').click()
    const { medians } = JSON.parse(readFileSync(join(ROOT, 'app/public/content/strokes/5341.json'), 'utf8')) as { medians: [number, number][][] }
    const box = (await p.getByTestId('free-write').boundingBox())!
    const at = ([x, y]: [number, number]) => [box.x + 14 + (x / 1024) * (box.width - 28), box.y + 14 + ((900 - y) / 1024) * (box.width - 28)] as const
    for (const m of medians) { await p.mouse.move(...at(m[0]!)); await p.mouse.down(); for (const q of m.slice(1)) await p.mouse.move(...at(q), { steps: 4 }); await p.mouse.up() }
    await p.getByRole('button', { name: 'Kiểm tra' }).click()
    expect(Number(await p.locator('.score').textContent())).toBeGreaterThan(85)
    await p.getByText('Viết lại').click()
    await p.mouse.move(box.x + 30, box.y + 30); await p.mouse.down(); await p.mouse.move(box.x + 60, box.y + 40, { steps: 4 }); await p.mouse.up()
    await p.getByRole('button', { name: 'Kiểm tra' }).click()
    expect(Number(await p.locator('.score').textContent())).toBeLessThan(60)
    await p.getByText('Viết theo mẫu').click(); await p.getByText('Viết nét 1').waitFor()
    await c.close()
  }, 40000)

  it('luyện nói ngoại tuyến chấm thanh điệu bằng micro', async () => {
    const [c, p] = await open()
    await start(p)
    await p.goto(`${base}/noi?muc=thanh`); await p.getByText('Thanh của âm tiết đầu').waitFor()
    // Giọng mẫu trong micro đọc 学校 (thanh 2 + thanh 4).
    await p.locator('.chips').nth(0).getByRole('button', { name: '2' }).click(); await p.locator('.chips').nth(1).getByRole('button', { name: '4' }).click()
    await p.getByRole('button', { name: 'Bắt đầu nói' }).click()
    await p.locator('.score').waitFor({ timeout: 15000 })
    expect(Number(await p.locator('.score').textContent())).toBeGreaterThan(70)
    await p.getByText('Chưa chấm âm đầu').waitFor()
    await c.close()
  }, 40000)

  it('tài khoản: dữ liệu khách được gộp, máy thứ hai thấy tiến độ, đăng xuất xoá dữ liệu', async () => {
    const [c1, p1] = await open()
    await start(p1)
    await p1.goto(`${base}/on-tap`); await p1.getByText('Thêm 10 từ mới').click(); await p1.getByText('Ôn 10 từ').click()
    await p1.getByText('Hiện đáp án').click(); await p1.getByRole('button', { name: /^Nhớ/ }).click()
    await register(p1, 'dongbo@example.com')
    const [c2, p2] = await open()
    await p2.goto(base); await p2.getByText('Tôi đã có tài khoản').click()
    await p2.getByLabel('Email').fill('dongbo@example.com'); await p2.getByLabel('Mật khẩu').fill('matkhau-123'); await p2.getByRole('button', { name: 'Đăng nhập' }).click()
    await p2.getByText('Chào Minh').first().waitFor(); await p2.goto(`${base}/on-tap`)
    expect(await p2.locator('.fig b').nth(1).textContent()).toBe('1')
    await p2.goto(`${base}/tai-khoan`); await p2.getByText('Đăng xuất').click(); await p2.getByText('Bắt đầu học').waitFor()
    await c1.close(); await c2.close()
  }, 40000)

  it('gia sư AI trả lời theo luồng, dịch có pinyin', async () => {
    const [c, p] = await open()
    await start(p); await register(p, 'giasu@example.com')
    await p.goto(`${base}/gia-su`); await p.getByRole('button', { name: /^Hỏi đáp/ }).click()
    f.next = [{ text: 'Chào em!\n**你好**\nnǐ hǎo\nXin chào' }]
    await p.getByLabel('Tin nhắn').fill('Xin chào nói thế nào?'); await p.getByRole('button', { name: 'Gửi' }).click()
    await p.getByRole('button', { name: 'Nghe: 你好' }).waitFor()
    await p.getByRole('button', { name: 'Quay lại' }).click(); await p.getByRole('link', { name: /Xin chào nói thế nào/ }).waitFor()
    f.next = [{ status: 500 }]
    await p.goto(`${base}/gia-su/moi?che_do=hoi-dap`); await p.getByLabel('Tin nhắn').fill('Câu hỏi'); await p.getByRole('button', { name: 'Gửi' }).click()
    await p.getByText('Không kết nối được với Gia sư AI').waitFor(); expect(await p.getByLabel('Tin nhắn').inputValue()).toBe('Câu hỏi')
    f.next = [{ text: JSON.stringify({ translation: '尺寸不对', hanzi: '尺寸不对', pinyin: 'chǐ cun bú duì', words: [{ hanzi: '尺寸', pinyin: 'chǐ cun', vi: 'kích thước' }], note: '' }) }]
    await p.goto(`${base}/dich`); await p.getByLabel('Nội dung cần dịch').fill('Sai kích thước'); await p.getByRole('button', { name: 'Dịch', exact: true }).last().click()
    await p.getByText('kích thước', { exact: true }).waitFor()
    await c.close()
  }, 40000)

  it.skipIf(!hasModels)('luyện nói với nhận dạng thật, hội thoại bằng giọng nói', async () => {
    const [c, p] = await open()
    await start(p); await register(p, 'noi@example.com')
    await p.goto(`${base}/gia-su/moi?che_do=hoi-thoai`); await p.getByRole('button', { name: 'Bắt đầu nói' }).click()
    await p.locator('.msg.me', { hasText: '学校' }).waitFor({ timeout: 20000 })
    await c.close()
  }, 60000)

  it('học ngoại tuyến sau lần mở đầu tiên', async () => {
    const [c, p] = await open({ serviceWorkers: 'allow' })
    await start(p)
    await p.evaluate(async () => { await navigator.serviceWorker.ready })
    await p.waitForFunction(async () => (await caches.keys()).some((k) => k.includes('precache')) && !!(await caches.match('/content/words/hsk1.json', { ignoreSearch: true })), undefined, { timeout: 30000 })
    await p.reload(); await c.setOffline(true)
    await p.goto(`${base}/bai/hsk1-02?phan=tu`); await p.getByText('Từ 1 / ').waitFor()
    await c.close()
  }, 60000)

  it('không có lỗi nào trên bảng điều khiển trình duyệt', () => { expect(errors).toEqual([]) })
})
