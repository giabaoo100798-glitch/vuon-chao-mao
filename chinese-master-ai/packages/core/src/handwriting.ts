/**
 * Kiểm tra chữ viết tay tự do so với dữ liệu nét chuẩn (Make Me a Hanzi).
 * Hệ toạ độ chuẩn: khung 1024×1024, trục y hướng LÊN, gốc dưới lệch -124.
 */
export type Pt = [number, number]

export interface StrokeIssue { stroke: number; kind: 'thu-tu' | 'huong' | 'hinh' | 'vi-tri'; text: string }
export interface WritingReport {
  score: number
  expected: number
  drawn: number
  issues: StrokeIssue[]
  summary: string
  /** Nét chuẩn khớp với từng nét người học viết (-1 = không khớp). */
  match: number[]
}

const SAMPLES = 16

function pathLength(p: Pt[]): number {
  let s = 0
  for (let i = 1; i < p.length; i++) s += Math.hypot(p[i]![0] - p[i - 1]![0], p[i]![1] - p[i - 1]![1])
  return s
}

export function resamplePath(p: Pt[], n = SAMPLES): Pt[] {
  if (p.length === 1) return Array.from({ length: n }, () => p[0]!)
  const step = pathLength(p) / (n - 1)
  if (step === 0) return Array.from({ length: n }, () => p[0]!)
  const out: Pt[] = [p[0]!]
  let acc = 0
  let prev = p[0]!
  for (let i = 1; i < p.length; i++) {
    let d = Math.hypot(p[i]![0] - prev[0], p[i]![1] - prev[1])
    while (acc + d >= step && out.length < n - 1) {
      const k = (step - acc) / d
      const q: Pt = [prev[0] + (p[i]![0] - prev[0]) * k, prev[1] + (p[i]![1] - prev[1]) * k]
      out.push(q)
      prev = q
      d = Math.hypot(p[i]![0] - prev[0], p[i]![1] - prev[1])
      acc = 0
    }
    acc += d
    prev = p[i]!
  }
  while (out.length < n) out.push(p[p.length - 1]!)
  return out
}

/** Đưa cả chữ về khung chuẩn: căn theo tâm và cỡ tổng thể, giữ tỉ lệ. */
function normalise(strokes: Pt[][]): Pt[][] {
  const all = strokes.flat()
  const xs = all.map((p) => p[0])
  const ys = all.map((p) => p[1])
  const x0 = Math.min(...xs)
  const x1 = Math.max(...xs)
  const y0 = Math.min(...ys)
  const y1 = Math.max(...ys)
  const k = 1 / Math.max(x1 - x0, y1 - y0, 1)
  return strokes.map((s) => s.map(([x, y]) => [(x - (x0 + x1) / 2) * k, (y - (y0 + y1) / 2) * k] as Pt))
}

const dist = (a: Pt[], b: Pt[]) => a.reduce((s, p, i) => s + Math.hypot(p[0] - b[i]![0], p[1] - b[i]![1]), 0) / a.length
const centre = (a: Pt[]): Pt => [a.reduce((s, p) => s + p[0], 0) / a.length, a.reduce((s, p) => s + p[1], 0) / a.length]
/** Sai khác hình dáng sau khi bỏ qua vị trí. */
function shapeDist(a: Pt[], b: Pt[]): number {
  const ca = centre(a)
  const cb = centre(b)
  return dist(a.map((p) => [p[0] - ca[0], p[1] - ca[1]] as Pt), b.map((p) => [p[0] - cb[0], p[1] - cb[1]] as Pt))
}

/**
 * @param drawn nét người học, toạ độ màn hình (y hướng xuống) – đơn vị tuỳ ý
 * @param medians đường giữa của nét chuẩn (y hướng lên)
 */
export function checkWriting(drawn: Pt[][], medians: Pt[][]): WritingReport {
  const user = drawn.filter((s) => s.length > 0)
  const expected = medians.length
  if (!user.length) return { score: 0, expected, drawn: 0, issues: [], summary: 'Chưa có nét nào.', match: [] }
  const A = normalise(user).map((s) => resamplePath(s))
  const B = normalise(medians.map((m) => m.map(([x, y]) => [x, -y] as Pt))).map((s) => resamplePath(s))

  // Ghép nét: tham lam theo chi phí nhỏ nhất, có phạt nhẹ khi lệch thứ tự.
  const pairs: Array<{ i: number; j: number; c: number; rev: boolean }> = []
  A.forEach((a, i) => B.forEach((b, j) => {
    const f = dist(a, b) + 0.5 * shapeDist(a, b)
    const r = [...a].reverse()
    const g = dist(r, b) + 0.5 * shapeDist(r, b)
    pairs.push({ i, j, c: Math.min(f, g) + 0.012 * Math.abs(i - j), rev: g + 0.03 < f })
  }))
  pairs.sort((x, y) => x.c - y.c)
  const match = Array<number>(A.length).fill(-1)
  const info = new Map<number, { c: number; rev: boolean }>()
  const used = new Set<number>()
  for (const p of pairs) {
    if (match[p.i] !== -1 || used.has(p.j) || p.c > 0.42) continue
    match[p.i] = p.j
    used.add(p.j)
    info.set(p.i, p)
  }

  const issues: StrokeIssue[] = []
  let good = 0
  let last = -1
  match.forEach((j, i) => {
    if (j < 0) {
      issues.push({ stroke: i, kind: 'hinh', text: `Nét bạn viết thứ ${i + 1} không khớp với nét nào của chữ.` })
      return
    }
    const { c, rev } = info.get(i)!
    let v = Math.max(0, 1 - Math.max(0, c - 0.08) / 0.4)
    if (rev) {
      issues.push({ stroke: i, kind: 'huong', text: `Nét ${j + 1}: viết ngược hướng. Quy tắc chung là từ trái sang phải, từ trên xuống dưới.` })
      v *= 0.5
    }
    if (j < last) {
      issues.push({ stroke: i, kind: 'thu-tu', text: `Nét ${j + 1} phải được viết trước nét ${last + 1}.` })
      v *= 0.65
    }
    if (c > 0.27) issues.push({ stroke: i, kind: 'vi-tri', text: `Nét ${j + 1} lệch vị trí hoặc sai độ dài so với mẫu.` })
    last = Math.max(last, j)
    good += v
  })
  const missing = B.map((_, j) => j).filter((j) => !used.has(j))
  if (missing.length) issues.push({ stroke: -1, kind: 'hinh', text: `Thiếu nét: ${missing.map((j) => j + 1).join(', ')}.` })
  const extra = Math.max(0, A.length - expected)
  const score = Math.round((100 * good) / (expected + extra))
  const summary = score >= 90 ? 'Rất đẹp! Đúng nét, đúng thứ tự.'
    : score >= 70 ? 'Đúng chữ. Chỉnh lại vài nét bên dưới để đẹp hơn.'
    : score >= 45 ? 'Gần đúng. Xem lại thứ tự và hướng nét rồi viết lại.'
    : 'Chưa giống chữ mẫu. Hãy xem lại hoạt hình từng nét.'
  return { score, expected, drawn: user.length, issues, summary, match }
}
