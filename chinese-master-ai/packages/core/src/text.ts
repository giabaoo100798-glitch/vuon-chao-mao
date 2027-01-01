/** Chuẩn hoá chữ Hán để so đáp án: bỏ dấu câu, khoảng trắng. */
export const normHan = (s: string) => s.normalize('NFKC').replace(/[\p{P}\p{S}\s]/gu, '')
/** Chuẩn hoá tiếng Việt để so đáp án. */
export const normVi = (s: string) => s.normalize('NFC').toLowerCase().replace(/[\p{P}\p{S}]/gu, ' ').replace(/\s+/g, ' ').trim()

export function levenshtein<T>(a: ArrayLike<T>, b: ArrayLike<T>): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[b.length]!
}

/** 0–1 theo ký tự (Hán) hoặc theo từ (Việt). */
export function similarity(a: string, b: string, lang: 'zh' | 'vi'): number {
  const x = lang === 'zh' ? [...normHan(a)] : normVi(a).split(' ')
  const y = lang === 'zh' ? [...normHan(b)] : normVi(b).split(' ')
  const m = Math.max(x.length, y.length)
  return m ? 1 - levenshtein(x, y) / m : 1
}

/** Tên tệp giọng đọc đóng sẵn của một câu, tính từ chính câu đó (băm cyrb53). */
export function clipId(text: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (const ch of text.normalize('NFC')) {
    const c = ch.codePointAt(0)!
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}
