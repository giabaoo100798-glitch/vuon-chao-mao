import { randomUUID } from 'node:crypto'
import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'
import { newCard, PERSONAS, type Fix, type Mistake, type Persona, type RoomTurn, type Spoken } from '@cma/core'
import type { Config } from '../config.ts'
import type { Db } from '../db.ts'
import { HttpError } from '../errors.ts'
import { putRecord } from '../sync.ts'
import { learnerProfile, modeMessage, TUTOR_SYSTEM, type Mode } from './prompts.ts'
import { annotate, OPENER, parseRoom, ROOM_SYSTEM, roomMessage, roomPersona, roomTurns, toFix } from './room.ts'

type Msg = Anthropic.Beta.BetaMessageParam
type Block = Anthropic.Beta.BetaContentBlock

const BETAS: Anthropic.Beta.AnthropicBeta[] = ['server-side-fallback-2026-07-01']
const MAX_MESSAGES = 120
const MAX_TOOL_ROUNDS = 5

const MistakeInput = z.object({
  loai: z.enum(['nguphap', 'tu', 'thanh', 'am']),
  ma: z.string().min(1).max(60),
  ghi_chu: z.string().max(200),
})
const WordsInput = z.object({ tu: z.array(z.string().min(1).max(12)).min(1).max(12) })

const TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: 'ghi_nho_loi',
    description: 'Lưu một lỗi của người học vào hồ sơ để ứng dụng nhắc ôn và các buổi sau bạn biết mà giúp sửa. Chỉ dùng cho lỗi thật về ngữ pháp, dùng từ hoặc phát âm.',
    eager_input_streaming: true,
    input_schema: {
      type: 'object', additionalProperties: false, required: ['loai', 'ma', 'ghi_chu'],
      properties: {
        loai: { type: 'string', enum: ['nguphap', 'tu', 'thanh', 'am'], description: 'nguphap = ngữ pháp, tu = dùng sai hoặc quên từ, thanh = thanh điệu, am = phụ âm/vần' },
        ma: { type: 'string', description: 'Tên lỗi thật ngắn và ổn định để đếm số lần lặp lại. Ngữ pháp: ví dụ "vị trí của 也", "thiếu lượng từ". Từ: chính từ đó.' },
        ghi_chu: { type: 'string', description: 'Ví dụ ngắn: câu sai → câu đúng.' },
      },
    },
  },
  {
    name: 'them_tu_on_tap',
    description: 'Thêm từ vựng vào danh sách ôn tập ngắt quãng của người học.',
    eager_input_streaming: true,
    input_schema: {
      type: 'object', additionalProperties: false, required: ['tu'],
      properties: { tu: { type: 'array', items: { type: 'string' }, description: 'Các từ bằng chữ Hán giản thể.' } },
    },
  },
]

export type ChatEvent =
  | { type: 'chat'; id: string }
  | { type: 'text'; delta: string }
  | { type: 'saved'; what: 'loi' | 'tu'; items: string[] }
  /** Phòng nói chuyện: lời người học đã chú âm, lời đáp (gửi ngay khi có, để đọc thành tiếng), rồi phần còn lại. */
  | { type: 'heard'; s: Spoken }
  | { type: 'say'; s: Spoken }
  | { type: 'turn'; s: Spoken; fix: Fix | null; hints: Spoken[] }
  | { type: 'done' }
  | { type: 'error'; message: string }

/** Sau khi mô hình dự phòng tiếp quản giữa chừng, bỏ các khối nội bộ của mô hình trước đó. */
export function replayable(content: Block[]): Block[] {
  const at = content.findLastIndex((b) => b.type === 'fallback')
  if (at < 0) return content
  const keep = new Set(['text', 'fallback'])
  return content.filter((b, i) => i >= at || keep.has(b.type))
}

export function explainAiError(e: unknown): HttpError {
  if (e instanceof HttpError) return e
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new HttpError(503, 'Khoá API của Gia sư AI trên máy chủ không hợp lệ. Hãy báo người quản trị.')
  if (e instanceof Anthropic.RateLimitError) return new HttpError(429, 'Gia sư AI đang quá tải. Vui lòng thử lại sau ít phút.')
  if (e instanceof Anthropic.BadRequestError) return new HttpError(502, 'Gia sư AI từ chối yêu cầu này. Hãy bắt đầu cuộc trò chuyện mới và thử lại.')
  return new HttpError(502, 'Không kết nối được với Gia sư AI. Vui lòng thử lại.')
}

type RoomMode = `phong:${Persona}`
export interface ChatInput { chatId?: string; mode: Mode | RoomMode; level: string; scenario: string; /** Rỗng = để nhân vật mở lời (chỉ trong Phòng nói chuyện). */ text: string }
interface ChatRow { id: string; mode: Mode | RoomMode; title: string; messages: string }

export function makeTutor(db: Db, c: Config, isWord: (w: string) => boolean, client = c.anthropicKey ? new Anthropic({ apiKey: c.anthropicKey }) : null) {
  const need = () => {
    if (!client) throw new HttpError(503, 'Gia sư AI chưa được bật trên máy chủ. Người quản trị cần đặt ANTHROPIC_API_KEY.')
    return client
  }
  const today = () => new Date().toISOString().slice(0, 10)

  /** Trừ một lượt trong hạn mức ngày; báo lỗi nếu đã hết. */
  const charge = (user: string) => {
    const r = db.get<{ requests: number }>('INSERT INTO ai_usage (user_id, day, requests) VALUES (?,?,1) ON CONFLICT DO UPDATE SET requests = requests + 1 RETURNING requests', user, today())!
    if (r.requests > c.aiDailyLimit) throw new HttpError(429, `Bạn đã dùng hết ${c.aiDailyLimit} lượt hỏi AI hôm nay. Hẹn gặp lại ngày mai!`)
  }
  const meter = (user: string, u: Anthropic.Beta.BetaUsage) => {
    db.run('UPDATE ai_usage SET input = input + ?, cached = cached + ?, output = output + ? WHERE user_id = ? AND day = ?',
      u.input_tokens + (u.cache_creation_input_tokens ?? 0), u.cache_read_input_tokens ?? 0, u.output_tokens, user, today())
  }

  /** Ghi thêm một lần mắc lỗi; trả về tổng số lần. */
  const addMistake = (user: string, code: string, note: string): number => {
    const old = db.get<{ data: string }>("SELECT data FROM records WHERE user_id = ? AND kind = 'mistake' AND id = ? AND deleted = 0", user, code)
    const now = Date.now()
    const m: Mistake = { code, count: (old ? (JSON.parse(old.data) as Mistake).count : 0) + 1, last: now, note }
    db.tx(() => putRecord(db, user, { kind: 'mistake', id: code, updated: now, data: m }))
    return m.count
  }

  function runTool(user: string, b: Anthropic.Beta.BetaToolUseBlock, emit: (e: ChatEvent) => void): Anthropic.Beta.BetaToolResultBlockParam {
    const res = (content: string, is_error = false) => ({ type: 'tool_result' as const, tool_use_id: b.id, content, is_error })
    if (b.name === 'ghi_nho_loi') {
      const p = MistakeInput.safeParse(b.input)
      if (!p.success) return res('Dữ liệu không hợp lệ: cần loai, ma, ghi_chu.', true)
      const count = addMistake(user, `${p.data.loai}:${p.data.ma.trim()}`, p.data.ghi_chu)
      emit({ type: 'saved', what: 'loi', items: [p.data.ma] })
      return res(`Đã lưu. Lỗi này đã gặp ${count} lần.`)
    }
    if (b.name === 'them_tu_on_tap') {
      const p = WordsInput.safeParse(b.input)
      if (!p.success) return res('Dữ liệu không hợp lệ: cần danh sách tu.', true)
      const ok = p.data.tu.filter(isWord)
      const missing = p.data.tu.filter((w) => !isWord(w))
      const added = db.tx(() => ok.filter((w) => {
        if (db.get("SELECT 1 FROM records WHERE user_id = ? AND kind = 'card' AND id = ? AND deleted = 0", user, w)) return false
        return putRecord(db, user, { kind: 'card', id: w, updated: Date.now(), data: newCard(w) })
      }))
      if (added.length) emit({ type: 'saved', what: 'tu', items: added })
      return res([
        added.length ? `Đã thêm: ${added.join('、')}.` : 'Không có từ mới nào được thêm.',
        ok.length > added.length ? `Đã có sẵn: ${ok.filter((w) => !added.includes(w)).join('、')}.` : '',
        missing.length ? `Không có trong từ điển của ứng dụng nên chưa thêm được: ${missing.join('、')}.` : '',
      ].filter(Boolean).join(' '))
    }
    return res('Không có công cụ này.', true)
  }

  async function chat(user: string, input: ChatInput, emit: (e: ChatEvent) => void, signal: AbortSignal): Promise<void> {
    const ai = need()
    let id = input.chatId
    let mode = input.mode
    let title = input.text.slice(0, 60)
    const asked = roomPersona(mode)
    if (asked) title = input.scenario ? `${PERSONAS[asked].name}: ${input.scenario}` : PERSONAS[asked].name
    else if (!input.text) throw new HttpError(400, 'Tin nhắn đang trống.')
    let messages: Msg[] = []
    if (id) {
      const row = db.get<ChatRow>('SELECT * FROM chats WHERE id = ? AND user_id = ?', id, user)
      if (!row) throw new HttpError(404, 'Không tìm thấy cuộc trò chuyện.')
      messages = JSON.parse(row.messages) as Msg[]
      mode = row.mode
      title = row.title
      if (messages.length >= MAX_MESSAGES) throw new HttpError(409, 'Cuộc trò chuyện đã khá dài. Hãy mở cuộc trò chuyện mới để thầy theo sát hơn nhé.')
    } else id = randomUUID()
    const persona = roomPersona(mode)
    if (!input.text && messages.length) throw new HttpError(400, 'Tin nhắn đang trống.')
    charge(user)
    // Lịch sử chỉ được nối thêm, không sửa, để khối suy luận và bộ nhớ đệm luôn hợp lệ.
    messages.push({ role: 'user', content: input.text || OPENER })
    if (messages.length === 1) messages.push({ role: 'system', content: persona ? roomMessage(persona, learnerProfile(db, user, input.level), input.scenario) : modeMessage(mode as Mode, learnerProfile(db, user, input.level), input.scenario) } as Msg)
    emit({ type: 'chat', id })
    if (persona && input.text) emit({ type: 'heard', s: annotate(input.text, '', isWord) })

    const effort = persona || mode === 'hoi-thoai' || mode === 'cong-xuong' ? 'low' as const : 'medium' as const
    let retries = 0
    let full = ''
    let said = false
    for (let round = 0; ; round++) {
      const stream = ai.beta.messages.stream({
        model: c.aiModel, max_tokens: 16000, betas: BETAS, fallbacks: 'default',
        system: [{ type: 'text', text: persona ? ROOM_SYSTEM : TUTOR_SYSTEM, cache_control: { type: 'ephemeral' } }],
        cache_control: { type: 'ephemeral' },
        output_config: { effort }, ...(persona ? {} : { tools: TOOLS }), messages,
      }, { signal })
      let sent = false
      stream.on('text', (delta) => {
        sent = true
        if (!persona) { emit({ type: 'text', delta }); return }
        full += delta
        // Dòng đầu là lời nói: gửi ngay khi trọn dòng để máy đọc không phải chờ phần sửa lỗi và gợi ý.
        if (!said && full.includes('\n')) {
          const { say } = parseRoom(full.slice(0, full.lastIndexOf('\n')))
          if (say) { said = true; emit({ type: 'say', s: annotate(say, '', isWord) }) }
        }
      })
      let m: Anthropic.Beta.BetaMessage
      try {
        m = await stream.finalMessage()
      } catch (e) {
        // Chỉ thử lại khi dữ liệu công cụ hỏng hoặc rớt kết nối mà người học chưa thấy chữ nào.
        if (signal.aborted || e instanceof Anthropic.APIError || sent || retries++ >= 1) throw e
        round--
        continue
      }
      meter(user, m.usage)
      if (m.stop_reason === 'refusal') throw new HttpError(422, 'Thầy không thể giúp nội dung này. Mình quay lại học tiếng Trung nhé!')
      const calls = m.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use')
      if (calls.length && m.stop_reason !== 'tool_use') throw new HttpError(502, 'Câu trả lời bị ngắt giữa chừng. Hãy thử lại.')
      messages.push({ role: 'assistant', content: replayable(m.content) as Anthropic.Beta.BetaContentBlockParam[] })
      if (persona) {
        const t = parseRoom(full)
        if (!t.say) throw new HttpError(502, 'Nhân vật trả lời không đúng định dạng. Bạn nói lại nhé.')
        if (t.fix && input.text) addMistake(user, `nguphap:${(t.fix.name || t.fix.why).slice(0, 60)}`, `${input.text.slice(0, 80)} → ${t.fix.zh.slice(0, 80)}`)
        emit({ type: 'turn', s: annotate(t.say, t.vi, isWord), fix: t.fix && input.text ? toFix(t.fix, isWord) : null, hints: t.hints.map((h) => annotate(h.zh, h.vi, isWord)) })
      }
      if (!calls.length) break
      messages.push({ role: 'user', content: calls.map((b) => runTool(user, b, emit)) })
      if (round >= MAX_TOOL_ROUNDS) throw new HttpError(502, 'Câu hỏi quá phức tạp. Hãy chia nhỏ câu hỏi và thử lại.')
      if (sent) emit({ type: 'text', delta: '\n\n' })
    }
    const now = Date.now()
    db.run('INSERT INTO chats VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET messages = excluded.messages, updated = excluded.updated', id, user, mode, title, JSON.stringify(messages), now, now)
    emit({ type: 'done' })
  }

  async function structured<T extends z.ZodType>(user: string, schema: T, system: string, text: string): Promise<z.infer<T>> {
    const ai = need()
    charge(user)
    const m = await ai.beta.messages.parse({
      model: c.aiModel, max_tokens: 8000, betas: BETAS, fallbacks: 'default', system,
      output_config: { effort: 'low', format: betaZodOutputFormat(schema) },
      messages: [{ role: 'user', content: text }],
    })
    meter(user, m.usage)
    if (m.stop_reason === 'refusal') throw new HttpError(422, 'AI không thể xử lý nội dung này.')
    if (m.stop_reason !== 'end_turn' || !m.parsed_output) throw new HttpError(502, 'AI trả lời không đúng định dạng. Hãy thử lại.')
    return m.parsed_output as z.infer<T>
  }

  const visible = (msgs: Msg[]) => msgs.flatMap((m) => {
    if (m.role === 'system') return []
    const text = typeof m.content === 'string' ? m.content : m.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n\n')
    return text ? [{ role: m.role, text }] : []
  })

  return {
    enabled: !!client,
    chat, structured,
    list: (user: string) => db.all<{ id: string; title: string; mode: string; updated: number }>('SELECT id, title, mode, updated FROM chats WHERE user_id = ? ORDER BY updated DESC LIMIT 50', user),
    read: (user: string, id: string) => {
      const r = db.get<ChatRow>('SELECT * FROM chats WHERE id = ? AND user_id = ?', id, user)
      if (!r) throw new HttpError(404, 'Không tìm thấy cuộc trò chuyện.')
      const messages = visible(JSON.parse(r.messages) as Msg[])
      const turns: RoomTurn[] | undefined = roomPersona(r.mode) ? roomTurns(messages, isWord) : undefined
      return { id: r.id, mode: r.mode, title: r.title, ...(turns ? { turns } : { messages }) }
    },
    remove: (user: string, id: string) => { db.run('DELETE FROM chats WHERE id = ? AND user_id = ?', id, user) },
  }
}
export type Tutor = ReturnType<typeof makeTutor>
