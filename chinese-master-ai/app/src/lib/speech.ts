import { assess, resample, trackPitch, type PronunciationReport } from '@cma/core'
import { api, ApiError, getSession, useSession } from './api.ts'
import { RATE, type Recording, toWav } from './recorder.ts'
import { dropLive, hear, hearLive, useVoiceKit, voiceKit } from './voice/index.ts'
import { noteMistake, logEvent, setSettings, settings } from './store.ts'

export const canRecognise = () => { const s = getSession(); return !!s.token && !!s.features?.asr && navigator.onLine }
/** Nhận dạng được tiếng Trung không: qua máy chủ, hoặc ngay trên máy khi đã tải bộ giọng nói. */
export const useCanHear = () => { const s = useSession(); const k = useVoiceKit(); return (!!s.token && !!s.features?.asr) || !!k.ear }

/** Chấm phát âm: đầy đủ nhờ máy chủ hoặc bộ giọng nói trên máy; thiếu cả hai thì chỉ chấm thanh điệu. */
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
  if (!r && voiceKit().ear) {
    try {
      const [t, { heardPinyin }] = await Promise.all([hear(rec), import('@cma/ai/speech')])
      r = assess({ text, pinyin, track: trackPitch(rec.samples, rec.rate), heard: heardPinyin(t, text, pinyin), register: reg })
    } catch { /* còn cách chấm riêng thanh điệu */ }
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
/** Hiện chữ ngay khi đang nói. Trên máy, đây cũng là kết quả cuối; qua máy chủ thì chỉ để xem trước. */
export class LiveText {
  private id = crypto.randomUUID()
  private local = !canRecognise() && !!voiceKit().ear
  private wait: Float32Array[] = []
  private rate = RATE
  private busy: Promise<void> | null = null
  private done = false
  private failed = false
  private on: (t: string) => void
  constructor(on: (t: string) => void) { this.on = on; if (this.local) dropLive() }
  push(x: Float32Array, rate: number): void {
    this.rate = rate
    if (this.done || this.failed) return
    this.wait.push(x)
    if (!this.busy && this.wait.length * x.length > rate * 0.4) this.busy = this.send().finally(() => { this.busy = null })
  }
  private take(): Float32Array {
    const all = new Float32Array(this.wait.reduce((n, c) => n + c.length, 0))
    let k = 0
    for (const c of this.wait) { all.set(c, k); k += c.length }
    this.wait = []
    return all
  }
  private async send(): Promise<void> {
    const all = this.take()
    try {
      const text = this.local
        ? (await hearLive(all, this.rate, false)).chars.join('')
        : (await api<{ text: string }>(`/api/speech/live/${this.id}`, { body: toWav({ samples: resample(all, this.rate, RATE), rate: RATE }), type: 'audio/wav', timeout: 4000 })).text
      if (!this.done) this.on(text)
    } catch { this.failed = true }
  }
  /** Kết quả cuối nếu đã nghe trọn trong lúc nói; null = cần nghe lại cả bản ghi. */
  async final(): Promise<string | null> {
    if (!this.local || this.done) { this.stop(); return null }
    this.done = true
    await this.busy
    if (this.failed) { dropLive(); return null }
    try { return (await hearLive(this.take(), this.rate, true)).chars.join('') } catch { return null }
  }
  stop(): void { if (this.done) return; this.done = true; if (this.local) dropLive() }
}
export async function transcribe(rec: Recording): Promise<string> {
  if (canRecognise() || !voiceKit().ear) return (await api<{ text: string }>('/api/speech/transcribe', { body: toWav(rec), type: 'audio/wav' })).text
  return (await hear(rec)).chars.join('')
}
