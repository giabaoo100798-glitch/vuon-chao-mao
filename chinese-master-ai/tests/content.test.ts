import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { isPunct, lessonSource, makeQuiz, parsePinyin, plain, type Lesson, type LevelInfo, type Sentence, type Word } from '@cma/core'
import { ROOT } from './helpers.ts'

const dir = join(ROOT, 'app/public/content')
const json = <T>(f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as T
const index = json<{ levels: LevelInfo[]; words: Record<string, unknown> }>('index.json')
const levels = index.levels.map((l) => ({ l, lessons: json<Lesson[]>(`lessons/${l.id}.json`), ...json<{ words: Word[]; rest: string[] }>(`words/${l.id}.json`) }))
const words = new Map(levels.flatMap((l) => l.words).map((w) => [w.h, w]))

const checkSentence = (s: Sentence, where: string) => {
  expect(s.w.length, where).toBe(s.p.length)
  expect(s.vi.trim(), where).not.toBe('')
  s.w.forEach((w, i) => {
    const han = [...w].filter((c) => /\p{Script=Han}/u.test(c))
    if (isPunct(w) || !han.length) return
    const n = parsePinyin(s.p[i]!).length
    expect(n === han.length || (han.includes('儿') && n === han.length - 1), `${where}: ${w} / ${s.p[i]}`).toBe(true)
  })
}
it('đủ 5000 từ HSK và mọi cấp có bài học', () => {
  const n = levels.filter((x) => x.l.id.startsWith('hsk')).flatMap((x) => x.words).length
  expect(n).toBeGreaterThanOrEqual(4990)
  expect(levels.map((x) => x.l.id)).toEqual(['goc', 'hsk1', 'hsk2', 'hsk3', 'hsk4', 'hsk5', 'hsk6', 'xuong'])
  for (const x of levels) expect(x.lessons.length).toBeGreaterThanOrEqual(8)
})
it('mỗi từ có pinyin, nghĩa Việt, cách nhớ, ví dụ; âm thanh tồn tại', () => {
  const bad: string[] = []
  for (const w of words.values()) {
    if (!parsePinyin(w.p).length) bad.push(`${w.h}: pinyin`)
    if (!w.vi || !w.mem) bad.push(`${w.h}: nghĩa/cách nhớ`)
    if (!w.ex.length) bad.push(`${w.h}: ví dụ`)
    if (w.a && !existsSync(join(ROOT, 'app/public/audio', `${w.a}.mp3`))) bad.push(`${w.h}: âm thanh`)
    for (const s of w.ex) { checkSentence(s, w.h); if (!plain(s).includes(w.h.replace(/…+/, '')) && !/…/.test(w.h)) bad.push(`${w.h}: câu không chứa từ`) }
  }
  expect(bad.slice(0, 20), `${bad.length} lỗi`).toEqual([])
})
it('mỗi bài có mục tiêu, từ, ngữ pháp, tạo được bài kiểm tra', () => {
  for (const x of levels) for (const l of x.lessons) {
    expect(l.goals.length, l.id).toBeGreaterThan(0)
    expect(l.grammar.length, l.id).toBeGreaterThan(0)
    if (x.l.id !== 'goc') expect(l.dialogue, l.id).not.toBeNull()
    for (const s of [...l.grammar.flatMap((g) => g.ex), ...(l.dialogue?.lines.map((y) => y.s) ?? [])]) checkSentence(s, l.id)
    const list = l.words.map((h) => words.get(h)!)
    expect(list.every(Boolean), l.id).toBe(true)
    expect(makeQuiz(lessonSource(l, list, x.words), 12, 3).length, l.id).toBe(12)
  }
})
it('âm tiết ở bài luyện âm đều có bản ghi, chữ nào cũng có nét', () => {
  for (const l of levels[0]!.lessons) for (const s of l.sounds ?? []) for (const i of s.items) for (const y of parsePinyin(i)) expect(existsSync(join(ROOT, `app/public/audio/s/${y.base.replace('ü', 'v')}${y.tone}.mp3`)), i).toBe(true)
  const strokes = new Set(readdirSync(join(dir, 'strokes')))
  const miss = [...new Set([...words.keys()].flatMap((h) => [...h]))].filter((c) => /\p{Script=Han}/u.test(c) && !strokes.has(`${c.codePointAt(0)!.toString(16)}.json`))
  expect(miss).toEqual([])
})
