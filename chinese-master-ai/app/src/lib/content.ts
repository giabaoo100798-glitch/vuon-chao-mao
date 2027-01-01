import type { CharInfo, Gloss, Lesson, LevelId, LevelInfo, Radical, Word } from '@cma/core'

/** Nội dung học nằm sẵn trong ứng dụng; mỗi tệp chỉ tải khi cần. */
const cache = new Map<string, Promise<unknown>>()
function load<T>(file: string): Promise<T> {
  let p = cache.get(file)
  if (!p) {
    p = fetch(`/content/${file}`).then((r) => {
      if (!r.ok || !(r.headers.get('content-type') ?? 'json').includes('json')) throw new Error(`Không tải được dữ liệu bài học (${file}).`)
      return r.json()
    })
    p.catch(() => cache.delete(file))
    cache.set(file, p)
  }
  return p as Promise<T>
}

export type IndexEntry = [pinyin: string, vi: string, level: LevelId, hanViet: string]
export interface ContentIndex { version: string; levels: LevelInfo[]; words: Record<string, IndexEntry> }
interface LevelWords { words: Word[]; rest: string[] }

export const PACK = 20
export const getIndex = () => load<ContentIndex>('index.json')
export const getLessons = (level: LevelId) => load<Lesson[]>(`lessons/${level}.json`)
export const getLevelWords = (level: LevelId) => load<LevelWords>(`words/${level}.json`)
export const getChars = () => load<Record<string, CharInfo>>('chars.json')
export const getRadicals = () => load<Radical[]>('radicals.json')

export interface StrokeData { strokes: string[]; medians: [number, number][][]; radStrokes?: number[] }
export const getStrokes = (c: string) => load<StrokeData>(`strokes/${c.codePointAt(0)!.toString(16)}.json`)

/** Lấy thông tin đầy đủ của các từ, giữ nguyên thứ tự; bỏ qua từ không có trong dữ liệu. */
export async function getWords(list: readonly string[]): Promise<Word[]> {
  const { words } = await getIndex()
  const levels = new Set(list.map((h) => words[h]?.[2]).filter((l): l is LevelId => !!l))
  const all = new Map<string, Word>()
  for (const l of await Promise.all([...levels].map(getLevelWords))) for (const w of l.words) all.set(w.h, w)
  return list.map((h) => all.get(h)).filter((w): w is Word => !!w)
}

export async function findLesson(id: string): Promise<{ lesson: Lesson; level: LevelInfo; next: string | null } | null> {
  const { levels } = await getIndex()
  const level = levels.find((l) => l.lessons.some((x) => x.id === id))
  if (!level) return null
  const list = await getLessons(level.id)
  const i = list.findIndex((l) => l.id === id)
  return { lesson: list[i]!, level, next: list[i + 1]?.id ?? null }
}

const ORDER: LevelId[] = ['goc', 'hsk1', 'hsk2', 'hsk3', 'hsk4', 'hsk5', 'hsk6']
/** Các từ đã được dạy theo lộ trình, tính hết bài `until`, hoặc hết cấp nếu không nêu bài. */
export async function getTaught(level: LevelId, until?: string): Promise<Gloss[]> {
  const path: LevelId[] = level === 'xuong' ? ['goc', 'hsk1', 'xuong'] : ORDER.slice(0, ORDER.indexOf(level) + 1)
  const [{ words }, ...all] = await Promise.all([getIndex(), ...path.map(getLessons)])
  const lessons = all.flat()
  const end = lessons.findIndex((l) => l.id === until)
  const seen = new Set((end < 0 ? lessons : lessons.slice(0, end + 1)).flatMap((l) => [...l.words, ...(l.extra ?? [])]))
  return [...seen].filter((h) => words[h]).map((h) => ({ h, p: words[h]![0], vi: words[h]![1] }))
}

export async function getPack(level: LevelId, n: number): Promise<Word[]> {
  const { rest } = await getLevelWords(level)
  return getWords(rest.slice((n - 1) * PACK, n * PACK))
}

/** Bỏ dấu để tìm không cần gõ dấu: "hoc" → học, "xuexiao" → xué xiào. */
export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()

export interface SearchHit { h: string; e: IndexEntry }
let folded: Array<{ h: string; e: IndexEntry; py: string; vi: string; hv: string }> | null = null
export async function search(q: string, limit = 60): Promise<SearchHit[]> {
  const term = q.trim()
  if (!term) return []
  const { words } = await getIndex()
  folded ??= Object.entries(words).map(([h, e]) => ({ h, e, py: fold(e[0]).replace(/[\s’']/g, ''), vi: fold(e[1]), hv: fold(e[3]) }))
  const f = fold(term)
  const py = f.replace(/\s/g, '')
  const raw = term.toLowerCase()
  const scored: Array<[number, SearchHit]> = []
  for (const x of folded) {
    let s = 0
    if (x.h === term) s = 100
    else if (x.h.startsWith(term)) s = 80
    else if (x.h.includes(term)) s = 60
    else if (x.py === py) s = 75
    else if (new RegExp(`(^|[;,(] ?)${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[;,) ])`).test(x.vi)) s = x.e[1].toLowerCase().includes(raw) ? 78 : 62
    else if (x.hv === f) s = 58
    else if (x.py.startsWith(py)) s = 45
    else if (x.vi.includes(f)) s = x.e[1].toLowerCase().includes(raw) ? 50 : 30
    if (s) scored.push([s - x.h.length, { h: x.h, e: x.e }])
  }
  return scored.sort((a, b) => b[0] - a[0]).slice(0, limit).map((x) => x[1])
}
