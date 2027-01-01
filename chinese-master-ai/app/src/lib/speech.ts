import { assess, trackPitch, type PronunciationReport } from '@cma/core'
import { api, ApiError, getSession } from './api.ts'
import { type Recording, toWav } from './recorder.ts'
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
export const transcribe = async (rec: Recording) => (await api<{ text: string }>('/api/speech/transcribe', { body: toWav(rec), type: 'audio/wav' })).text
