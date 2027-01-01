import { resample } from '@cma/core'
import { stopAudio } from './audio.ts'

export const RATE = 16000
export interface Recording { samples: Float32Array; rate: number }

const micError = (e: unknown): Error => {
  const n = (e as DOMException)?.name
  if (n === 'NotAllowedError') return new Error('Ứng dụng chưa được phép dùng micro. Hãy bật quyền Micro cho Chinese Master AI trong cài đặt.')
  if (n === 'NotFoundError') return new Error('Không tìm thấy micro trên thiết bị này.')
  if (n === 'NotReadableError') return new Error('Micro đang được ứng dụng khác sử dụng.')
  return new Error('Không mở được micro.')
}

/** Ghi âm một lượt nói; tự dừng khi người học ngừng nói. */
export class Recorder {
  private ctx: AudioContext | null = null
  private media: MediaStream | null = null
  private chunks: Float32Array[] = []
  private n = 0
  private heard = false
  private quiet = 0
  private floor = 0.01
  private ended = false
  onLevel: (v: number) => void = () => {}
  onSilence: () => void = () => {}
  onAudio: (x: Float32Array, rate: number) => void = () => {}
  private max: number
  constructor(maxSeconds = 20) { this.max = maxSeconds }

  async start(): Promise<void> {
    stopAudio()
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Trình duyệt này không hỗ trợ ghi âm, hoặc trang chưa chạy trên https.')
    try {
      this.media = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true } })
      this.ctx = new AudioContext()
      await this.ctx.resume()
      await this.ctx.audioWorklet.addModule('/recorder-worklet.js')
    } catch (e) {
      this.cleanup()
      throw micError(e)
    }
    if (this.ended) { this.cleanup(); return }
    const node = new AudioWorkletNode(this.ctx, 'recorder', { numberOfOutputs: 0 })
    node.port.onmessage = (e) => this.push(e.data as Float32Array)
    this.ctx.createMediaStreamSource(this.media).connect(node)
  }

  private push(x: Float32Array): void {
    if (this.ended) return
    this.chunks.push(x)
    this.onAudio(x, this.ctx!.sampleRate)
    this.n += x.length
    let s = 0
    for (const v of x) s += v * v
    const rms = Math.sqrt(s / x.length)
    const dt = x.length / this.ctx!.sampleRate
    // Nền ồn: bám nhanh xuống, bám chậm lên.
    this.floor = rms < this.floor ? rms * 0.3 + this.floor * 0.7 : this.floor * (1 + 0.15 * dt)
    this.onLevel(Math.min(1, rms * 7))
    if (rms > Math.max(0.012, this.floor * 3)) { this.heard = true; this.quiet = 0 } else this.quiet += dt
    if ((this.heard && this.quiet > 1.1) || this.n / this.ctx!.sampleRate > this.max) { this.heard = false; this.quiet = 0; this.onSilence() }
  }

  stop(): Recording {
    const rate = this.ctx?.sampleRate ?? RATE
    const all = new Float32Array(this.n)
    let k = 0
    for (const c of this.chunks) { all.set(c, k); k += c.length }
    this.cancel()
    return { samples: resample(all, rate, RATE), rate: RATE }
  }
  cancel(): void { this.ended = true; this.cleanup() }
  private cleanup(): void {
    this.media?.getTracks().forEach((t) => t.stop())
    void this.ctx?.close().catch(() => {})
    this.media = null
    this.ctx = null
  }
}

/** Mã hoá WAV PCM 16-bit mono. */
export function toWav({ samples, rate }: Recording): Blob {
  const b = new DataView(new ArrayBuffer(44 + samples.length * 2))
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) b.setUint8(o + i, s.charCodeAt(i)) }
  str(0, 'RIFF'); b.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVEfmt ')
  b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true)
  b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true)
  str(36, 'data'); b.setUint32(40, samples.length * 2, true)
  samples.forEach((v, i) => b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true))
  return new Blob([b.buffer as ArrayBuffer], { type: 'audio/wav' })
}
