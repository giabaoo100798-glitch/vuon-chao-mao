import Anthropic from '@anthropic-ai/sdk'
import { dialogue, explainAiError, grade, HttpError, makeAi, translate, type ChatInput, type ChatRow, type Store } from '@cma/ai'
import { summarise, type LessonProgress, type Mistake, type QuizResult, type SrsCard, type StudyEvent } from '@cma/core'
import { ApiError, setOwnKey } from './api.ts'
import { getIndex } from './content.ts'
import { loadSecret } from './native.ts'
import { addWord, allMeta, cardOf, delMeta, getMeta, list, noteMistake, read, setMeta } from './store.ts'

/**
 * Gia sư AI chạy thẳng trên máy bằng khoá Claude API của chính người học, thay cho máy chủ.
 * Cùng bộ lời dặn và cách xử lý với máy chủ (gói @cma/ai); chỉ khác nơi cất dữ liệu.
 */
const MODEL = 'claude-opus-5-6'
const connect = (apiKey: string) => new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 1 })

/** Giá niêm yết mỗi triệu token, để ước lượng chi phí cho người học xem. */
const PRICE = { input: 4, write: 5, cached: 0.2, output: 20 }
export interface Usage { month: string; calls: number; usd: number }
const month = () => new Date().toLocaleDateString('sv').slice(0, 7)
export const usage = async (): Promise<Usage> => (await getMeta<Usage>(`ai:${month()}`)) ?? { month: month(), calls: 0, usd: 0 }
let saving: Promise<unknown> = Promise.resolve()
function meter(u: Anthropic.Beta.BetaUsage): void {
  const usd = (u.input_tokens * PRICE.input + (u.cache_creation_input_tokens ?? 0) * PRICE.write + (u.cache_read_input_tokens ?? 0) * PRICE.cached + u.output_tokens * PRICE.output) / 1e6
  saving = saving.then(async () => { const old = await usage(); await setMeta(`ai:${old.month}`, { ...old, calls: old.calls + 1, usd: old.usd + usd }) }).catch(() => {})
}

interface Saved extends ChatRow { updated: number }
const store: Store = {
  charge() {},
  meter,
  summary: () => summarise({ cards: list<SrsCard>('card'), events: list<StudyEvent>('event'), lessons: list<LessonProgress>('lesson'), quizzes: list<QuizResult>('quiz'), mistakes: list<Mistake>('mistake') }),
  mistake(code, note) { noteMistake(code, note); return read<Mistake>('mistake', code)?.count ?? 1 },
  addWords: (words) => words.filter((w) => { if (cardOf(w)) return false; addWord(w); return true }),
  load: (id) => getMeta<Saved>(`chat:${id}`),
  save: async (row) => { await setMeta(`chat:${row.id}`, { ...row, updated: Date.now() } satisfies Saved) },
}

async function open() {
  const [key, index] = await Promise.all([loadSecret('claude'), getIndex()])
  if (!key) { await setOwnKey(null); throw new ApiError(401, 'Chưa có khoá Claude API. Vào Tôi → AI của bạn để nhập.') }
  return makeAi({ client: connect(key), model: MODEL, isWord: (w) => w in index.words })
}
async function guard<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  try { return await fn() } catch (e) {
    if (signal?.aborted || e instanceof ApiError) throw e
    const x = explainAiError(e, true)
    throw new ApiError(x.statusCode, x.message)
  }
}

/** Gửi một câu thật ngắn để chắc khoá đúng, còn tiền và dùng được mô hình; chỉ tốn vài đồng. */
export const testKey = (key: string) => guard(async () => {
  const m = await connect(key).messages.create({ model: MODEL, max_tokens: 1024, output_config: { effort: 'low' }, messages: [{ role: 'user', content: 'Trả lời đúng một từ: OK' }] })
  meter(m.usage as Anthropic.Beta.BetaUsage)
})

export const ownChat = (input: unknown, on: (e: unknown) => void, signal: AbortSignal) => guard(async () => (await open()).chat(store, input as ChatInput, on, signal), signal)

export const ownCall = (path: string, method: string, json: any): Promise<unknown> => guard(async () => {
  if (path === '/api/ai/chats') return { chats: (await allMeta<Saved>('chat:')).sort((a, b) => b.updated - a.updated).slice(0, 50).map(({ messages: _, ...c }) => c) }
  const id = /^\/api\/ai\/chats\/(.+)$/.exec(path)?.[1]
  if (id) {
    if (method === 'DELETE') { await delMeta(`chat:${id}`); return { ok: true } }
    const row = await getMeta<Saved>(`chat:${id}`)
    if (!row) throw new HttpError(404, 'Không tìm thấy cuộc trò chuyện.')
    return (await open()).view(row)
  }
  const ai = await open()
  if (path === '/api/ai/translate') return translate(ai, store, json)
  if (path === '/api/ai/grade') return grade(ai, store, json)
  if (path === '/api/ai/dialogue') return dialogue(ai, store, json)
  throw new HttpError(404, 'Không có chức năng này.')
})
