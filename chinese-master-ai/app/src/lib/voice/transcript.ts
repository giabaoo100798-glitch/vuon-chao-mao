import type { Transcript } from '@cma/ai/speech'

const isHan = (c: string) => /\p{Script=Han}/u.test(c)
const utf8 = new TextEncoder()

/** Tách lời nhận dạng thành từng chữ kèm thời điểm. */
export function readResult(r: { text: string; tokens: string[]; timestamps: number[] }): Transcript {
  const chars: string[] = []
  const times: number[] = []
  const add = (c: string, t: number) => { if (c.trim()) { chars.push(c); times.push(t) } }
  const text = [...r.text.replaceAll('<unk>', '')].filter((c) => c.trim())
  const keep = r.tokens.flatMap((t, i) => (t.includes('<unk>') ? [] : [i]))
  const stamps = keep.map((i) => r.timestamps[i]!)
  const marks = keep.map((i) => r.tokens[i]!.replace(/[▁\s]/g, ''))
  const raw = marks.join('')
  if (raw === text.join('')) {
    marks.forEach((t, i) => { for (const c of [...t].some(isHan) ? [...t] : [t]) add(c, stamps[i]!) })
    return { chars, times }
  }
  // Mô hình tách theo byte: mỗi ký hiệu (hoặc <0xNN>) ứng với một byte UTF-8 của chữ.
  const at = marks.flatMap((t, i) => (/^<0x[0-9A-F]{2}>$/.test(t) ? [stamps[i]!] : [...t].map((c) => (isHan(c) ? [stamps[i]!, stamps[i]!, stamps[i]!] : [stamps[i]!])).flat()))
  let k = 0
  for (const c of text) { add(c, at[Math.min(k, at.length - 1)] ?? 0); k += utf8.encode(c).length }
  return { chars, times }
}
