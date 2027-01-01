import { similarity, normHan } from './text.ts'
import { isPunct, isReadable, plain, type Lesson, type LevelId, type Sentence, type Word } from './types.ts'

export type QuestionKind = 'trac-nghiem' | 'nghe' | 'dien-tu' | 'sap-xep' | 'dich' | 'noi'

/** Một từ kèm cách đọc và nghĩa, đủ để giải thích lựa chọn của người học. */
export type Gloss = Pick<Word, 'h' | 'p' | 'vi'>

interface Base { /** Câu mà câu hỏi lấy ra. */ s?: Sentence; /** Mẹo nhớ của từ được hỏi. */ mem?: string; id: string; kind: QuestionKind; prompt: string; explain: string; /** Từ vựng liên quan, để ghi lỗi. */ word?: string }
export interface ChoiceQuestion extends Base {
  kind: 'trac-nghiem' | 'nghe' | 'dien-tu'
  text?: string
  pinyin?: string
  audio?: { text: string; pinyin: string }
  options: string[]
  /** Từ đứng sau từng phương án, cùng thứ tự với `options`. */
  from: Gloss[]
  answer: number
}
export interface OrderQuestion extends Base { kind: 'sap-xep'; vi: string; tokens: string[]; answer: string[] }
export interface TranslateQuestion extends Base { kind: 'dich'; dir: 'vi-zh' | 'zh-vi'; source: string; sourcePinyin?: string; answer: string }
export interface SpeakQuestion extends Base { kind: 'noi'; text: string; pinyin: string; vi: string }
export type Question = ChoiceQuestion | OrderQuestion | TranslateQuestion | SpeakQuestion

/** Bộ sinh số ngẫu nhiên có hạt giống để bài kiểm tra tái lập được. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export function shuffle<T>(list: readonly T[], rnd: () => number): T[] {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[a[i], a[j]] = [a[j]!, a[i]!]
  }
  return a
}

const sentencePinyin = (s: Sentence) => s.p.filter(Boolean).join(' ')
const glosses = (vi: string) => vi.split(/[;,]/).map((x) => x.trim().toLowerCase()).filter(Boolean)
const overlap = (a: string, b: string) => { const s = new Set(glosses(a)); return glosses(b).some((x) => s.has(x)) }

/** Chọn 3 phương án nhiễu không trùng nghĩa: ưu tiên từ của chính bài này, rồi tới từ có độ dài gần bằng. */
function distractors(w: Word, src: QuizSource, pool: readonly Gloss[], rnd: () => number, key: (x: Gloss) => string): Gloss[] {
  const out: Gloss[] = []
  const own = new Set(src.words.map((x) => x.h))
  const rank = (x: Gloss) => Math.abs(x.h.length - w.h.length) * 2 + (own.has(x.h) ? 0 : 1)
  for (const x of shuffle(pool, rnd).sort((a, b) => rank(a) - rank(b))) {
    if (x.h === w.h || key(x) === key(w) || out.some((o) => key(o) === key(x)) || overlap(x.vi, w.vi) || x.p === w.p) continue
    out.push(x)
    if (out.length === 3) break
  }
  return out
}

function choice(base: Omit<ChoiceQuestion, 'options' | 'answer' | 'from'>, w: Word, wrong: Gloss[], key: (x: Gloss) => string, rnd: () => number): ChoiceQuestion | null {
  if (wrong.length < 3) return null
  const from = shuffle([w, ...wrong], rnd).map(({ h, p, vi }) => ({ h, p, vi }))
  return { ...base, ...(w.mem ? { mem: w.mem } : {}), from, options: from.map(key), answer: from.findIndex((x) => x.h === w.h) }
}

const wordNote = (w: Word) => `${w.h} (${w.p})${w.hv ? ` – Hán Việt: ${w.hv}` : ''}: ${w.vi}.`

export interface QuizSource {
  words: Word[]
  /** Chỉ gồm những câu người học đã gặp hoặc đọc được hết. */
  sentences: Sentence[]
  /** Từ đã dạy, dùng làm phương án nhiễu. */
  pool?: readonly Gloss[]
  level?: LevelId
}

export const lessonSentences = (l: Lesson): Sentence[] => [...l.grammar.flatMap((g) => g.ex), ...(l.dialogue?.lines.map((x) => x.s) ?? [])]

/**
 * Nguồn đề của một bài. Chỉ hỏi từ và câu đã dạy: câu của chính bài, cộng với câu ví dụ mà mọi từ đều nằm trong `taught`.
 * Cấp Mất gốc chỉ dùng câu của bài, vì người học chưa biết ngữ pháp nào khác.
 */
export function lessonSource(lesson: Lesson, words: Word[], taught: readonly Gloss[]): QuizSource {
  const known = new Set([...taught.map((w) => w.h), ...lesson.words, ...(lesson.extra ?? [])])
  const ex = lesson.level === 'goc' ? [] : words.flatMap((w) => w.ex).filter((s) => isReadable(s, known))
  return { words, sentences: [...lessonSentences(lesson), ...ex], pool: taught, level: lesson.level }
}

const KINDS: QuestionKind[] = ['trac-nghiem', 'nghe', 'dien-tu', 'sap-xep', 'dich', 'noi']
/** Người mất gốc chưa biết gõ chữ Hán nên không có phần dịch. */
const kindsFor = (level?: LevelId) => (level === 'goc' ? KINDS.filter((k) => k !== 'dich') : KINDS)

/** Tạo bài kiểm tra từ nội dung bài học thật; chia đều các dạng câu hỏi. */
export function makeQuiz(src: QuizSource, count: number, seed: number, kinds: QuestionKind[] = kindsFor(src.level)): Question[] {
  const rnd = seeded(seed)
  const pool = [...new Map<string, Gloss>([...src.words, ...(src.pool ?? [])].map((w) => [w.h, w])).values()]
  const words = shuffle(src.words, rnd)
  const sentences = shuffle([...new Map(src.sentences.filter((s) => s.vi).map((s) => [plain(s), s])).values()], rnd)
  let wi = 0
  let id = 0
  const nextWord = () => words[wi++ % words.length]!
  const real = (s: Sentence) => s.w.filter((w) => !isPunct(w))
  const usedS = new Set<string>()
  const takeSentence = (ok: (s: Sentence) => boolean) => {
    const s = sentences.find((x) => !usedS.has(plain(x)) && ok(x)) ?? sentences.find(ok)
    if (s) usedS.add(plain(s))
    return s
  }

  const vi = (x: Gloss) => x.vi
  const han = (x: Gloss) => x.h
  const make: Record<QuestionKind, () => Question | null> = {
    'trac-nghiem': () => {
      if (!words.length) return null
      const w = nextWord()
      const base = { id: `q${id++}`, kind: 'trac-nghiem' as const, explain: wordNote(w), word: w.h }
      if (rnd() < 0.5) return choice({ ...base, prompt: 'Từ này nghĩa là gì?', text: w.h, pinyin: w.p }, w, distractors(w, src, pool, rnd, vi), vi, rnd)
      return choice({ ...base, prompt: 'Chọn từ tiếng Trung có nghĩa:', text: w.vi }, w, distractors(w, src, pool, rnd, han), han, rnd)
    },
    nghe: () => {
      if (!words.length) return null
      const w = nextWord()
      return choice({ id: `q${id++}`, kind: 'nghe', prompt: 'Nghe và chọn nghĩa đúng', audio: { text: w.h, pinyin: w.p }, explain: wordNote(w), word: w.h }, w, distractors(w, src, pool, rnd, vi), vi, rnd)
    },
    'dien-tu': () => {
      for (let k = 0; k < words.length; k++) {
        const w = nextWord()
        const s = takeSentence((x) => x.w.includes(w.h) && real(x).length >= 3)
        if (!s) continue
        const wrong = distractors(w, src, pool.filter((x) => x.h === w.h || !s.w.includes(x.h)), rnd, han)
        return choice({
          id: `q${id++}`, kind: 'dien-tu', prompt: 'Chọn từ điền vào chỗ trống', text: s.w.map((t) => (t === w.h ? '＿＿' : t)).join(''), pinyin: s.vi,
          explain: `${plain(s)} – ${s.vi} ${wordNote(w)}`, word: w.h, s,
        }, w, wrong, han, rnd)
      }
      return null
    },
    'sap-xep': () => {
      // Chỉ lấy câu đơn: hai câu nối nhau có thể xếp đúng theo nhiều cách.
      const s = takeSentence((x) => x.w.slice(0, -1).every((w) => !isPunct(w)) && real(x).length >= 3 && real(x).length <= 9 && new Set(real(x)).size >= 3)
      if (!s) return null
      const answer = real(s)
      let tokens = shuffle(answer, rnd)
      if (tokens.join() === answer.join()) tokens = [...tokens.slice(1), tokens[0]!]
      return { id: `q${id++}`, kind: 'sap-xep', prompt: 'Sắp xếp thành câu đúng', vi: s.vi, tokens, answer, s, explain: `${plain(s)} (${sentencePinyin(s)})` }
    },
    dich: () => {
      const s = takeSentence((x) => real(x).length >= 2 && real(x).length <= 12)
      if (!s) return null
      // HSK 1 chỉ dịch sang tiếng Việt; gõ câu tiếng Trung bắt đầu từ HSK 2.
      const toZh = src.level !== 'hsk1' && rnd() < 0.6
      return toZh
        ? { id: `q${id++}`, kind: 'dich', dir: 'vi-zh', prompt: 'Dịch sang tiếng Trung', source: s.vi, answer: plain(s), s, explain: `${plain(s)} (${sentencePinyin(s)})` }
        : { id: `q${id++}`, kind: 'dich', dir: 'zh-vi', prompt: 'Dịch sang tiếng Việt', source: plain(s), sourcePinyin: sentencePinyin(s), answer: s.vi, s, explain: s.vi }
    },
    noi: () => {
      const s = takeSentence((x) => real(x).length >= 2 && [...normHan(plain(x))].length <= 12)
      if (s) return { id: `q${id++}`, kind: 'noi', prompt: 'Đọc to câu sau', text: plain(s), pinyin: sentencePinyin(s), vi: s.vi, explain: `${plain(s)} (${sentencePinyin(s)}) – ${s.vi}` }
      if (!words.length) return null
      const w = nextWord()
      return { id: `q${id++}`, kind: 'noi', prompt: 'Đọc to từ sau', text: w.h, pinyin: w.p, vi: w.vi, explain: wordNote(w), word: w.h }
    },
  }

  const out: Question[] = []
  for (let i = 0, fail = 0; out.length < count && fail < kinds.length * 2; i++) {
    const q = make[kinds[i % kinds.length]!]()
    if (q) { out.push(q); fail = 0 } else fail++
  }
  // Từ dễ đến khó: nhận mặt từ trước, ghép câu và nói sau.
  return out.map((q, i) => ({ q, i })).sort((a, b) => KINDS.indexOf(a.q.kind) - KINDS.indexOf(b.q.kind) || a.i - b.i).map((x) => x.q)
}

export interface Graded { score: number; correct: boolean; note?: string }

export const gradeChoice = (q: ChoiceQuestion, i: number): Graded => ({ score: i === q.answer ? 100 : 0, correct: i === q.answer })

export function gradeOrder(q: OrderQuestion, tokens: string[]): Graded {
  const ok = tokens.join('') === q.answer.join('')
  if (ok) return { score: 100, correct: true }
  return { score: 0, correct: false }
}

/** Chấm dịch ngoại tuyến bằng độ giống với đáp án mẫu. Khi có mạng, máy chủ AI sẽ chấm chính xác hơn. */
export function gradeTranslationOffline(q: TranslateQuestion, text: string): Graded {
  const s = similarity(text, q.answer, q.dir === 'vi-zh' ? 'zh' : 'vi')
  const score = Math.round(100 * s)
  return {
    score, correct: score >= 75,
    note: score === 100 ? undefined : score >= 75 ? 'Gần khớp đáp án mẫu.' : score < 40 ? undefined : 'Khác đáp án mẫu. Câu của bạn vẫn có thể đúng theo cách diễn đạt khác – hãy so sánh, hoặc nhờ Gia sư AI xem giúp.',
  }
}
