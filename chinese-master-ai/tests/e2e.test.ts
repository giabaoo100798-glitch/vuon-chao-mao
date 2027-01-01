import { clipId } from '@cma/core'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { launch, ready } from './browser.ts'
import { hasModels, ROOT } from './helpers.ts'

describe.skipIf(!ready)('ứng dụng trên trình duyệt', () => {
  let x: Awaited<ReturnType<typeof launch>>
  let { open, start, register, base, f, errors } = {} as Awaited<ReturnType<typeof launch>>
  beforeAll(async () => { x = await launch('xuexiao.wav'); ({ open, start, register, base, f, errors } = x) }, 60000)
  afterAll(() => x?.close())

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
      // Đúng hay sai cũng phải có giải thích; câu nào có câu mẫu thì nghe được cả câu và có cách đọc từng từ.
      await p.getByText(/^(Chính xác!|Chưa đúng|\d+ điểm)$/).first().waitFor()
      await p.locator('.why').first().waitFor()
      if (['Điền từ', 'Sắp xếp câu', 'Dịch câu'].includes(kind!)) {
        expect(await p.locator('.why .gloss li').count()).toBeGreaterThan(0)
        expect(await p.locator('.why .gloss li .py').count()).toBeGreaterThan(0)
      }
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

  it('thẻ từ dài: pinyin không gãy giữa âm tiết, không tràn khỏi thẻ', async () => {
    const [c, p] = await open()
    await start(p)
    for (const width of [320, 384]) {
      await p.setViewportSize({ width, height: 800 })
      await p.goto(`${base}/bai/xuong-03?phan=tu`)
      await p.getByLabel('数控机床').first().waitFor()
      const bad = await p.evaluate(() => {
        const card = document.querySelector('.tians')!.closest('.card')!
        const edge = card.getBoundingClientRect().right
        return [...card.querySelectorAll('.py i')].filter((x) => x.getClientRects().length > 1).length + [...card.querySelectorAll('.say, .tians, .py i')].filter((x) => x.getBoundingClientRect().right > edge).length
      })
      expect(bad, `rộng ${width}`).toBe(0)
    }
    await c.close()
  }, 30000)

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

  it('đổi chữ khi luyện viết: hiện đúng nét của chữ mới kể cả khi mạng chậm', async () => {
    const [c, p] = await open()
    await start(p)
    await p.route('**/content/strokes/*.json', async (r) => { await new Promise((ok) => setTimeout(ok, 400)); await r.continue() })
    await p.goto(`${base}/bai/goc-01?phan=viet`)
    const outline = p.locator('g.writer svg g, g.writer g').first()
    await outline.waitFor({ state: 'attached' })
    for (const ch of ['马', '骂', '爸', '妈', '骂']) {
      await p.locator('.scrollx .chip', { hasText: ch }).click()
      const want = (JSON.parse(readFileSync(join(ROOT, `app/public/content/strokes/${ch.codePointAt(0)!.toString(16)}.json`), 'utf8')) as { strokes: string[] }).strokes.length
      await p.getByRole('img', { name: `Chữ ${ch}, ${want} nét` }).waitFor()
      // Ba lớp của hanzi-writer (mẫu mờ, chữ, nét đang tô), mỗi lớp đủ số nét của đúng chữ này.
      expect(await p.locator('g.writer path').count() % want).toBe(0)
      expect(await p.locator('.scrollx .tian').count()).toBe(want)
      const first = await p.locator('g.writer clipPath path, g.writer path').first().getAttribute('d')
      expect(first).toBeTruthy()
    }
    await c.close()
  }, 40000)

  it('viết theo mẫu bằng ngón tay: nhận nét ở mọi chỗ trong khung, không gãy khi có ngón thứ hai', async () => {
    const [c, p] = await open()
    await start(p)
    await p.goto(`${base}/bai/goc-01?phan=viet`)
    await p.locator('.scrollx .chip', { hasText: '骂' }).click()
    await p.getByRole('button', { name: 'Viết theo mẫu' }).click()
    const pad = p.getByTestId('guided')
    await p.getByText('Viết nét 1 theo mẫu mờ.').waitFor()
    await pad.locator('g.writer path').first().waitFor({ state: 'attached' })
    await pad.scrollIntoViewIfNeeded()
    const box = (await pad.boundingBox())!
    const cdp = await c.newCDPSession(p)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', pts: number[][]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x: x!, y: y!, id })) })
    // Góc trống của khung, không có mực nào bên dưới.
    await touch('touchStart', [[box.x + 12, box.y + box.height - 12]])
    await touch('touchMove', [[box.x + 50, box.y + box.height - 20]])
    await touch('touchMove', [[box.x + 90, box.y + box.height - 12]])
    await touch('touchEnd', [])
    await p.getByText('Chưa đúng. Nhìn lại').waitFor({ timeout: 3000 })
    const { medians } = JSON.parse(readFileSync(join(ROOT, 'app/public/content/strokes/9a82.json'), 'utf8')) as { medians: [number, number][][] }
    const k = box.width / 300
    const at = ([x, y]: [number, number]) => [box.x + (14 + (x * 272) / 1024) * k + 5, box.y + (14 + ((900 - y) * 272) / 1024) * k - 5]
    for (const [i, m] of medians.entries()) {
      const palm = [box.x + box.width - 8, box.y + box.height - 8]
      await touch('touchStart', [at(m[0]!)])
      for (const [n, q] of m.slice(1).entries()) await touch(n === 0 && i % 2 ? 'touchStart' : 'touchMove', i % 2 ? [at(q), palm] : [at(q)])
      await touch('touchEnd', [])
      await p.getByText(i < medians.length - 1 ? `Đúng! Tiếp nét ${i + 2}.` : /^Xong!/).waitFor({ timeout: 3000 })
    }
    await c.close()
  }, 40000)

  it('câu ví dụ đọc bằng giọng đóng sẵn khi ở chế độ khách', async () => {
    const [c, p] = await open()
    await start(p)
    const got: string[] = []
    p.on('response', (r) => { if (r.url().includes('/audio/')) got.push(`${r.status()} ${new URL(r.url()).pathname}`) })
    await p.goto(`${base}/bai/goc-01?phan=tu`)
    await p.getByRole('button', { name: 'Nghe: 妈妈骂马吗？' }).first().click()
    await p.waitForTimeout(1500)
    expect(got.map((x) => x.replace(/^20[06]/, 'ok'))).toContain(`ok /audio/c/${clipId('妈妈骂马吗？')}.mp3`)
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
