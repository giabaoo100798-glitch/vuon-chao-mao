import type { Tone } from './tone.ts'

const MARKS: Record<string, [string, Tone]> = {}
const TABLE: Record<string, string> = { a: 'āáǎà', e: 'ēéěè', i: 'īíǐì', o: 'ōóǒò', u: 'ūúǔù', ü: 'ǖǘǚǜ', n: '\u0000ńňǹ', m: '\u0000ḿ\u0000\u0000' }
for (const [v, s] of Object.entries(TABLE)) [...s].forEach((c, i) => { if (c !== '\u0000') MARKS[c] = [v, (i + 1) as Tone] })

export interface Syllable {
  /** Âm tiết không dấu, dùng ü. */
  base: string
  tone: Tone
  initial: string
  final: string
  /** Dạng có dấu thanh để hiển thị. */
  marked: string
}

const INITIALS = ['zh', 'ch', 'sh', 'b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'h', 'j', 'q', 'x', 'r', 'z', 'c', 's']

/** Tách thanh mẫu / vận mẫu, quy y- w- và j/q/x+u về dạng chuẩn. */
export function splitSyllable(base: string): { initial: string; final: string } {
  const initial = INITIALS.find((i) => base.startsWith(i)) ?? ''
  let final = base.slice(initial.length)
  if (!initial) {
    if (final.startsWith('yu')) final = 'ü' + final.slice(2)
    else if (final.startsWith('yi')) final = final.slice(1)
    else if (final.startsWith('y')) final = 'i' + final.slice(1)
    else if (final.startsWith('wu')) final = final.slice(1)
    else if (final.startsWith('w')) final = 'u' + final.slice(1)
  } else if ('jqx'.includes(initial) && final.startsWith('u')) final = 'ü' + final.slice(1)
  const full: Record<string, string> = { iu: 'iou', ui: 'uei', un: 'uen', ün: 'ün' }
  return { initial, final: full[final] ?? final }
}

/** "hǎo" hoặc "hao3" → Syllable */
export function parseSyllable(raw: string): Syllable {
  let tone: Tone = 5
  let base = ''
  for (const c of raw.normalize('NFC').toLowerCase()) {
    const m = MARKS[c]
    if (m) {
      base += m[0]
      tone = m[1]
    } else if (c >= '1' && c <= '5') tone = Number(c) as Tone
    else if (c === '0') tone = 5
    else if (c === 'v') base += 'ü'
    else if (/[a-zü]/.test(c)) base += c
  }
  return { base, tone, ...splitSyllable(base), marked: markTone(base, tone) }
}

export function markTone(base: string, tone: Tone): string {
  if (tone === 5) return base
  const i = base.includes('a') ? base.indexOf('a')
    : base.includes('e') ? base.indexOf('e')
    : base.includes('ou') ? base.indexOf('o')
    : Math.max(...['i', 'o', 'u', 'ü'].map((v) => base.lastIndexOf(v)))
  if (i < 0) return base
  const c = TABLE[base[i]!]![tone - 1]!
  return base.slice(0, i) + c + base.slice(i + 1)
}

export const parsePinyin = (s: string): Syllable[] =>
  s.split(/[\s·'’-]+/).filter((x) => /[a-zü]/i.test(x.normalize('NFD'))).map(parseSyllable)

/**
 * Thanh thực tế khi đọc: 3+3 → 2+3, biến điệu của 不 và 一.
 * @param chars chữ Hán tương ứng từng âm tiết (có thể bỏ trống)
 */
export function applySandhi(tones: Tone[], chars: string[] = []): Tone[] {
  const out = [...tones]
  for (let i = 0; i < out.length - 1; i++) {
    const next = tones[i + 1]!
    if (chars[i] === '不' && next === 4) out[i] = 2
    else if (chars[i] === '一' && tones[i] === 1 && chars[i - 1] !== '第' && !/[一二三四五六七八九十零]/.test(chars[i + 1] ?? '') && !/[一二三四五六七八九十零]/.test(chars[i - 1] ?? ''))
      out[i] = next === 4 || next === 5 ? 2 : 4
  }
  // Chuỗi thanh 3 liền nhau: mọi thanh 3 đứng trước thanh 3 đọc thành thanh 2.
  for (let i = 0; i < out.length - 1; i++) if (tones[i] === 3 && tones[i + 1] === 3) out[i] = 2
  return out
}
