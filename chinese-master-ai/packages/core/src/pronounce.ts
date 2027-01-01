import { applySandhi, parsePinyin, splitSyllable, type Syllable } from './pinyin.ts'
import { medianSemitone, type PitchTrack } from './pitch.ts'
import { scoreTones, type Tone, type ToneResult } from './tone.ts'

export interface SyllableReport {
  char: string
  /** Pinyin chuẩn có dấu. */
  target: string
  targetTone: Tone
  /** Âm hệ thống nhận dạng được (không dấu), null = không nghe thấy. */
  heard: string | null
  heardTone: Tone | null
  soundScore: number
  toneScore: number
  contour: number[] | null
  /** Các lỗi, giải thích bằng tiếng Việt. */
  tips: string[]
}

export interface PronunciationReport {
  total: number
  sound: number
  tone: number
  heardText: string | null
  syllables: SyllableReport[]
  summary: string
  /** Mã lỗi để lưu vào hồ sơ lỗi thường gặp, ví dụ "am:zh>ch", "thanh:2>3". */
  errors: string[]
  /** Âm vực đo được, dùng để hiệu chỉnh cho lần sau. */
  register: number | null
}

const TONE_NAME: Record<Tone, string> = {
  1: 'thanh 1 (cao, ngang)', 2: 'thanh 2 (đi lên)', 3: 'thanh 3 (xuống thấp rồi lên)', 4: 'thanh 4 (rơi mạnh)', 5: 'thanh nhẹ',
}

const TONE_HOW: Record<Tone, string> = {
  1: 'Giữ giọng CAO và NGANG từ đầu đến cuối, cao hơn thanh ngang tiếng Việt một chút, không để rơi xuống cuối âm.',
  2: 'Bắt đầu ở giọng trung bình rồi kéo LÊN cao, gần giống dấu sắc nhưng chậm và dài hơn – như khi hỏi lại “Hả?”.',
  3: 'Hạ giọng xuống THẤP, giữ ở đáy rồi mới nhấc nhẹ lên, gần giống dấu hỏi. Khi đứng trước âm khác chỉ cần giữ thấp, không cần lên.',
  4: 'Bắt đầu thật CAO rồi RƠI nhanh, dứt khoát như ra lệnh “Đi!”. Đừng đọc thành dấu huyền (thấp và chậm) hay dấu nặng (tắc ở cổ).',
  5: 'Đọc NGẮN và NHẸ, không nhấn, lướt theo âm đứng trước.',
}

const MIX: Partial<Record<string, string>> = {
  '1>4': 'Giọng bạn bị rơi xuống ở cuối.', '1>2': 'Giọng bạn đi lên, trong khi cần giữ ngang.', '1>3': 'Giọng bạn quá thấp.',
  '2>1': 'Giọng bạn giữ ngang, chưa kéo lên.', '2>3': 'Giọng bạn xuống quá thấp trước khi lên.', '2>4': 'Giọng bạn đi xuống, ngược hướng với thanh 2.',
  '3>2': 'Giọng bạn đi lên quá sớm, chưa xuống đủ thấp.', '3>4': 'Giọng bạn rơi từ trên cao; thanh 3 cần bắt đầu từ mức thấp.', '3>1': 'Giọng bạn giữ ở mức cao, cần hạ xuống thấp.',
  '4>1': 'Giọng bạn giữ ngang, chưa rơi xuống.', '4>3': 'Giọng bạn bắt đầu quá thấp; thanh 4 phải bắt đầu từ cao.', '4>2': 'Giọng bạn đi lên, ngược hướng với thanh 4.',
}

/** Mẹo đặt khẩu hình cho thanh mẫu/vận mẫu người Việt hay sai. */
const INITIAL_HOW: Record<string, string> = {
  zh: 'zh: cong lưỡi chạm vòm cứng, KHÔNG bật hơi – gần “tr” miền Trung/Nam.',
  ch: 'ch: cong lưỡi như zh nhưng BẬT HƠI mạnh – đặt tay trước miệng phải thấy luồng hơi.',
  sh: 'sh: cong lưỡi, hơi đi ra liên tục – gần “s” nặng miền Nam.',
  r: 'r: vị trí lưỡi như sh nhưng rung dây thanh, KHÔNG rung đầu lưỡi như “r” tiếng Việt.',
  z: 'z: đầu lưỡi chạm sau răng, tắc rồi xát “ts”, KHÔNG bật hơi – không phải “d/gi” tiếng Việt.',
  c: 'c: như z nhưng BẬT HƠI mạnh “ts-h” – không phải “c/k” tiếng Việt.',
  s: 's: đầu lưỡi sau răng trên, như “x” tiếng Việt.',
  j: 'j: mặt lưỡi áp vòm cứng, KHÔNG bật hơi – gần “ch” tiếng Việt, miệng dẹt.',
  q: 'q: như j nhưng BẬT HƠI mạnh.',
  x: 'x: mặt lưỡi gần vòm cứng, hơi đi ra “xi” – miệng dẹt như đang cười.',
  b: 'b: môi khép, KHÔNG rung dây thanh và không bật hơi – gần “p” trong “pin” đọc nhẹ.',
  p: 'p: môi khép rồi BẬT HƠI mạnh – không phải “ph”.',
  d: 'd: như “t” tiếng Việt, không bật hơi.',
  t: 't: như “th” tiếng Việt, BẬT HƠI.',
  g: 'g: như “c/k” tiếng Việt, không bật hơi.',
  k: 'k: như “kh” nhưng tắc hẳn rồi BẬT HƠI mạnh.',
  h: 'h: xát nhẹ ở cuống lưỡi, giữa “h” và “kh”.',
  f: 'f: như “ph” tiếng Việt.',
  l: 'l: đầu lưỡi chạm lợi trên, hơi thoát hai bên – tránh lẫn với n.',
  n: 'n: đầu lưỡi chạm lợi trên, hơi ra MŨI – tránh lẫn với l.',
}

function finalHow(want: string, got: string): string | null {
  if (want.includes('ü') && !got.includes('ü')) return 'ü: giữ lưỡi ở vị trí “i” rồi TRÒN MÔI, gần “uy” đọc liền.'
  if (want.endsWith('ng') && got.endsWith('n')) return `“${want}” kết thúc bằng -ng: cuống lưỡi nâng lên, miệng vẫn mở, hơi ra mũi.`
  if (want.endsWith('n') && got.endsWith('ng')) return `“${want}” kết thúc bằng -n: đầu lưỡi phải chạm lợi trên.`
  if (want === 'e') return 'e: gần “ơ” kéo dài, môi dẹt, không phải “e” tiếng Việt.'
  if (want === 'uo' || want === 'ou') return want === 'uo' ? 'uo: bắt đầu “u” rồi mở sang “ô”.' : 'ou: gần “âu” tiếng Việt.'
  return null
}

const ALIGN_GAP = 1

/** Độ giống nhau 0–1 giữa hai âm tiết (bỏ qua thanh). */
export function soundSimilarity(a: string, b: string): number {
  if (a === b) return 1
  const x = splitSyllable(a)
  const y = splitSyllable(b)
  const near = ['zh ch', 'zh z', 'ch c', 'sh s', 'z c', 'z s', 'zh j', 'ch q', 'sh x', 'j q', 'j z', 'q c', 's x', 'b p', 'd t', 'g k', 'n l', 'r l', 'h f', 'sh r', 'k h']
  const i = x.initial === y.initial ? 1 : near.includes(`${x.initial} ${y.initial}`) || near.includes(`${y.initial} ${x.initial}`) ? 0.55 : 0
  const f = x.final === y.final ? 1 : x.final.replace(/ng$/, 'n') === y.final.replace(/ng$/, 'n') ? 0.65 : x.final.replace('ü', 'u') === y.final.replace('ü', 'u') ? 0.6 : x.final.at(-1) === y.final.at(-1) ? 0.3 : 0
  return 0.45 * i + 0.55 * f
}

/** Căn chỉnh chuỗi âm nghe được với chuỗi âm chuẩn (Needleman–Wunsch): trả về chỉ số trong `got`. */
export function alignSounds(want: string[], got: string[]): Array<number | null> {
  const n = want.length
  const m = got.length
  const d = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0) * ALIGN_GAP))
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    const c = 1.6 * (1 - soundSimilarity(want[i - 1]!, got[j - 1]!))
    d[i]![j] = Math.min(d[i - 1]![j - 1]! + c, d[i - 1]![j]! + ALIGN_GAP, d[i]![j - 1]! + ALIGN_GAP)
  }
  const out: Array<number | null> = Array(n).fill(null)
  let i = n
  let j = m
  while (i > 0 && j > 0) {
    const c = 1.6 * (1 - soundSimilarity(want[i - 1]!, got[j - 1]!))
    if (Math.abs(d[i]![j]! - d[i - 1]![j - 1]! - c) < 1e-9) out[--i] = --j
    else if (Math.abs(d[i]![j]! - d[i - 1]![j]! - ALIGN_GAP) < 1e-9) i--
    else j--
  }
  return out
}

export interface AssessInput {
  text: string
  /** Pinyin của văn bản, mỗi âm tiết một phần, cách nhau bởi khoảng trắng. */
  pinyin: string
  track: PitchTrack
  /** Kết quả nhận dạng: chữ và pinyin. null = không có máy chủ nhận dạng (chỉ chấm thanh điệu). */
  heard: { text: string; pinyin: string; /** Thời điểm (giây) phát ra từng âm tiết. */ times?: number[] } | null
  register?: number | null
}

/** Âm vỏ "r" cuối (儿化) được gộp vào âm trước nên bỏ khỏi danh sách âm tiết. */
function syllablesOf(text: string, pinyin: string): { chars: string[]; syl: Syllable[] } {
  const chars = [...text].filter((c) => /\p{Script=Han}/u.test(c))
  const syl = parsePinyin(pinyin)
  if (chars.length !== syl.length) return { chars: syl.map((_, i) => chars[i] ?? ''), syl }
  const keep = syl.map((s, i) => !(chars[i] === '儿' && i > 0 && s.base !== 'er'))
  return { chars: chars.filter((_, i) => keep[i]), syl: syl.filter((_, i) => keep[i]) }
}

export function assess(input: AssessInput): PronunciationReport | null {
  const { chars, syl } = syllablesOf(input.text, input.pinyin)
  const tones = applySandhi(syl.map((s) => s.tone), chars)
  const heardSyl = input.heard ? parsePinyin(input.heard.pinyin).map((s) => s.base) : null
  const idx = heardSyl ? alignSounds(syl.map((s) => s.base), heardSyl) : null
  const got = idx && idx.map((i) => (i == null ? null : heardSyl![i]!))
  const times = input.heard?.times
  const anchors = idx && times && times.length === heardSyl!.length && syl.length > 1 ? idx.map((i) => (i == null ? null : times[i]!)) : undefined
  const toneRes: ToneResult[] | null = syl.length ? scoreTones(input.track, tones, input.register, anchors) : null
  if (!toneRes) return null
  // Với đúng một âm tiết, bộ nhận dạng thiếu ngữ cảnh nên chỉ tính nhẹ tay.
  const single = syl.length === 1
  const errors: string[] = []
  const syllables = syl.map((s, i): SyllableReport => {
    const t = toneRes[i]!
    const tips: string[] = []
    const heard = got ? got[i]! : null
    let soundScore = 100
    if (got) {
      const sim = heard ? soundSimilarity(s.base, heard) : 0
      soundScore = Math.round(single ? 60 + 40 * sim : 100 * sim)
      if (!heard && !single) {
        tips.push(`Không nghe rõ âm “${s.marked}”. Hãy đọc chậm và rõ từng âm.`)
        errors.push(`thieu:${s.base}`)
      } else if (heard && heard !== s.base && !(single && sim < 0.4)) {
        const g = splitSyllable(heard)
        if (g.initial !== s.initial) {
          errors.push(`am:${s.initial || '∅'}>${g.initial || '∅'}`)
          const how = INITIAL_HOW[s.initial]
          tips.push(`Nghe giống “${heard}” thay vì “${s.base}”.` + (how ? ` ${how}` : ''))
        }
        if (g.final !== s.final) {
          errors.push(`van:${s.final}>${g.final}`)
          const how = finalHow(s.final, g.final)
          if (how) tips.push(how)
          else if (g.initial === s.initial) tips.push(`Vần “${s.final}” đang nghe thành “${g.final}”. Nghe lại mẫu và chú ý độ mở miệng.`)
        }
      }
    }
    if (t.heard && t.heard !== t.expected && t.expected !== 5) {
      errors.push(`thanh:${t.expected}>${t.heard}`)
      const sandhi = t.expected !== s.tone ? ` (chữ này gốc là thanh ${s.tone} nhưng ở đây biến điệu thành thanh ${t.expected})` : ''
      tips.push(`Thanh điệu: cần ${TONE_NAME[t.expected]}${sandhi}. ${MIX[`${t.expected}>${t.heard}`] ?? ''} ${TONE_HOW[t.expected]}`.replace(/ +/g, ' '))
    }
    return { char: chars[i] ?? '', target: s.marked, targetTone: t.expected, heard, heardTone: t.heard, soundScore, toneScore: t.score, contour: t.contour, tips }
  })
  const avg = (f: (s: SyllableReport) => number) => Math.round(syllables.reduce((a, s) => a + f(s), 0) / syllables.length)
  const sound = avg((s) => s.soundScore)
  const tone = avg((s) => s.toneScore)
  const total = got ? Math.round(sound * 0.55 + tone * 0.45) : tone
  const bad = syllables.filter((s) => s.tips.length)
  const summary = total >= 90 ? 'Xuất sắc! Phát âm rất gần người bản xứ.'
    : total >= 75 ? `Tốt! ${bad.length ? `Chỉ cần sửa thêm: ${bad.map((s) => s.target).join(', ')}.` : 'Tiếp tục phát huy.'}`
    : total >= 55 ? `Khá ổn, người nghe hiểu được. Luyện lại: ${bad.map((s) => s.target).join(', ')}.`
    : 'Cần luyện thêm. Hãy nghe mẫu chậm, đọc từng âm rồi ghép lại.'
  return { total, sound, tone, heardText: input.heard?.text ?? null, syllables, summary, errors, register: medianSemitone(input.track) }
}

/** Diễn giải mã lỗi để hiển thị trong hồ sơ. */
export function describeError(code: string): string {
  const [kind, rest = ''] = code.split(':')
  const [a = '', b = ''] = rest.split('>')
  switch (kind) {
    case 'thanh': return `Đọc thanh ${a} thành thanh ${b}`
    case 'am': return `Âm đầu “${a}” đọc thành “${b}”`
    case 'van': return `Vần “${a}” đọc thành “${b}”`
    case 'thieu': return `Đọc thiếu hoặc không rõ âm “${a}”`
    case 'tu': return `Hay quên từ “${a}”`
    case 'viet': return `Viết sai nét chữ “${a}”`
    case 'nghe': return `Nghe nhầm thanh ${a} thành thanh ${b}`
    case 'nguphap': return `Ngữ pháp: ${rest}`
    default: return code
  }
}
