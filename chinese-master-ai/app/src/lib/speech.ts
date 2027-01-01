import { assess, resample, trackPitch, type PronunciationReport } from '@cma/core'
import { api, ApiError, getSession } from './api.ts'
import { RATE, type Recording, toWav } from './recorder.ts'
import { noteMistake, logEvent, setSettings, settings } from './store.ts'

export const canRecognise = () => { const s = getSession(); return !!s.token && !!s.features?.asr && navigator.onLine }

/** Chấm phát âm: đầy đủ trên máy chủ; không có mạng thì chấm riêng thanh điệu ngay trên máy. */
export async function assessSpeech(rec: Recording, text: string, pinyin: string): Promise<PronunciationReport & { offline: boolean }> {
  const reg = settings().register
  let r: PronunciationReport | null = null
  let offline = false
  if (canRecognise()) {
    const q = new URLSearchParams({ text, pinyin, ...(reg != null ? { register: String(reg) } : {}) })
    try {
      r = await api<PronunciationReport>(`/api/speech/assess?${q}`, { body: toWav(rec), type: 'audio/wav' })
    } catch (e) {
      if (e instanceof ApiError && e.status !== 0 && e.status < 500) throw e
    }
  }
  if (!r) {
    offline = true
    r = assess({ text, pinyin, track: trackPitch(rec.samples, rec.rate), heard: null, register: reg })
  }
  if (!r) throw new Error('Không nghe rõ giọng bạn. Hãy đến chỗ yên tĩnh hơn, để điện thoại gần miệng và đọc lại.')
  // Âm vực cập nhật dần; chỉ từ cụm có nhiều âm tiết để không lệch vì một thanh.
  if (r.register != null && (r.syllables.length >= 3 || reg == null)) setSettings({ register: reg == null ? r.register : Math.round((reg * 0.85 + r.register * 0.15) * 100) / 100 })
  for (const code of new Set(r.errors)) noteMistake(code, text.length <= 8 ? text : undefined)
  logEvent({ type: 'noi', ref: text.slice(0, 40), score: r.total })
  return { ...r, offline }
}
/** Gửi dần âm thanh để hiện chữ ngay khi đang nói. Chỉ để xem trước: kết quả cuối vẫn lấy từ cả bản ghi. */
export class LiveText {
  private id = crypto.randomUUID()
  private wait: Float32Array[] = []
  private rate = RATE
  private busy = false
  private done = false
  private on: (t: string) => void
  constructor(on: (t: string) => void) { this.on = on }
  push(x: Float32Array, rate: number): void {
    this.rate = rate
    this.wait.push(x)
    if (!this.busy && !this.done && this.wait.length * x.length > rate * 0.4) void this.send()
  }
  private async send(): Promise<void> {
    this.busy = true
    const all = new Float32Array(this.wait.reduce((n, c) => n + c.length, 0))
    let k = 0
    for (const c of this.wait) { all.set(c, k); k += c.length }
    this.wait = []
    try {
      const { text } = await api<{ text: string }>(`/api/speech/live/${this.id}`, { body: toWav({ samples: resample(all, this.rate, RATE), rate: RATE }), type: 'audio/wav', timeout: 4000 })
      if (!this.done) this.on(text)
    } catch { this.done = true } finally { this.busy = false }
  }
  stop(): void { this.done = true }
}
export const transcribe = async (rec: Recording) => (await api<{ text: string }>('/api/speech/transcribe', { body: toWav(rec), type: 'audio/wav' })).text
