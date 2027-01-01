import Anthropic from '@anthropic-ai/sdk'
import { dialogue, grade, HttpError, makeAi, translate, type ChatEvent, type ChatInput, type ChatRow, type Listed, type Store } from '@cma/ai'
import { newCard, summarise, type LessonProgress, type Mistake, type QuizResult, type SrsCard, type StudyEvent } from '@cma/core'
import type { Config } from '../config.ts'
import type { Db } from '../db.ts'
import { putRecord, readRecords } from '../sync.ts'

type Row = Omit<ChatRow, 'messages'> & { messages: string }

/** Gia sư AI chạy trên máy chủ: dữ liệu từng người nằm trong cơ sở dữ liệu. */
export function makeTutor(db: Db, c: Config, isWord: (w: string) => boolean, client = c.anthropicKey ? new Anthropic({ apiKey: c.anthropicKey }) : null) {
  const ai = makeAi({ client, model: c.aiModel, isWord })
  const today = () => new Date().toISOString().slice(0, 10)
  const load = (user: string, id: string): ChatRow | undefined => {
    const r = db.get<Row>('SELECT * FROM chats WHERE id = ? AND user_id = ?', id, user)
    return r && { ...r, messages: JSON.parse(r.messages) as ChatRow['messages'] }
  }
  const storeOf = (user: string): Store => ({
    charge() {
      const r = db.get<{ requests: number }>('INSERT INTO ai_usage (user_id, day, requests) VALUES (?,?,1) ON CONFLICT DO UPDATE SET requests = requests + 1 RETURNING requests', user, today())!
      if (r.requests > c.aiDailyLimit) throw new HttpError(429, `Bạn đã dùng hết ${c.aiDailyLimit} lượt hỏi AI hôm nay. Hẹn gặp lại ngày mai!`)
    },
    meter(u) {
      db.run('UPDATE ai_usage SET input = input + ?, cached = cached + ?, output = output + ? WHERE user_id = ? AND day = ?',
        u.input_tokens + (u.cache_creation_input_tokens ?? 0), u.cache_read_input_tokens ?? 0, u.output_tokens, user, today())
    },
    summary: () => summarise({
      cards: readRecords<SrsCard>(db, user, 'card'), events: readRecords<StudyEvent>(db, user, 'event'), lessons: readRecords<LessonProgress>(db, user, 'lesson'),
      quizzes: readRecords<QuizResult>(db, user, 'quiz'), mistakes: readRecords<Mistake>(db, user, 'mistake'),
    }),
    mistake(code, note) {
      const old = db.get<{ data: string }>("SELECT data FROM records WHERE user_id = ? AND kind = 'mistake' AND id = ? AND deleted = 0", user, code)
      const now = Date.now()
      const m: Mistake = { code, count: (old ? (JSON.parse(old.data) as Mistake).count : 0) + 1, last: now, note }
      db.tx(() => putRecord(db, user, { kind: 'mistake', id: code, updated: now, data: m }))
      return m.count
    },
    addWords: (words) => db.tx(() => words.filter((w) => {
      if (db.get("SELECT 1 FROM records WHERE user_id = ? AND kind = 'card' AND id = ? AND deleted = 0", user, w)) return false
      return putRecord(db, user, { kind: 'card', id: w, updated: Date.now(), data: newCard(w) })
    })),
    load: (id) => load(user, id),
    save(r) {
      const now = Date.now()
      db.run('INSERT INTO chats VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET messages = excluded.messages, updated = excluded.updated', r.id, user, r.mode, r.title, JSON.stringify(r.messages), now, now)
    },
  })
  return {
    enabled: ai.enabled,
    chat: (user: string, input: ChatInput, emit: (e: ChatEvent) => void, signal: AbortSignal) => ai.chat(storeOf(user), input, emit, signal),
    translate: (user: string, b: Parameters<typeof translate>[2]) => translate(ai, storeOf(user), b),
    grade: (user: string, b: Parameters<typeof grade>[2]) => grade(ai, storeOf(user), b),
    dialogue: (user: string, b: Parameters<typeof dialogue>[2]) => dialogue(ai, storeOf(user), b),
    list: (user: string) => db.all<Listed>('SELECT id, title, mode, updated FROM chats WHERE user_id = ? ORDER BY updated DESC LIMIT 50', user),
    read: (user: string, id: string) => {
      const r = load(user, id)
      if (!r) throw new HttpError(404, 'Không tìm thấy cuộc trò chuyện.')
      return ai.view(r)
    },
    remove: (user: string, id: string) => { db.run('DELETE FROM chats WHERE id = ? AND user_id = ?', id, user) },
  }
}
export type Tutor = ReturnType<typeof makeTutor>
