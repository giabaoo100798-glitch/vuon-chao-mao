/**
 * Theo dõi cao độ (F0) bằng tự tương quan chuẩn hoá + quy hoạch động (Viterbi),
 * theo ý tưởng của Boersma (1993). Viết thuần TypeScript để chạy được cả trên
 * điện thoại (chấm thanh điệu ngoại tuyến) lẫn máy chủ.
 */
export interface PitchTrack {
  /** Khoảng cách giữa hai khung, tính bằng giây. */
  hop: number
  /** F0 từng khung (Hz), 0 = vô thanh. */
  f0: Float32Array
  /** Năng lượng từng khung (dB so với khung to nhất, ≤ 0). */
  db: Float32Array
}

export const PITCH_RATE = 16000
const HOP = 160
const WIN = 640
const F_MIN = 70
const F_MAX = 500
const CANDS = 5

const hann = Float32Array.from({ length: WIN }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / WIN))
const LAG_MIN = Math.floor(PITCH_RATE / F_MAX)
const LAG_MAX = Math.ceil(PITCH_RATE / F_MIN)
/** Tự tương quan của chính cửa sổ, dùng để khử ảnh hưởng của cửa sổ. */
const winAc = (() => {
  const r = new Float32Array(LAG_MAX + 2)
  for (let l = 0; l < r.length; l++) {
    let s = 0
    for (let i = 0; i + l < WIN; i++) s += hann[i]! * hann[i + l]!
    r[l] = s
  }
  const r0 = r[0]!
  return r.map((v) => v / r0)
})()

/** Đổi tần số lấy mẫu (nội suy tuyến tính, có lọc trung bình khi hạ tần). */
export function resample(x: Float32Array, from: number, to = PITCH_RATE): Float32Array {
  if (from === to) return x
  const ratio = from / to
  const out = new Float32Array(Math.floor(x.length / ratio))
  const half = Math.max(0.5, ratio / 2)
  for (let i = 0; i < out.length; i++) {
    const c = i * ratio
    if (ratio <= 1) {
      const k = Math.floor(c)
      const a = x[k] ?? 0
      out[i] = a + ((x[k + 1] ?? a) - a) * (c - k)
      continue
    }
    // Lọc tam giác để giảm chồng phổ.
    let s = 0
    let w = 0
    for (let k = Math.ceil(c - 2 * half); k <= c + 2 * half; k++) {
      const v = x[k]
      if (v === undefined) continue
      const g = 1 - Math.abs(k - c) / (2 * half)
      if (g <= 0) continue
      s += v * g
      w += g
    }
    out[i] = w ? s / w : 0
  }
  return out
}

/** Bộ lọc bậc hai (RBJ) chạy tại chỗ trên bản sao. */
function biquad(x: Float32Array, kind: 'lp' | 'hp', fc: number): Float32Array {
  const w = (2 * Math.PI * fc) / PITCH_RATE
  const alpha = Math.sin(w) / (2 * Math.SQRT1_2)
  const c = Math.cos(w)
  const a0 = 1 + alpha
  const k = kind === 'lp' ? (1 - c) / 2 : (1 + c) / 2
  const b0 = k / a0
  const b1 = ((kind === 'lp' ? 2 : -2) * k) / a0
  const a1 = (-2 * c) / a0
  const a2 = (1 - alpha) / a0
  const y = new Float32Array(x.length)
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < x.length; i++) {
    const v = x[i]!
    const o = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2
    x2 = x1; x1 = v; y2 = y1; y1 = o
    y[i] = o
  }
  return y
}

export function trackPitch(input: Float32Array, rate: number): PitchTrack {
  const raw = biquad(resample(input, rate), 'hp', 70)
  // Dải 70–900 Hz chứa các hoạ âm quan trọng; bỏ phần cao giúp chịu được tiếng ồn.
  const x = biquad(biquad(raw, 'lp', 900), 'lp', 900)
  const n = Math.max(1, Math.floor((x.length - WIN) / HOP) + 1)
  const db = new Float32Array(n)
  const rms = new Float32Array(n)
  let peak = 1e-6
  for (let t = 0; t < n; t++) {
    let e = 0
    for (let i = 0; i < WIN; i++) {
      const v = (raw[t * HOP + i] ?? 0) * hann[i]!
      e += v * v
    }
    rms[t] = Math.sqrt(e / WIN)
    if (rms[t]! > peak) peak = rms[t]!
  }
  // Trừ nền ồn (phân vị 10%) để vùng im lặng thực sự "im" cả khi thu âm trong xưởng.
  const floor = Float32Array.from(rms).sort()[Math.floor(n * 0.1)]!
  const noise = floor < peak * 0.25 ? floor : 0
  for (let t = 0; t < n; t++) db[t] = 20 * Math.log10(Math.max(Math.sqrt(Math.max(0, rms[t]! ** 2 - (1.5 * noise) ** 2)), 1e-7) / peak)

  // Ứng viên: chỉ số 0 luôn là "vô thanh".
  const freq = new Float32Array(n * (CANDS + 1))
  const str = new Float32Array(n * (CANDS + 1)).fill(-1e3)
  const buf = new Float32Array(WIN)
  const ac = new Float32Array(LAG_MAX + 2)
  for (let t = 0; t < n; t++) {
    const base = t * (CANDS + 1)
    // Khung càng nhỏ tiếng thì càng dễ bị coi là vô thanh.
    str[base] = 0.42 + Math.max(0, (-db[t]! - 22) * 0.03)
    if (db[t]! < -42) continue
    let mean = 0
    for (let i = 0; i < WIN; i++) mean += x[t * HOP + i] ?? 0
    mean /= WIN
    for (let i = 0; i < WIN; i++) buf[i] = ((x[t * HOP + i] ?? 0) - mean) * hann[i]!
    let r0 = 0
    for (let i = 0; i < WIN; i++) r0 += buf[i]! * buf[i]!
    if (r0 <= 0) continue
    for (let l = LAG_MIN - 1; l <= LAG_MAX + 1; l++) {
      let s = 0
      for (let i = 0; i + l < WIN; i++) s += buf[i]! * buf[i + l]!
      ac[l] = s / r0 / winAc[l]!
    }
    const found: Array<[number, number]> = []
    for (let l = LAG_MIN; l <= LAG_MAX; l++) {
      const a = ac[l - 1]!
      const b = ac[l]!
      const c = ac[l + 1]!
      if (b < 0.3 || b < a || b <= c) continue
      const d = (0.5 * (a - c)) / (a - 2 * b + c || -1e-9)
      const lag = l + d
      const v = Math.min(1, b - 0.25 * (a - c) * d)
      // Ưu tiên nhẹ tần số cao để tránh nhầm xuống quãng tám dưới.
      found.push([PITCH_RATE / lag, v - 0.01 * Math.log2((F_MIN * lag) / PITCH_RATE)])
    }
    found.sort((p, q) => q[1] - p[1])
    found.slice(0, CANDS).forEach(([f, v], k) => {
      freq[base + 1 + k] = f
      str[base + 1 + k] = v
    })
  }

  // Viterbi
  const K = CANDS + 1
  const score = new Float32Array(n * K)
  const back = new Uint8Array(n * K)
  for (let k = 0; k < K; k++) score[k] = str[k]!
  for (let t = 1; t < n; t++) {
    for (let k = 0; k < K; k++) {
      const f = freq[t * K + k]!
      let best = -Infinity
      let arg = 0
      for (let j = 0; j < K; j++) {
        const g = freq[(t - 1) * K + j]!
        const cost = f > 0 && g > 0 ? 0.9 * Math.abs(Math.log2(f / g)) : f > 0 || g > 0 ? 0.12 : 0
        const s = score[(t - 1) * K + j]! - cost
        if (s > best) {
          best = s
          arg = j
        }
      }
      score[t * K + k] = best + str[t * K + k]!
      back[t * K + k] = arg
    }
  }
  const f0 = new Float32Array(n)
  let k = 0
  for (let j = 1; j < K; j++) if (score[(n - 1) * K + j]! > score[(n - 1) * K + k]!) k = j
  for (let t = n - 1; t >= 0; t--) {
    f0[t] = freq[t * K + k]!
    k = back[t * K + k]!
  }
  return { hop: HOP / PITCH_RATE, f0, db }
}

export const semitone = (hz: number) => 12 * Math.log2(hz / 100)

/** Trung vị cao độ (bán cung) của các khung hữu thanh – đại diện âm vực người nói. */
export function medianSemitone(track: PitchTrack): number | null {
  const v = Array.from(track.f0).filter((f) => f > 0).map(semitone).sort((a, b) => a - b)
  return v.length < 5 ? null : v[v.length >> 1]!
}
