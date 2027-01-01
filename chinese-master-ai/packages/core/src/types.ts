/** Kiểu dữ liệu nội dung học – sinh ra bởi scripts/build-content.ts */
export type LevelId = 'goc' | 'hsk1' | 'hsk2' | 'hsk3' | 'hsk4' | 'hsk5' | 'hsk6' | 'xuong'

/** Câu đã tách từ. `w` là các từ, `p` là pinyin tương ứng ('' với dấu câu). */
export interface Sentence {
  w: string[]
  p: string[]
  vi: string
  /** Nguồn: 'cma' = biên soạn cho ứng dụng, 'hsa' = hsk-sentences-audio (CC BY-SA 4.0). */
  src?: 'cma' | 'hsa'
}

export interface Word {
  /** Chữ Hán giản thể, đồng thời là khoá chính. */
  h: string
  p: string
  vi: string
  /** Âm Hán Việt, nếu có. */
  hv?: string
  level: LevelId
  ex: Sentence[]
  /** Gợi ý ghi nhớ. */
  mem: string
  /** Tên tệp bản ghi giọng người bản xứ, nếu có. */
  a?: string
}

export interface Grammar {
  title: string
  body: string
  ex: Sentence[]
}

export interface Dialogue {
  scene: string
  lines: Array<{ who: string; s: Sentence }>
}

export interface Lesson {
  id: string
  level: LevelId
  title: string
  zh: string
  goals: string[]
  words: string[]
  /** Từ có trong câu của bài nhưng chưa bài nào dạy; học ngay trong bài này. */
  extra?: string[]
  grammar: Grammar[]
  dialogue: Dialogue | null
  /** Bài học luyện âm (cấp Mất gốc). */
  sounds?: Array<{ label: string; note: string; items: string[] }>
}

export interface LevelInfo {
  id: LevelId
  name: string
  desc: string
  lessons: Array<{ id: string; title: string; zh: string; count: number }>
  wordCount: number
  packs: number
}

export interface CharInfo {
  c: string
  p: string[]
  hv?: string
  /** Nghĩa tiếng Việt của chữ. */
  vi?: string
  radical: string
  strokes: number
  /** Cấu tạo chữ, ví dụ ⿰亻尔 */
  ids: string
  parts: Array<{ c: string; vi?: string; role?: 'nghia' | 'am' }>
  type?: 'pictographic' | 'ideographic' | 'pictophonetic'
}

export interface Radical { c: string; n: number; name: string; vi: string; strokes: number; forms?: string }

export const plain = (s: Sentence) => s.w.join('')
export const isPunct = (w: string) => /^[\p{P}\p{S}\s]+$/u.test(w)

/** Tên riêng trong hội thoại. */
const NAMES = new Set(['阿南', '王芳', '小李', '小明', '小王', '王', '阮', '李'])
/** Tên người và số ghép: đọc hiểu được mà không cần dạy thành từ riêng. */
export const isFree = (w: string) => isPunct(w) || NAMES.has(w) || /^[\dA-Za-z%.]+$/.test(w) || /^(百分之[零一二三四五六七八九十百点]+|[零一二两三四五六七八九十百千万点]{2,})$/.test(w)
/** Câu chỉ gồm những từ trong `known`. */
export const isReadable = (s: Sentence, known: ReadonlySet<string>) => s.w.every((w) => known.has(w) || isFree(w))
