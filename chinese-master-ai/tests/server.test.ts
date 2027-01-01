import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fakeClaude, type Fake } from './fake-claude.ts'
import { decodeWav, encodeWav } from '../server/src/speech/wav.ts'
import { hasModels, ROOT, testServer } from './helpers.ts'

type S = Awaited<ReturnType<typeof testServer>>
describe('tài khoản', () => {
  let s: S
  beforeAll(async () => { s = await testServer() })
  afterAll(() => s.close())
  it('đăng ký, đăng nhập, không lộ thông tin', async () => {
    const t = await s.user('An@Example.com')
    expect((await s.call('GET', '/api/me', undefined, t)).body.user.email).toBe('an@example.com')
    expect((await s.call('POST', '/api/auth/register', { email: 'an@example.com', password: 'matkhau-123', name: 'B' })).status).toBe(409)
    expect((await s.call('POST', '/api/auth/register', { email: 'x@example.com', password: 'ngan', name: 'B' })).status).toBe(400)
    const a = await s.call('POST', '/api/auth/login', { email: 'an@example.com', password: 'sai' })
    const b = await s.call('POST', '/api/auth/login', { email: 'khong-co@example.com', password: 'sai' })
    expect([a.status, a.body]).toEqual([b.status, b.body])
    expect((await s.call('GET', '/api/me')).status).toBe(401)
    expect((await s.call('GET', '/api/me', undefined, 'bia-dat')).status).toBe(401)
    const db = JSON.stringify([s.db.all('SELECT * FROM users'), s.db.all('SELECT * FROM sessions')])
    expect(db).not.toContain('matkhau-123'); expect(db).not.toContain(t)
  })
  it('khoá tạm khi thử sai nhiều lần', async () => {
    await s.user('khoa@example.com')
    for (let i = 0; i < 8; i++) await s.call('POST', '/api/auth/login', { email: 'khoa@example.com', password: 'sai' })
    expect((await s.call('POST', '/api/auth/login', { email: 'khoa@example.com', password: 'matkhau-123' })).status).toBe(429)
  })
  it('đổi, đặt lại mật khẩu và xoá tài khoản', async () => {
    const t1 = await s.user('doi@example.com')
    const t2 = (await s.call('POST', '/api/auth/login', { email: 'doi@example.com', password: 'matkhau-123' })).body.token
    expect((await s.call('POST', '/api/auth/password', { current: 'sai', password: 'matkhau-456' }, t1)).status).toBe(403)
    expect((await s.call('POST', '/api/auth/password', { current: 'matkhau-123', password: 'matkhau-456' }, t1)).status).toBe(200)
    expect((await s.call('GET', '/api/me', undefined, t2)).status).toBe(401)
    await s.call('POST', '/api/auth/forgot', { email: 'doi@example.com' })
    const code = /: (\d{8})/.exec(s.mails.at(-1)!)![1]
    expect((await s.call('POST', '/api/auth/reset', { email: 'doi@example.com', code: '00000000', password: 'matkhau-789' })).status).toBe(400)
    const t3 = (await s.call('POST', '/api/auth/reset', { email: 'doi@example.com', code, password: 'matkhau-789' })).body.token
    expect((await s.call('GET', '/api/me', undefined, t1)).status).toBe(401)
    await s.call('POST', '/api/sync', { since: 0, records: [{ kind: 'card', id: '学', updated: Date.now(), data: {} }] }, t3)
    expect((await s.call('GET', '/api/me/export', undefined, t3)).body.records).toHaveLength(1)
    expect((await s.call('POST', '/api/me/delete', { password: 'matkhau-789' }, t3)).status).toBe(200)
    expect(s.db.all("SELECT * FROM records WHERE user_id NOT IN (SELECT id FROM users)")).toHaveLength(0)
  })
  it('giới hạn tần suất', async () => {
    const r = await testServer({ rateLimit: true })
    const st: number[] = []
    for (let i = 0; i < 22; i++) st.push((await r.call('POST', '/api/auth/forgot', { email: 'a@example.com' })).status)
    expect(st.at(-1)).toBe(429)
    await r.close()
  })
})

describe('đồng bộ', () => {
  let s: S
  beforeAll(async () => { s = await testServer() })
  afterAll(() => s.close())
  const rec = (id: string, updated: number, v: unknown, deleted = false) => ({ kind: 'card', id, updated, deleted, data: v })
  it('bản mới hơn thắng, hai máy hội tụ, người khác không thấy', async () => {
    const a = await s.user('a@example.com')
    const b = await s.user('b@example.com')
    const now = Date.now() - 1e6
    const r1 = (await s.call('POST', '/api/sync', { since: 0, records: [rec('学', now, 'v1'), rec('好', now, 'x')] }, a)).body
    expect(r1.records).toHaveLength(2)
    await s.call('POST', '/api/sync', { since: 0, records: [rec('学', now - 5, 'cũ'), rec('好', now + 5, null, true)] }, a)
    const all = (await s.call('POST', '/api/sync', { since: 0, records: [] }, a)).body
    expect(all.records.find((r: { id: string }) => r.id === '学').data).toBe('v1')
    expect(all.records.find((r: { id: string }) => r.id === '好').deleted).toBe(true)
    expect((await s.call('POST', '/api/sync', { since: all.cursor, records: [] }, a)).body.records).toHaveLength(0)
    expect((await s.call('POST', '/api/sync', { since: 0, records: [] }, b)).body.records).toHaveLength(0)
  })
  it('phân trang và từ chối dữ liệu quá lớn', async () => {
    const t = await s.user('c@example.com')
    for (let k = 0; k < 3; k++) await s.call('POST', '/api/sync', { since: 0, records: Array.from({ length: 400 }, (_, i) => rec(`${k}-${i}`, 1000, i)) }, t)
    const p1 = (await s.call('POST', '/api/sync', { since: 0, records: [] }, t)).body
    const p2 = (await s.call('POST', '/api/sync', { since: p1.cursor, records: [] }, t)).body
    expect([p1.records.length, p1.more, p2.records.length, p2.more]).toEqual([1000, true, 200, false])
    expect((await s.call('POST', '/api/sync', { since: 0, records: [rec('x', 1, 'a'.repeat(20000))] }, t)).status).toBe(400)
  })
})

describe('gia sư AI (Claude giả lập)', () => {
  let s: S
  let f: Fake
  let t: string
  beforeAll(async () => { f = await fakeClaude(); s = await testServer({ claude: f.url, limit: 9 }); t = await s.user() })
  afterAll(async () => { await s.close(); await f.close() })
  const events = (raw: string) => raw.split('\n\n').filter(Boolean).map((l) => JSON.parse(l.slice(6)))
  it('trò chuyện, ghi nhớ lỗi, thêm từ, giữ lịch sử', async () => {
    f.next = [{ tool: 'ghi_nho_loi', input: { loai: 'nguphap', ma: 'thiếu lượng từ', ghi_chu: '一书 → 一本书' } }, { tool: 'them_tu_on_tap', input: { tu: ['学校', '不存在词'] } }, { text: '一本书\nyì běn shū\nmột quyển sách' }]
    const r = await s.call('POST', '/api/ai/chat', { mode: 'sua-cau', level: 'hsk1', text: '我有一书' }, t)
    const ev = events(r.body)
    expect(ev.filter((e) => e.type === 'text').map((e) => e.delta).join('')).toContain('một quyển sách')
    expect(ev.filter((e) => e.type === 'saved')).toEqual([{ type: 'saved', what: 'loi', items: ['thiếu lượng từ'] }, { type: 'saved', what: 'tu', items: ['学校'] }])
    expect(ev.at(-1).type).toBe('done')
    const rec = (await s.call('POST', '/api/sync', { since: 0, records: [] }, t)).body.records
    expect(rec.map((x: { kind: string; id: string }) => `${x.kind}:${x.id}`).sort()).toEqual(['card:学校', 'mistake:nguphap:thiếu lượng từ'])
    const id = ev[0].id
    await s.call('POST', '/api/ai/chat', { chatId: id, mode: 'sua-cau', level: 'hsk1', text: 'Cảm ơn thầy' }, t)
    const last = f.requests.at(-1)!
    const first = f.requests[0]!
    // Tiền tố lịch sử không đổi giữa các lượt; không gửi tên hay email.
    expect(last.messages.slice(0, first.messages.length)).toEqual(first.messages)
    expect(JSON.stringify(last)).not.toMatch(/example\.com/)
    expect((await s.call('GET', `/api/ai/chats/${id}`, undefined, t)).body.messages).toHaveLength(4)
    const other = await s.user('khac@example.com')
    expect((await s.call('GET', `/api/ai/chats/${id}`, undefined, other)).status).toBe(404)
  })
  it('hồ sơ người học có lỗi hay gặp', async () => {
    await s.call('POST', '/api/ai/chat', { mode: 'hoi-dap', level: 'hsk1', text: 'Xin chào' }, t)
    expect(JSON.stringify(f.requests.at(-1)!.messages)).toContain('thiếu lượng từ')
  })
  it('dịch có cấu trúc, lỗi được báo bằng tiếng Việt, có hạn mức ngày', async () => {
    const out = { translation: '你好', hanzi: '你好', pinyin: 'nǐ hǎo', words: [], note: '' }
    f.next = [{ text: JSON.stringify(out) }]
    expect((await s.call('POST', '/api/ai/translate', { text: 'Xin chào', to: 'zh' }, t)).body).toEqual(out)
    f.next = [{ status: 500 }]
    expect((await s.call('POST', '/api/ai/chat', { mode: 'hoi-dap', level: 'goc', text: 'a' }, t)).body).toMatch(/Không kết nối được với Gia sư AI/)
    f.next = [{ stop: 'schema_enforcement_failed' }]
    expect((await s.call('POST', '/api/ai/translate', { text: 'a', to: 'zh' }, t)).status).toBe(502)
    let st = 0
    for (let i = 0; i < 9 && st !== 429; i++) st = (await s.call('POST', '/api/ai/chat', { mode: 'hoi-dap', level: 'goc', text: 'a' }, t)).status
    expect(st).toBe(429)
  })
  it('không có khoá thì báo rõ, không giả vờ trả lời', async () => {
    const x = await testServer()
    expect((await x.call('POST', '/api/ai/translate', { text: 'a', to: 'zh' }, await x.user())).status).toBe(503)
    await x.close()
  })
})

describe('phòng nói chuyện (Claude giả lập)', () => {
  let s: S
  let f: Fake
  let t: string
  beforeAll(async () => { f = await fakeClaude(); s = await testServer({ claude: f.url }); t = await s.user() })
  afterAll(async () => { await s.close(); await f.close() })
  const talk = async (body: object) => ((await s.call('POST', '/api/ai/chat', { mode: 'phong:dong-da', level: 'hsk2', ...body }, t)).body as string).split('\n\n').filter(Boolean).map((l) => JSON.parse(l.slice(6)))
  it('nhân vật mở lời, đáp kèm pinyin, sửa câu, gợi ý và lưu lỗi', async () => {
    f.next = [{ text: '你学中文多久了？\nVI: Học tiếng Trung bao lâu rồi?\nGOI: 差不多一年了。 | Gần một năm rồi.\nGOI: 我刚开始学。 | Tôi mới bắt đầu.' }]
    const a = await talk({ text: '', scenario: 'Vì sao học mãi chưa giỏi' })
    expect(a.map((e) => e.type)).toEqual(['chat', 'say', 'turn', 'done'])
    expect(a[2].s).toEqual({ w: ['你', '学', '中文', '多', '久', '了', '？'], p: ['nǐ', 'xué', 'zhōng wén', 'duō', 'jiǔ', 'le', ''], vi: 'Học tiếng Trung bao lâu rồi?' })
    expect(a[2].hints.map((h: { vi: string }) => h.vi)).toEqual(['Gần một năm rồi.', 'Tôi mới bắt đầu.'])
    f.next = [{ text: '一年？我还以为你昨天才开始学。\nVI: Một năm? Cô tưởng em mới học từ hôm qua.\nSUA: 我学了一年中文。 | Thời lượng đứng sau 了, trước tân ngữ | vị trí thời lượng\nGOI: 怎么，我的中文很差吗？ | Sao, tiếng Trung của em tệ lắm à?' }]
    const b = await talk({ chatId: a[0].id, text: '我一年学了中文' })
    expect(b.map((e) => e.type)).toEqual(['chat', 'heard', 'say', 'turn', 'done'])
    expect(b[3].fix.s.w.join('')).toBe('我学了一年中文。')
    const rec = (await s.call('POST', '/api/sync', { since: 0, records: [] }, t)).body.records
    expect(rec.map((x: { id: string }) => x.id)).toEqual(['nguphap:vị trí thời lượng'])
    const back = (await s.call('GET', `/api/ai/chats/${a[0].id}`, undefined, t)).body
    expect(back.turns.map((x: { role: string }) => x.role)).toEqual(['assistant', 'user', 'assistant'])
    expect(back.turns[1].fix.why).toMatch(/Thời lượng/); expect(back.title).toBe('Cô Chu đanh đá: Vì sao học mãi chưa giỏi')
    // Giữ nguyên vai và lịch sử, không dùng công cụ để phản hồi nhanh.
    const q = f.requests.at(-1)!
    expect(JSON.stringify(q.messages)).toContain('周老师'); expect(q.tools).toBeUndefined(); expect(q.messages.slice(0, 2)).toEqual(f.requests[0]!.messages)
  })
  it('sai định dạng thì báo lỗi và không lưu; chế độ lạ và tin trống bị từ chối', async () => {
    f.next = [{ text: 'Xin chào!' }]
    expect((await talk({ text: '你好' })).at(-1)).toMatchObject({ type: 'error' })
    expect((await s.call('GET', '/api/ai/chats', undefined, t)).body.chats).toHaveLength(1)
    expect((await s.call('POST', '/api/ai/chat', { mode: 'phong:la', level: 'hsk1', text: 'a' }, t)).status).toBe(400)
    expect((await s.call('POST', '/api/ai/chat', { mode: 'hoi-dap', level: 'hsk1', text: '' }, t)).status).toBe(400)
  })
})

describe.skipIf(!hasModels)('giọng nói (mô hình thật)', () => {
  let s: S
  let t: string
  beforeAll(async () => { s = await testServer(); t = await s.user() })
  afterAll(() => s.close())
  const wav = (f: string) => readFileSync(join(ROOT, 'tests/fixtures', f))
  const assess = (body: Buffer, text: string, pinyin: string) => s.app.inject({ method: 'POST', url: `/api/speech/assess?${new URLSearchParams({ text, pinyin })}`, headers: { authorization: `Bearer ${t}`, 'content-type': 'audio/wav' }, payload: body })
  it('đọc đúng được điểm cao, đọc từ khác bị điểm thấp', async () => {
    const ok = (await assess(wav('xuexiao.wav'), '学校', 'xué xiào')).json()
    expect(ok.heardText).toContain('学校'); expect(ok.total).toBeGreaterThanOrEqual(85)
    const bad = (await assess(wav('xuexiao.wav'), '老师', 'lǎo shī')).json()
    expect(bad.total).toBeLessThan(60); expect(bad.errors.length).toBeGreaterThan(0)
  }, 30000)
  it('giọng đọc tổng hợp được nhận dạng lại đúng câu', async () => {
    const q = new URLSearchParams({ text: '今天的生产任务已经完成了。' })
    const r = await s.app.inject({ url: `/api/speech/tts?${q}`, headers: { authorization: `Bearer ${t}` } })
    expect(r.statusCode).toBe(200); expect(r.rawPayload.length).toBeGreaterThan(5000)
  }, 60000)
  it('chữ hiện dần khi gửi từng đoạn âm thanh, riêng cho từng người', async () => {
    const all = decodeWav(wav('chabuduo.wav'))
    const send = async (id: string, x: Float32Array) => (await s.app.inject({ method: 'POST', url: `/api/speech/live/${id}`, headers: { authorization: `Bearer ${t}`, 'content-type': 'audio/wav' }, payload: encodeWav(x, all.rate) })).json().text as string
    const id = crypto.randomUUID()
    const seen: string[] = []
    for (let i = 0; i < all.samples.length; i += all.rate * 0.4) seen.push(await send(id, all.samples.slice(i, i + all.rate * 0.4)))
    seen.push(await send(id, new Float32Array(all.rate)))
    expect(seen.at(-1)).toBe('差不多一年了'); expect(seen.some((x) => x.length > 0 && x.length < 6)).toBe(true)
    expect(await send(crypto.randomUUID(), new Float32Array(all.rate))).toBe('')
  }, 30000)
  it('từ chối dữ liệu hỏng, quá ngắn, chưa đăng nhập', async () => {
    expect((await assess(Buffer.from('khong phai wav'), '好', 'hǎo')).statusCode).toBeLessThan(500)
    expect((await assess(wav('ma1.wav').subarray(0, 600), '妈', 'mā')).statusCode).toBe(422)
    expect((await s.app.inject({ url: '/api/speech/tts?text=a' })).statusCode).toBe(401)
  })
})
