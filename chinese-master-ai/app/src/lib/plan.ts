import { dayKey, dueCards, type LevelId, type LevelInfo, type LessonProgress, type StudyEvent } from '@cma/core'
import { cards, list } from './store.ts'

export const todayCount = () => { const t = dayKey(Date.now()); return list<StudyEvent>('event').filter((e) => dayKey(e.at) === t).length }
export const dueCount = () => dueCards(cards()).length
/** Bài tiếp theo trong cấp: bài đầu tiên chưa đạt. */
export function nextLesson(level: LevelInfo): LevelInfo['lessons'][number] | null {
  const done = new Set(list<LessonProgress>('lesson').filter((l) => l.done).map((l) => l.id))
  return level.lessons.find((l) => !done.has(l.id)) ?? null
}
export function levelDone(level: LevelInfo): { done: number; total: number } {
  const p = new Set(list<LessonProgress>('lesson').filter((l) => l.done).map((l) => l.id))
  let done = level.lessons.filter((l) => p.has(l.id)).length
  for (let i = 1; i <= level.packs; i++) if (p.has(`goi:${level.id}:${i}`)) done++
  return { done, total: level.lessons.length + level.packs }
}
export const ORDER: LevelId[] = ['goc', 'hsk1', 'hsk2', 'hsk3', 'hsk4', 'hsk5', 'hsk6']
