import { isMature, type SrsCard } from './srs.ts'

/** Bản ghi đồng bộ giữa điện thoại và máy chủ. */
export type RecordKind = 'card' | 'lesson' | 'quiz' | 'event' | 'mistake' | 'settings' | 'chat'
export interface SyncRecord { kind: RecordKind; id: string; updated: number; deleted?: boolean; data: unknown }

export interface LessonProgress { id: string; best: number; done: boolean; steps: string[]; last: number }
export interface StudyEvent { at: number; type: 'hoc-tu' | 'on-tap' | 'bai-hoc' | 'kiem-tra' | 'noi' | 'viet' | 'gia-su'; ref?: string; score?: number; seconds?: number }
export interface QuizResult { at: number; ref: string; title: string; score: number; total: number; byKind: Record<string, { n: number; score: number }> }
export interface Mistake { code: string; count: number; last: number; note?: string }

/** Ngày theo giờ địa phương, dạng YYYY-MM-DD. */
export function dayKey(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Số ngày học liên tiếp tính đến hôm nay (hôm nay chưa học thì chuỗi vẫn giữ). */
export function streak(events: StudyEvent[], now = Date.now()): number {
  const days = new Set(events.map((e) => dayKey(e.at)))
  const d = new Date(now)
  d.setHours(12, 0, 0, 0)
  if (!days.has(dayKey(d.getTime()))) d.setDate(d.getDate() - 1)
  let n = 0
  while (days.has(dayKey(d.getTime()))) { n++; d.setDate(d.getDate() - 1) }
  return n
}

export interface LearnerSummary {
  learned: number; mature: number; due: number; streak: number; lessonsDone: number
  quizAverage: number | null; topMistakes: Mistake[]; hardWords: string[]
}

export function summarise(input: { cards: SrsCard[]; events: StudyEvent[]; lessons: LessonProgress[]; quizzes: QuizResult[]; mistakes: Mistake[] }, now = Date.now()): LearnerSummary {
  const { cards, events, lessons, quizzes, mistakes } = input
  const recent = [...quizzes].sort((a, b) => b.at - a.at).slice(0, 20)
  return {
    learned: cards.filter((c) => c.reps > 0).length,
    mature: cards.filter(isMature).length,
    due: cards.filter((c) => c.due <= now).length,
    streak: streak(events, now),
    lessonsDone: lessons.filter((l) => l.done).length,
    quizAverage: recent.length ? Math.round(recent.reduce((a, q) => a + q.score, 0) / recent.length) : null,
    topMistakes: [...mistakes].sort((a, b) => b.count - a.count).slice(0, 10),
    hardWords: cards.filter((c) => c.lapses >= 2).sort((a, b) => b.lapses - a.lapses).slice(0, 15).map((c) => c.word),
  }
}
