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
const glosses = (vi: string) => vi.replace(/\([^)]*\)/g, '').split(/[;,]/).map((x) => x.trim().toLowerCase()).filter(Boolean)
const overlap = (a: string, b: string) => { const s = new Set(glosses(a)); return glosses(b).some((x) => s.has(x)) }

/** Những từ có thể thay nhau trong cùng một chỗ trống; không dùng làm phương án nhiễu của nhau. */
const SWAPPABLE = ['他 她 它 他们', '你 您 你们', '我 我们', '不 没 没有 别 不用', '不是 是', '会 能 可以 应该 必须', '想 要 喜欢 爱 需要', '和 跟 与 同', '吗 吧 呢', '二 两 俩', '很 太 非常 最 真 更 挺 十分 比较 特别 极 相当 有点儿', '这 那 哪 这个 那个 这些 那些', '这儿 那儿 这里 那里', '里 上 下 中 下面 上面 里面 外面 前面 后面 旁边', '说 讲 谈', '看 看见 见 看看', '都 也 还', '就 才 再 又', '从 离 在 到 往 向', '几 多少', '但是 可是 不过 但 然而', '因为 由于', '如果 要是 假如', '时候 时间', '现在 今天 明天 昨天 后天 每天 今年 明年', '上午 中午 下午 早上 晚上', '星期五 星期六 星期四', '一点儿 一些 一下 一点', '了 过 着', '的 得 地', '给 对 为 替', '妈 妈妈 母', '爸爸 父亲', '医院 学校 商店 饭店 公司', '家 学校', '大 小', '收益 盈利 利润', '严谨 郑重 恰当 得体', '专业 职业', '尽管 虽然', '竟然 居然', '恐怕 也许 可能 大概', '立刻 马上', '经常 常常 总是', '刚 刚才 刚刚', '忽然 突然', '所有 全部 一切', '帮助 帮 帮忙', '知道 明白 了解 懂', '觉得 认为 以为']
  .map((x) => new Set(x.split(' ')))
const swappable = (a: string, b: string) => SWAPPABLE.some((g) => g.has(a) && g.has(b))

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

function choice(base: Omit<ChoiceQuestion, 'options' | 'answer' | 'from'>, w: Gloss & { mem?: string }, wrong: Gloss[], key: (x: Gloss) => string, rnd: () => number): ChoiceQuestion | null {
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

/** Tạo bài kiểm tra từ nội dung bài học thật; chia đều các dạng câu hỏi. */
export function makeQuiz(src: QuizSource, count: number, seed: number, kinds: QuestionKind[] = KINDS): Question[] {
  const rnd = seeded(seed)
  const pool = [...new Map<string, Gloss>([...src.words, ...(src.pool ?? [])].map((w) => [w.h, w])).values()]
  const words = shuffle(src.words, rnd)
  const sentences = shuffle([...new Map(src.sentences.filter((s) => s.vi).map((s) => [plain(s), s])).values()], rnd)
  let wi = 0
  let id = 0
  const real = (s: Sentence) => s.w.filter((w) => !isPunct(w))
  // Trong một đề, mỗi từ và mỗi câu chỉ được hỏi một lần ở cùng một dạng bài.
  const asked = new Set<string>()
  const once = (k: QuestionKind, x: string) => { if (asked.has(k + x)) return false; asked.add(k + x); return true }
  const nextWord = (k: QuestionKind) => {
    for (let n = 0; n < words.length; n++) { const w = words[wi++ % words.length]!; if (once(k, w.h)) return w }
    return null
  }
  const usedS = new Set<string>()
  const takeSentence = (k: QuestionKind, ok: (s: Sentence) => boolean) => {
    const free = (x: Sentence) => !asked.has(k + plain(x)) && ok(x)
    const s = sentences.find((x) => !usedS.has(plain(x)) && free(x)) ?? sentences.find(free)
    if (s) { usedS.add(plain(s)); once(k, plain(s)) }
    return s
  }

  const vi = (x: Gloss) => x.vi
  const han = (x: Gloss) => x.h
  const make: Record<QuestionKind, () => Question | null> = {
    'trac-nghiem': () => {
      const w = nextWord('trac-nghiem')
      if (!w) return null
      const base = { id: `q${id++}`, kind: 'trac-nghiem' as const, explain: wordNote(w), word: w.h }
      if (rnd() < 0.5) return choice({ ...base, prompt: 'Từ này nghĩa là gì?', text: w.h, pinyin: w.p }, w, distractors(w, src, pool, rnd, vi), vi, rnd)
      return choice({ ...base, prompt: 'Chọn từ tiếng Trung có nghĩa:', text: w.vi }, w, distractors(w, src, pool, rnd, han), han, rnd)
    },
    nghe: () => {
      const w = nextWord('nghe')
      if (!w) return null
      return choice({ id: `q${id++}`, kind: 'nghe', prompt: 'Nghe và chọn nghĩa đúng', audio: { text: w.h, pinyin: w.p }, explain: wordNote(w), word: w.h }, w, distractors(w, src, pool, rnd, vi), vi, rnd)
    },
    'dien-tu': () => {
      for (let k = 0; k < words.length; k++) {
        const w = words[wi++ % words.length]!
        const s = takeSentence('dien-tu', (x) => x.w.includes(w.h) && real(x).length >= 3)
        if (!s) continue
        const wrong = distractors(w, src, pool.filter((x) => x.h === w.h || (!s.w.includes(x.h) && !swappable(x.h, w.h) && !x.h.includes(w.h) && !w.h.includes(x.h))), rnd, han)
        return choice({
          id: `q${id++}`, kind: 'dien-tu', prompt: 'Chọn từ điền vào chỗ trống', text: s.w.map((t) => (t === w.h ? '＿＿' : t)).join(''), pinyin: s.vi,
          explain: `${plain(s)} – ${s.vi} ${wordNote(w)}`, word: w.h, s,
        }, w, wrong, han, rnd)
      }
      return null
    },
    'sap-xep': () => {
      // Chỉ lấy câu đơn: hai câu nối nhau có thể xếp đúng theo nhiều cách.
      const s = takeSentence('sap-xep', (x) => x.w.slice(0, -1).every((w) => !isPunct(w)) && real(x).length >= 3 && real(x).length <= 9 && new Set(real(x)).size >= 3)
      if (!s) return null
      const answer = real(s)
      let tokens = shuffle(answer, rnd)
      if (tokens.join() === answer.join()) tokens = [...tokens.slice(1), tokens[0]!]
      return { id: `q${id++}`, kind: 'sap-xep', prompt: 'Sắp xếp thành câu đúng', vi: s.vi, tokens, answer, s, explain: `${plain(s)} (${sentencePinyin(s)})` }
    },
    dich: () => {
      const s = takeSentence('dich', (x) => real(x).length >= 2 && real(x).length <= 12)
      if (!s) return null
      // Mất gốc và HSK 1 chọn nghĩa của câu thay vì tự gõ, vừa sức hơn và chấm luôn chính xác.
      if (src.level === 'goc' || src.level === 'hsk1') {
        const all = sentences.map((x) => ({ h: plain(x), p: sentencePinyin(x), vi: x.vi }))
        const me = all.find((x) => x.h === plain(s))!
        const wrong = shuffle(all.filter((x) => x.h !== me.h && x.vi !== me.vi), rnd).sort((a, b) => Math.abs(a.h.length - me.h.length) - Math.abs(b.h.length - me.h.length))
        const base = { id: `q${id++}`, kind: 'trac-nghiem' as const, prompt: 'Câu này nghĩa là gì?', text: me.h, pinyin: me.p, s, explain: `${me.h} (${me.p}) – ${me.vi}` }
        return choice(base, me, [...new Map(wrong.map((x) => [x.vi, x])).values()].slice(0, 3), vi, rnd)
      }
      const toZh = rnd() < 0.6
      return toZh
        ? { id: `q${id++}`, kind: 'dich', dir: 'vi-zh', prompt: 'Dịch sang tiếng Trung', source: s.vi, answer: plain(s), s, explain: `${plain(s)} (${sentencePinyin(s)})` }
        : { id: `q${id++}`, kind: 'dich', dir: 'zh-vi', prompt: 'Dịch sang tiếng Việt', source: plain(s), sourcePinyin: sentencePinyin(s), answer: s.vi, s, explain: s.vi }
    },
    noi: () => {
      const s = takeSentence('noi', (x) => real(x).length >= 2 && [...normHan(plain(x))].length <= 12)
      if (s) return { id: `q${id++}`, kind: 'noi', prompt: 'Đọc to câu sau', text: plain(s), pinyin: sentencePinyin(s), vi: s.vi, explain: `${plain(s)} (${sentencePinyin(s)}) – ${s.vi}` }
      const w = nextWord('noi')
      if (!w) return null
      return { id: `q${id++}`, kind: 'noi', prompt: 'Đọc to từ sau', text: w.h, pinyin: w.p, vi: w.vi, explain: wordNote(w), word: w.h }
    },
  }

  const out: Question[] = []
  for (let i = 0, fail = 0; out.length < count && fail < kinds.length * 2; i++) {
    const q = make[kinds[i % kinds.length]!]()
    if (q) { out.push(q); fail = 0 } else fail++
  }
  // Từ dễ đến khó: nhận mặt từ trước, ghép câu và nói sau.
  const rank = (q: Question) => (q.kind === 'trac-nghiem' && q.s ? 2.5 : KINDS.indexOf(q.kind))
  return out.map((q, i) => ({ q, i })).sort((a, b) => rank(a.q) - rank(b.q) || a.i - b.i).map((x) => x.q)
}

export interface Graded { score: number; correct: boolean; note?: string }

export const gradeChoice = (q: ChoiceQuestion, i: number): Graded => ({ score: i === q.answer ? 100 : 0, correct: i === q.answer })

const TIME = /^(今天|明天|昨天|后天|每天|现在|上午|中午|下午|早上|晚上|今晚|今年|明年|去年|星期.|周.|以后|以前|最近|平时|周末)$/
/** Từ chỉ thời gian đứng trước hay ngay sau chủ ngữ đều đúng: 明天我去 = 我明天去. */
function sameOrder(a: string[], b: string[]): boolean {
  const split = (t: string[]) => {
    let i = 0
    while (i < t.length && TIME.test(t[i]!)) i++
    if (i) return [t.slice(0, i).join(), t.slice(i).join()]
    const SUBJ = /^(我|你|您|他|她|它|我们|你们|他们)$/
    if (!SUBJ.test(t[0] ?? '')) return ['', t.join()]
    let j = 1
    while (j < t.length && TIME.test(t[j]!)) j++
    return [t.slice(1, j).join(), [t[0], ...t.slice(j)].join()]
  }
  return split(a).join('|') === split(b).join('|')
}
export function gradeOrder(q: OrderQuestion, tokens: string[]): Graded {
  const ok = tokens.join('') === q.answer.join('')
  if (ok) return { score: 100, correct: true }
  if (sameOrder(tokens, q.answer)) return { score: 100, correct: true, note: 'Cách xếp này cũng đúng. Câu mẫu đặt từ chỉ thời gian ở chỗ khác.' }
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
