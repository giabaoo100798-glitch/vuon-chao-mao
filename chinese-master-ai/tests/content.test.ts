import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { clipId, explainWrong, isPunct, isReadable, lessonSentences, lessonSource, makeQuiz, parsePinyin, plain, type Lesson, type LevelInfo, type Sentence, type Word } from '@cma/core'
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
    expect(l.extra, l.id).toBeDefined()
  }
})
it('bài học và bài kiểm tra chỉ dùng từ đã dạy', () => {
  const path = (id: string) => (id === 'xuong' ? ['goc', 'hsk1', 'xuong'] : levels.map((x) => x.l.id).slice(0, levels.findIndex((x) => x.l.id === id) + 1))
  for (const x of levels) {
    const taught = new Set(levels.filter((y) => path(x.l.id).includes(y.l.id) && y !== x).flatMap((y) => y.lessons).flatMap((l) => [...l.words, ...l.extra!]))
    for (const l of x.lessons) {
      for (const h of [...l.words, ...l.extra!]) taught.add(h)
      for (const s of lessonSentences(l)) expect(isReadable(s, taught), `${l.id}: ${plain(s)}`).toBe(true)
      const src = lessonSource(l, l.words.map((h) => words.get(h)!), [...taught].map((h) => words.get(h)!))
      for (let seed = 1; seed <= 12; seed++) {
        const q = makeQuiz(src, 12, seed)
        expect(q.length, l.id).toBe(12)
        for (const y of q) {
          if (y.s) expect(isReadable(y.s, taught), `${l.id}: ${plain(y.s)}`).toBe(true)
          if ('from' in y && !(y.kind === 'trac-nghiem' && y.s)) for (const f of y.from) expect(taught.has(f.h), `${l.id}: ${f.h}`).toBe(true)
          if (x.l.id === 'goc') expect(y.kind, l.id).not.toBe('dich')
          const e = explainWrong(y, y.kind === 'sap-xep' ? [...y.answer].reverse().join(' ') : 'from' in y ? y.options[(y.answer + 1) % 4]! : '', (h) => words.get(h))
          if (y.kind !== 'noi') expect(e.fix.length, `${l.id} ${y.kind}`).toBeGreaterThan(0)
          if (y.kind !== 'noi' && y.kind !== 'dich') expect(e.where.length, `${l.id} ${y.kind} ${y.explain}`).toBeGreaterThan(0)
        }
      }
    }
  }
})
it('bài kiểm tra theo gói từ và tổng hợp: đủ câu, không lặp, không có từ chưa dạy', () => {
  const ids = levels.map((x) => x.l.id)
  for (const x of levels) {
    const path = x.l.id === 'xuong' ? ['goc', 'hsk1', 'xuong'] : ids.slice(0, ids.indexOf(x.l.id) + 1)
    const taught = new Set(levels.filter((y) => path.includes(y.l.id)).flatMap((y) => y.lessons).flatMap((l) => [...l.words, ...l.extra!]))
    const pool = [...taught].map((h) => words.get(h)!)
    const rest = x.words.filter((w) => !taught.has(w.h))
    const all = Array.from({ length: Math.ceil(rest.length / 20) }, (_, n) => rest.slice(n * 20, n * 20 + 20)).filter((w) => w.length >= 10)
    const sources = [
      ...all.map((w) => { const known = new Set([...taught, ...w.map((y) => y.h)]); return { known, count: 14, src: { words: w, sentences: w.flatMap((y) => y.ex).filter((s) => isReadable(s, known)), pool, level: x.l.id } } }),
      { known: taught, count: 24, src: { words: [...new Set(x.lessons.flatMap((l) => l.words))].map((h) => words.get(h)!), sentences: x.lessons.flatMap(lessonSentences), pool, level: x.l.id } },
    ]
    for (const { known, count, src } of sources) {
      const q = makeQuiz(src, count, 11)
      expect(q.length, x.l.id).toBe(count)
      const keys = q.map((y) => `${y.kind} ${y.prompt} ${y.s ? plain(y.s) : ''} ${y.word ?? ''} ${'text' in y ? y.text : ''}`)
      expect(new Set(keys).size, `${x.l.id}: ${keys.join('\n')}`).toBe(count)
      for (const y of q) {
        if (y.s) expect(isReadable(y.s, known), plain(y.s)).toBe(true)
        if ('from' in y && !(y.kind === 'trac-nghiem' && y.s)) for (const f of y.from) expect(known.has(f.h), f.h).toBe(true)
      }
    }
  }
})
it('âm tiết ở bài luyện âm đều có bản ghi, chữ nào cũng có nét', () => {
  for (const l of levels[0]!.lessons) for (const s of l.sounds ?? []) for (const i of s.items) for (const y of parsePinyin(i)) expect(existsSync(join(ROOT, `app/public/audio/s/${y.base.replace('ü', 'v')}${y.tone}.mp3`)), i).toBe(true)
  const strokes = new Set(readdirSync(join(dir, 'strokes')))
  const miss = [...new Set([...words.keys()].flatMap((h) => [...h]))].filter((c) => /\p{Script=Han}/u.test(c) && !strokes.has(`${c.codePointAt(0)!.toString(16)}.json`))
  expect(miss).toEqual([])
})
it('mọi câu, và mọi từ không có giọng người thật, đều có bản đọc đóng sẵn', () => {
  const missing = new Set<string>()
  const walk = (o: unknown): void => {
    if (Array.isArray(o)) return o.forEach(walk)
    if (!o || typeof o !== 'object') return
    const x = o as Record<string, unknown>
    const sentence = Array.isArray(x.w) && Array.isArray(x.p)
    const t = sentence ? (x.w as string[]).join('') : typeof x.h === 'string' && typeof x.p === 'string' && !x.a ? x.h : ''
    if (t && !existsSync(join(ROOT, 'app/public/audio/c', `${clipId(t)}.mp3`))) missing.add(t)
    if (!sentence) Object.values(x).forEach(walk)
  }
  for (const { l } of levels) { walk(json(`lessons/${l.id}.json`)); walk(json(`words/${l.id}.json`)) }
  expect([...missing].slice(0, 20), `${missing.size} thiếu`).toEqual([])
})
