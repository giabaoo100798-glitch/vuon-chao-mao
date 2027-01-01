import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { launch, ready } from './browser.ts'
import { hasModels } from './helpers.ts'

/** Micro giả phát câu 差不多一年了 lặp lại; nhận dạng và giọng đọc là thật, chỉ Claude là giả lập. */
describe.skipIf(!ready || !hasModels)('phòng nói chuyện trên trình duyệt', () => {
  let x: Awaited<ReturnType<typeof launch>>
  beforeAll(async () => { x = await launch('chabuduo.wav') }, 60000)
  afterAll(() => x?.close())

  it('nhân vật mở lời, người học nói, chữ hiện dần, được đáp lại, mở lại được lịch sử', async () => {
    const [c, p] = await x.open()
    await x.start(p); await x.register(p, 'phong@example.com')
    const tts: string[] = []
    p.on('request', (r) => { if (r.url().includes('/api/speech/tts')) tts.push(new URL(r.url()).searchParams.get('voice') + ':' + new URL(r.url()).searchParams.get('text')) })
    x.f.next = [
      { text: '你学中文多久了？\nVI: Học tiếng Trung bao lâu rồi?\nGOI: 差不多一年了。 | Gần một năm rồi.\nGOI: 我刚开始学。 | Tôi mới bắt đầu.' },
      { text: '一年？我还以为你昨天才开始学。\nVI: Một năm? Cô tưởng em mới học từ hôm qua.\nSUA: 我学了差不多一年了。 | Nói cả câu sẽ rõ hơn | câu thiếu động từ\nGOI: 怎么，我的中文很差吗？ | Sao, tiếng Trung của em tệ lắm à?' },
    ]
    await p.goto(`${x.base}/phong`); await p.getByRole('button', { name: /Cô Chu đanh đá/ }).click(); await p.getByRole('button', { name: 'Vào phòng' }).click()
    await p.getByRole('button', { name: 'Nghe: 你学中文多久了？' }).waitFor()
    await p.getByText('Chạm để nói').waitFor({ timeout: 20000 })
    await p.getByRole('button', { name: 'Gợi ý câu trả lời' }).click(); await p.getByText('Gần một năm rồi.').waitFor()
    await p.getByRole('button', { name: 'Bắt đầu nói' }).click()
    await p.waitForFunction(() => /差|不多|一年/.test(document.querySelector('.livetext')?.textContent ?? ''), undefined, { timeout: 15000 })
    await p.locator('.msg.me', { hasText: '年' }).waitFor({ timeout: 20000 })
    await p.getByRole('button', { name: 'Nghe: 一年？我还以为你昨天才开始学。' }).waitFor()
    await p.getByText('Nên nói').waitFor()
    await p.getByText('Chạm để nói').waitFor({ timeout: 20000 })
    expect(tts).toContain('nu2:一年？'); expect(tts).toContain('nu2:我还以为你昨天才开始学。')
    await p.getByRole('button', { name: 'Chấm phát âm' }).click(); await p.locator('.score').waitFor({ timeout: 15000 })
    await p.getByRole('button', { name: 'Đóng' }).click()
    await p.reload(); await p.getByRole('button', { name: 'Nghe: 一年？我还以为你昨天才开始学。' }).waitFor()
    await c.close()
  }, 90000)

  it('rảnh tay: micro tự mở sau khi nghe xong; lỗi thì gửi lại được; gõ chữ thay cho nói', async () => {
    const [c, p] = await x.open()
    await x.start(p); await x.register(p, 'ranhtay@example.com')
    x.f.next = [{ text: '你好！\nVI: Xin chào!\nGOI: 你好 | Chào' }, { status: 500 }, { text: '很好。\nVI: Tốt lắm.\nGOI: 谢谢 | Cảm ơn' }]
    await p.goto(`${x.base}/phong/moi?ai=quan-ly`); await p.getByText('Chạm để nói').waitFor({ timeout: 20000 })
    await p.getByRole('button', { name: 'Gõ chữ' }).click(); await p.getByLabel('Tin nhắn').fill('我叫安'); await p.getByRole('button', { name: 'Gửi', exact: true }).click()
    await p.getByText('Không kết nối được với Gia sư AI').waitFor()
    await p.getByRole('button', { name: 'Chuyển sang nói' }).click(); await p.getByRole('button', { name: /^Rảnh tay/ }).click()
    await p.getByRole('button', { name: 'Gửi lại' }).click()
    await p.getByRole('button', { name: 'Dừng ghi âm' }).waitFor({ timeout: 20000 })
    await c.close()
  }, 90000)

  it('không có lỗi trên bảng điều khiển', () => { expect(x.errors).toEqual([]) })
})
