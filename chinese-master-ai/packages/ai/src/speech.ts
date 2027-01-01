import { pinyin } from 'pinyin-pro'
import { parsePinyin } from '@cma/core'

/** Chữ nhận dạng được và lúc bắt đầu của từng chữ, tính bằng giây. */
export interface Transcript { chars: string[]; times: number[] }
const isHan = (c: string) => /\p{Script=Han}/u.test(c)

/**
 * Pinyin của lời nhận dạng. Chữ trùng với văn bản mẫu dùng luôn âm của mẫu để
 * tránh chấm sai chữ đa âm (vd 行 xíng/háng).
 */
export function heardPinyin(t: Transcript, text: string, target: string): { text: string; pinyin: string; times: number[] } {
  const chars = [...text].filter(isHan)
  const syl = target.trim().split(/\s+/)
  const known = new Map<string, string>()
  if (chars.length === syl.length) chars.forEach((c, i) => known.set(c, syl[i]!))
  const erhua = chars.some((c, i) => c === '儿' && i > 0 && parsePinyin(known.get('儿') ?? 'er')[0]?.base !== 'er')
  const list = t.chars.map((c, i) => ({ c, t: t.times[i]! })).filter((x) => isHan(x.c) && !(erhua && x.c === '儿'))
  const auto = pinyin(list.map((x) => x.c).join(''), { type: 'array' })
  return { text: t.chars.join(''), pinyin: list.map((x, i) => known.get(x.c) ?? auto[i]!).join(' '), times: list.map((x) => x.t) }
}
