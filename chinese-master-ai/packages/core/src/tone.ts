import { SENTENCE_MODEL, WORD_MODEL, type ToneModel } from './tone-model.ts'
import { type PitchTrack, medianSemitone, semitone } from './pitch.ts'

export type Tone = 1 | 2 | 3 | 4 | 5

export interface Segment {
  /** Khung bắt đầu (bao gồm) và kết thúc (không bao gồm). */
  start: number
  end: number
}

const SILENCE_DB = -34
/** Bộ nhận dạng CTC phát chữ lệch so với cuối âm tiết khoảng này (giây). */
const ANCHOR_LAG = -0.03

/** Vùng có tiếng nói, hoặc null nếu bản ghi gần như im lặng. */
export function speechRegion(t: PitchTrack): Segment | null {
  const n = t.f0.length
  let a = -1
  let b = -1
  for (let i = 0; i < n; i++) if (t.f0[i]! > 0 && t.db[i]! > SILENCE_DB) { if (a < 0) a = i; b = i }
  if (a < 0) return null
  // Mở rộng về phía trước để ôm phụ âm đầu vô thanh.
  let k = a
  while (k > 0 && a - k < 18 && t.db[k - 1]! > SILENCE_DB - 6) k--
  return { start: k, end: b + 1 }
}

/**
 * Chia vùng tiếng nói thành đúng `count` âm tiết bằng quy hoạch động:
 * ranh giới được ưu tiên ở chỗ năng lượng trũng hoặc vô thanh, và các âm tiết
 * có độ dài tương đối đều nhau. Với câu dài, `anchors` là thời điểm (giây) bộ nhận
 * dạng phát ra từng chữ, giúp neo ranh giới đúng chỗ kể cả khi có quãng ngắt.
 */
export function segmentSyllables(t: PitchTrack, count: number, anchors?: Array<number | null>): Segment[] | null {
  const r = speechRegion(t)
  if (!r || count < 1) return null
  const len = r.end - r.start
  if (len < count * 5) return null
  if (count === 1) return [r]
  const at = (i: number) => Math.max(-50, t.db[r.start + i] ?? -50)
  // Điểm "trũng" của từng khung so với hai bên.
  const gain = new Float32Array(len + 1)
  for (let i = 1; i < len; i++) {
    let L = -50
    let R = -50
    for (let d = 1; d <= 12; d++) {
      if (i - d >= 0) L = Math.max(L, at(i - d))
      if (i + d < len) R = Math.max(R, at(i + d))
    }
    const dip = Math.min(L, R) - at(i)
    const unvoiced = t.f0[r.start + i] === 0 ? 1 : 0
    const p = t.f0[r.start + i - 1]!
    const q = t.f0[r.start + i + 1] ?? 0
    const jump = p > 0 && q > 0 ? Math.min(6, Math.abs(semitone(p) - semitone(q))) : 0
    gain[i] = Math.max(0, Math.min(25, dip)) / 8 + unvoiced * 0.9 + jump * 0.12
  }
  const mean = len / count
  const cost = (l: number, last: boolean) => {
    const z = Math.log(l / (last ? mean * 1.1 : mean * 0.97))
    return wDur * z * z + (l < 6 ? 4 : 0)
  }
  const anchor = anchors?.map((a) => (a == null ? null : (a + ANCHOR_LAG) / t.hop - r.start))
  const pull = (c: number, e: number) => {
    const a = anchor?.[c - 1]
    return a == null ? 0 : 0.6 * Math.min(36, ((e - a) / 6) ** 2)
  }
  const wDur = anchor ? 1 : 3.2
  const best = Array.from({ length: count + 1 }, () => new Float32Array(len + 1).fill(-1e9))
  const from = Array.from({ length: count + 1 }, () => new Int32Array(len + 1))
  best[0]![0] = 0
  for (let c = 1; c <= count; c++) {
    for (let e = c * 4; e <= len; e++) {
      if (c === count && e !== len) continue
      for (let s = Math.max((c - 1) * 4, 0); s <= e - 4; s++) {
        const prev = best[c - 1]![s]!
        if (prev < -1e8) continue
        const v = prev - cost(e - s, c === count) - (c < count ? pull(c, e) : 0) + (e < len ? gain[e]! : 0)
        if (v > best[c]![e]!) {
          best[c]![e] = v
          from[c]![e] = s
        }
      }
    }
  }
  const segs: Segment[] = []
  let e = len
  for (let c = count; c >= 1; c--) {
    const s = from[c]![e]!
    segs.unshift({ start: r.start + s, end: r.start + e })
    e = s
  }
  return segs
}

const POINTS = 10

/** Đường cao độ (bán cung) lấy mẫu đều 10 điểm trong phần vần của âm tiết. */
export function contour(t: PitchTrack, seg: Segment): number[] | null {
  let a = seg.start
  let b = seg.end
  // Lấy đoạn hữu thanh dài nhất, cho phép hở ngắn (giọng kẹt ở thanh 3).
  let best: Segment | null = null
  let s = -1
  let gap = 0
  for (let i = a; i <= b; i++) {
    const v = i < b && t.f0[i]! > 0 && t.db[i]! > SILENCE_DB
    if (v) {
      if (s < 0) s = i
      gap = 0
    } else if (s >= 0 && (++gap > 8 || i === b)) {
      const e = i - gap + 1
      if (!best || e - s > best.end - best.start) best = { start: s, end: e }
      s = -1
      gap = 0
    }
  }
  if (!best || best.end - best.start < 4) return null
  ;({ start: a, end: b } = best)
  const trim = Math.floor((b - a) * 0.08)
  a += trim
  b -= Math.floor(trim / 2)
  const xs: number[] = []
  const ys: number[] = []
  for (let i = a; i < b; i++) if (t.f0[i]! > 0) { xs.push(i); ys.push(semitone(t.f0[i]!)) }
  if (ys.length < 3) return null
  const out: number[] = []
  let j = 0
  for (let p = 0; p < POINTS; p++) {
    const x = a + ((b - 1 - a) * p) / (POINTS - 1)
    while (j < xs.length - 2 && xs[j + 1]! < x) j++
    const x0 = xs[j]!
    const x1 = xs[j + 1]!
    const k = Math.max(0, Math.min(1, (x - x0) / (x1 - x0 || 1)))
    out.push(ys[j]! + (ys[j + 1]! - ys[j]!) * k)
  }
  return out
}

export const FEATURES = POINTS + 12

/**
 * Đặc trưng của âm tiết thứ i: dáng đường nét, độ cao so với âm vực người nói,
 * độ dài tương đối và ngữ cảnh hai bên.
 */
export function toneFeatures(
  t: PitchTrack, segs: Segment[], contours: Array<number[] | null>, i: number, register: number,
): number[] | null {
  const c = contours[i]
  if (!c) return null
  const mean = c.reduce((a, b) => a + b, 0) / c.length
  const prev = contours[i - 1]
  const next = contours[i + 1]
  const dur = (s: Segment) => s.end - s.start
  const avg = segs.reduce((a, s) => a + dur(s), 0) / segs.length
  const seg = segs[i]!
  let voiced = 0
  let energy = 0
  for (let k = seg.start; k < seg.end; k++) {
    if (t.f0[k]! > 0) voiced++
    energy = Math.max(energy, t.db[k]! + 40)
  }
  const lo = Math.min(...c)
  const hi = Math.max(...c)
  return [
    ...c.map((v) => (v - mean) / 4),
    (mean - register) / 5,
    (c[0]! - register) / 5,
    (c[c.length - 1]! - register) / 5,
    (hi - lo) / 6,
    c.indexOf(lo) / c.length,
    Math.log(dur(seg) / avg),
    voiced / dur(seg),
    energy / 40,
    prev ? (c[0]! - prev[prev.length - 1]!) / 6 : 0,
    next ? (next[0]! - c[c.length - 1]!) / 6 : 0,
    i === 0 ? 1 : 0,
    i === segs.length - 1 ? 1 : 0,
  ]
}

/** Mạng nơ-ron nhỏ một lớp ẩn, trọng số huấn luyện bằng scripts/tone/train.py. */
export function classifyTone(features: number[], model: ToneModel = WORD_MODEL): [number, number, number, number, number] {
  const { mean, std, w1, b1, w2, b2 } = model
  const x = features.map((v, i) => (v - mean[i]!) / std[i]!)
  const h = b1.map((b, j) => Math.tanh(x.reduce((s, v, i) => s + v * w1[i]![j]!, b)))
  const z = b2.map((b, k) => h.reduce((s, v, j) => s + v * w2[j]![k]!, b))
  const m = Math.max(...z)
  const e = z.map((v) => Math.exp(v - m))
  const sum = e.reduce((a, b) => a + b, 0)
  return e.map((v) => v / sum) as [number, number, number, number, number]
}

export interface ToneResult {
  expected: Tone
  /** Thanh mà hệ thống nghe ra; null khi không đủ tín hiệu. */
  heard: Tone | null
  score: number
  contour: number[] | null
  segment: Segment
}

/**
 * Chấm thanh điệu cho cả cụm.
 * @param expected thanh thực tế cần đọc (đã áp dụng biến điệu)
 * @param register âm vực quen thuộc của người học (bán cung); nếu thiếu sẽ ước lượng từ bản ghi
 */
export function scoreTones(t: PitchTrack, expected: Tone[], register?: number | null, anchors?: Array<number | null>): ToneResult[] | null {
  const segs = segmentSyllables(t, expected.length, anchors)
  if (!segs) return null
  const own = medianSemitone(t)
  const reg = register != null && own != null ? (expected.length >= 4 ? (register + 2 * own) / 3 : (2 * register + own) / 3) : (own ?? 0)
  const contours = segs.map((s) => contour(t, s))
  const long = expected.length > 4
  return segs.map((segment, i) => {
    const want = expected[i]!
    const f = toneFeatures(t, segs, contours, i, reg)
    if (!f) return { expected: want, heard: null, score: want === 5 ? 70 : 0, contour: null, segment }
    const p = classifyTone(f, long ? SENTENCE_MODEL : WORD_MODEL)
    const top = Math.max(...p)
    const pw = p[want - 1]!
    // Chỉ kết luận sai khi đủ chắc chắn: báo lỗi oan làm người học mất niềm tin hơn là bỏ sót.
    // Ngưỡng chọn theo bảng đo của train.py; câu dài nối âm nhiều nên thận trọng hơn hẳn.
    const wrong = long ? pw < 0.12 && top > 0.6 : pw < 0.3 && top > 0.5
    const heard = wrong ? (p.indexOf(top) + 1) as Tone : want
    const score = wrong ? 65 * Math.sqrt(pw / top) : 75 + 25 * Math.min(1, pw / top)
    return { expected: want, heard, score: Math.round(score), contour: contours[i]!, segment }
  })
}
