import { HttpError } from '../errors.ts'

/** Đọc WAV PCM 16-bit; gộp về một kênh. */
export function decodeWav(b: Buffer): { samples: Float32Array; rate: number } {
  const bad = new HttpError(400, 'Tệp âm thanh không đúng định dạng WAV 16-bit.')
  if (b.length < 44 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WAVE') throw bad
  let rate = 0
  let ch = 0
  for (let p = 12; p + 8 <= b.length;) {
    const id = b.toString('latin1', p, p + 4)
    const size = b.readUInt32LE(p + 4)
    const at = p + 8
    if (id === 'fmt ' && at + 16 <= b.length) {
      if (b.readUInt16LE(at) !== 1 || b.readUInt16LE(at + 14) !== 16) throw bad
      ch = b.readUInt16LE(at + 2)
      rate = b.readUInt32LE(at + 4)
    } else if (id === 'data') {
      if (ch < 1 || ch > 2 || rate < 8000 || rate > 96000) throw bad
      const n = Math.floor(Math.min(size, b.length - at) / 2 / ch)
      const samples = new Float32Array(n)
      for (let i = 0; i < n; i++) {
        let s = 0
        for (let c = 0; c < ch; c++) s += b.readInt16LE(at + (i * ch + c) * 2)
        samples[i] = s / ch / 32768
      }
      return { samples, rate }
    }
    p = at + size + (size & 1)
  }
  throw bad
}

export function encodeWav(samples: Float32Array, rate: number): Buffer {
  const b = Buffer.alloc(44 + samples.length * 2)
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVEfmt ', 8, 'latin1')
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34)
  b.write('data', 36, 'latin1'); b.writeUInt32LE(samples.length * 2, 40)
  for (let i = 0; i < samples.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i]! * 32767))), 44 + i * 2)
  return b
}
