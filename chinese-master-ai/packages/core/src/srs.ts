import { createEmptyCard, fsrs, generatorParameters, type Card, type Grade, Rating, State } from 'ts-fsrs'

/** Thẻ ôn tập, lưu ở dạng JSON thuần để đồng bộ. */
export interface SrsCard {
  word: string
  due: number
  stability: number
  difficulty: number
  scheduled: number
  reps: number
  lapses: number
  state: number
  steps: number
  last: number | null
  /** Thời điểm học lần đầu. */
  created: number
}

/** 1 = quên, 2 = khó, 3 = nhớ, 4 = dễ */
export type ReviewGrade = 1 | 2 | 3 | 4

const scheduler = fsrs(generatorParameters({ request_retention: 0.9, maximum_interval: 365, enable_fuzz: false }))

const toCard = (c: SrsCard): Card => ({
  due: new Date(c.due), stability: c.stability, difficulty: c.difficulty,
  scheduled_days: c.scheduled, learning_steps: c.steps, reps: c.reps, lapses: c.lapses, state: c.state as State,
  ...(c.last ? { last_review: new Date(c.last) } : {}),
})
const fromCard = (word: string, created: number, c: Card): SrsCard => ({
  word, created, due: c.due.getTime(), stability: c.stability, difficulty: c.difficulty,
  scheduled: c.scheduled_days, steps: c.learning_steps, reps: c.reps, lapses: c.lapses, state: c.state,
  last: c.last_review ? c.last_review.getTime() : null,
})

export const newCard = (word: string, now = Date.now()): SrsCard => fromCard(word, now, createEmptyCard(new Date(now)))

export const review = (card: SrsCard, grade: ReviewGrade, now = Date.now()): SrsCard =>
  fromCard(card.word, card.created, scheduler.next(toCard(card), new Date(now), grade as unknown as Grade).card)

/** Khoảng cách tới lần ôn kế tiếp cho từng mức đánh giá. */
export function previewIntervals(card: SrsCard, now = Date.now()): Record<ReviewGrade, string> {
  const r = (g: ReviewGrade) => formatInterval(review(card, g, now).due - now)
  return { 1: r(1), 2: r(2), 3: r(3), 4: r(4) }
}

export function formatInterval(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60000))
  if (min < 60) return `${min} phút`
  const h = Math.round(min / 60)
  if (h < 24) return `${h} giờ`
  const d = Math.round(h / 24)
  if (d < 31) return `${d} ngày`
  return d < 365 ? `${Math.round(d / 30)} tháng` : '1 năm'
}

export const dueCards = (cards: SrsCard[], now = Date.now()) => cards.filter((c) => c.due <= now).sort((a, b) => a.due - b.due)
/** "Thuộc" = khoảng nhớ ước tính từ 21 ngày trở lên. */
export const isMature = (c: SrsCard) => c.state === State.Review && c.stability >= 21
export { Rating }
