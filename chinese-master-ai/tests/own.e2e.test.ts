import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { BrowserContext, Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import files from '../app/src/lib/voice/files.json' with { type: 'json' }
import { launch, ready } from './browser.ts'
import { ROOT } from './helpers.ts'

/**
 * Dùng một mình: không đăng nhập, không gọi máy chủ. Nhận dạng và giọng đọc chạy thật trong trình duyệt;
 * chỉ Claude là giả lập, và mô hình lấy từ models/phone thay vì mạng (`npm run models -- --phone`).
 */
const PHONE = join(ROOT, 'models/phone')
const KEY = `sk-ant-api03-${'x'.repeat(40)}`
const byUrl = new Map(Object.entries(files).flatMap(([g, l]) => l.map((x) => [x.url, join(PHONE, g, x.name)] as const)))

describe.skipIf(!ready || ![...byUrl.values()].every((f) => existsSync(f)))('AI bằng khoá riêng, không máy chủ', () => {
  let x: Awaited<ReturnType<typeof launch>>
  let c: BrowserContext
  let p: Page
  const server: string[] = []
  const keys: Array<string | undefined> = []
  let cut = 1
  beforeAll(async () => {
    x = await launch('chabuduo.wav')
    ;[c, p] = await x.open()
    p.on('request', (r) => { const u = new URL(r.url()); if (u.origin === x.base && u.pathname.startsWith('/api/') && u.pathname !== '/api/health') server.push(u.pathname); if (u.origin === x.base) expect(JSON.stringify(r.headers())).not.toContain(KEY) })
    const cors = { 'access-control-allow-origin': '*' }
    await c.route('https://api.anthropic.com/**', async (r) => {
      keys.push(r.request().headers().authorization)
      const a = await fetch(x.f.url, { method: 'POST', body: r.request().postData() })
      await r.fulfill({ status: a.status, headers: { ...cors, 'content-type': a.headers.get('content-type')! }, body: await a.text() })
    })
    await c.route('https://huggingface.co/**', async (r) => {
      const all = readFileSync(byUrl.get(r.request().url())!)
      const [, a, b] = /bytes=(\d+)-(\d+)/.exec(r.request().headers().range!)!
      // Đứt mạng một lần giữa chừng: phải tự tải lại được.
      if (Number(a) > 0 && cut-- > 0) return r.abort('connectionreset')
      await r.fulfill({ status: 206, headers: cors, body: all.subarray(Number(a), Number(b) + 1) })
    })
    await x.start(p)
  }, 60000)
  afterAll(() => x?.close())

  it('nhập khoá: báo rõ khi chép thiếu hoặc khoá sai, nhận khoá đúng', async () => {
    await p.goto(`${x.base}/toi`); await p.getByRole('link', { name: /AI của bạn/ }).click()
    await p.getByLabel('Khoá của bạn').fill('sk-ant-abc'); await p.getByRole('button', { name: 'Lưu và thử' }).click()
    await p.getByText('Khoá phải bắt đầu bằng sk-ant-').waitFor()
    x.f.next = [{ status: 401 }, { text: 'OK' }]
    await p.getByLabel('Khoá của bạn').fill(` ${KEY}\n`); await p.getByRole('button', { name: 'Lưu và thử' }).click()
    await p.getByText('Khoá Claude API không đúng').waitFor()
    await p.getByRole('button', { name: 'Lưu và thử' }).click()
    await p.getByText('Đã có khoá Claude API').waitFor()
    await p.getByText(/Tháng này: 1 lượt/).waitFor()
  }, 30000)

  it('tải bộ giọng nói rồi nói chuyện với nhân vật bằng micro', async () => {
    await p.getByRole('button', { name: 'Tải về' }).click()
    await p.getByRole('progressbar', { name: 'Đang tải bộ giọng nói' }).waitFor()
    await p.getByText('Đã có bộ giọng nói').waitFor({ timeout: 100000 })
    x.f.next = [
      { text: '你学中文多久了？\nVI: Học tiếng Trung bao lâu rồi?\nGOI: 差不多一年了。 | Gần một năm rồi.' },
      { text: '一年？我还以为你昨天才开始学。\nVI: Một năm? Cô tưởng em mới học từ hôm qua.\nSUA: 我学了差不多一年了。 | Nói cả câu sẽ rõ hơn | câu thiếu động từ\nGOI: 怎么，我的中文很差吗？ | Sao, tiếng Trung của em tệ lắm à?' },
    ]
    await p.evaluate(() => { const w = window as unknown as { heard: number[] }; w.heard = []; const old = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { this.addEventListener('ended', () => w.heard.push(this.duration), { once: true }); return old.call(this) } })
    await p.getByRole('link', { name: 'Gia sư AI' }).click(); await p.getByRole('link', { name: /Phòng nói chuyện/ }).click()
    await p.getByRole('button', { name: /Cô Chu đanh đá/ }).click(); await p.getByRole('button', { name: 'Vào phòng' }).click()
    await p.getByText('Chạm để nói').waitFor({ timeout: 30000 })
    // Câu mở lời được đọc thành tiếng trọn vẹn.
    expect((await p.evaluate(() => (window as unknown as { heard: number[] }).heard)).some((d) => d > 0.8)).toBe(true)
    await p.getByRole('button', { name: 'Bắt đầu nói' }).click()
    await p.waitForFunction(() => /差|不多|一年/.test(document.querySelector('.livetext')?.textContent ?? ''), undefined, { timeout: 20000 })
    await p.locator('.msg.me', { hasText: '年' }).waitFor({ timeout: 20000 })
    await p.getByRole('button', { name: 'Nghe: 一年？我还以为你昨天才开始学。' }).waitFor()
    await p.getByText('Nên nói').waitFor()
    await p.getByText('Chạm để nói').waitFor({ timeout: 30000 })
    expect((await p.evaluate(() => (window as unknown as { heard: number[] }).heard)).length).toBeGreaterThanOrEqual(3)
    await p.getByRole('button', { name: 'Chấm phát âm' }).click(); await p.locator('.score').waitFor({ timeout: 15000 })
    await p.getByText('Máy nghe được').waitFor()
    await p.getByRole('button', { name: 'Đóng' }).click()
    await p.reload(); await p.getByRole('button', { name: 'Nghe: 一年？我还以为你昨天才开始学。' }).waitFor()
  }, 200000)

  it('hỏi gia sư, lưu từ vào sổ ôn, dịch câu, xem và xoá cuộc trò chuyện cũ', async () => {
    x.f.next = [{ tool: 'them_tu_on_tap', input: { tu: ['学校'] } }, { text: '**学校** nghĩa là trường học.' }, { text: JSON.stringify({ translation: '我去学校。', hanzi: '我去学校。', pinyin: 'wǒ qù xuéxiào', words: [], note: '' }) }]
    await p.goto(`${x.base}/gia-su/moi`); await p.getByLabel('Tin nhắn').fill('学校 là gì?'); await p.getByRole('button', { name: 'Gửi', exact: true }).click()
    await p.getByText('Đã thêm vào sổ ôn: 学校').waitFor(); await p.getByText('nghĩa là trường học').waitFor()
    await p.goto(`${x.base}/dich`); await p.getByLabel('Nội dung cần dịch').fill('Tôi đi học.'); await p.getByRole('button', { name: 'Dịch', exact: true }).last().click()
    await p.getByText('我去学校。').first().waitFor()
    await p.goto(`${x.base}/gia-su`); p.once('dialog', (d) => void d.accept())
    await p.getByRole('button', { name: 'Xoá 学校 là gì?' }).click(); await p.getByRole('button', { name: 'Xoá 学校 là gì?' }).waitFor({ state: 'detached' })
    expect(await p.getByRole('button', { name: /^Xoá / }).count()).toBe(1)
  }, 60000)

  it('không gọi máy chủ, khoá chỉ gửi tới Claude, không có lỗi trên bảng điều khiển', () => {
    expect(server).toEqual([])
    expect(new Set(keys)).toEqual(new Set([`Bearer ${KEY}`]))
    // Chỉ có lần đứt mạng cố ý lúc tải.
    expect(x.errors.filter((e) => !e.includes('ERR_CONNECTION_RESET'))).toEqual([])
  })
})
