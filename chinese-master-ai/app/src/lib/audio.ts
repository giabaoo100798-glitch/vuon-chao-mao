import { parsePinyin } from '@cma/core'
import { getSession, request } from './api.ts'
import { native } from './native.ts'
import { settings } from './store.ts'

/** Nguồn giọng đọc đã dùng, để giao diện nói rõ cho người học. */
export type VoiceSource = 'nguoi' | 'ai' | 'may' | 'ghep'
export interface Utterance { text: string; pinyin?: string; /** Tên bản ghi người bản xứ. */ a?: string | undefined }

/** Trình duyệt chặn tự phát tiếng khi người dùng chưa chạm vào trang. */
export class BlockedError extends Error {}

let el: HTMLAudioElement | null = null
let turn = 0
const blobs = new Map<string, string>()

export function stopAudio(): void {
  turn++
  el?.pause()
  if (!native) globalThis.speechSynthesis?.cancel()
  else void import('@capacitor-community/text-to-speech').then((m) => m.TextToSpeech.stop()).catch(() => {})
}

function playUrl(url: string, rate: number, id: number): Promise<void> {
  return new Promise((resolve, reject) => {
    if (id !== turn) return resolve()
    el ??= new Audio()
    const a = el
    a.onended = () => resolve()
    a.onpause = () => { if (!a.ended) resolve() }
    a.onerror = () => reject(new Error('Không phát được âm thanh.'))
    a.src = url
    a.playbackRate = rate
    a.preservesPitch = true
    a.play().catch((e: DOMException) => (e.name === 'AbortError' ? resolve() : reject(e.name === 'NotAllowedError' ? new BlockedError('Chạm vào nút loa để nghe.') : new Error('Không phát được âm thanh.'))))
  })
}

async function serverVoice(text: string, slow: boolean): Promise<string | null> {
  const s = getSession()
  if (!s.token || !s.features?.tts || !navigator.onLine) return null
  const q = new URLSearchParams({ text, voice: settings().voice, slow: slow ? '1' : '0' }).toString()
  const hit = blobs.get(q)
  if (hit) return hit
  const path = `/api/speech/tts?${q}`
  try {
    // Câu đã nghe được giữ lại để nghe lại khi mất mạng hoặc mạng chậm.
    const store = await globalThis.caches?.open('giong-doc-v1').catch(() => null)
    const key = new Request(`${location.origin}/__tts__?${q}`)
    let blob = await (await store?.match(key))?.blob()
    if (!blob) {
      const r = await request(path)
      blob = await r.blob()
      void store?.put(key, new Response(blob)).catch(() => {})
    }
    const url = URL.createObjectURL(blob)
    blobs.set(q, url)
    if (blobs.size > 120) { const [k, v] = blobs.entries().next().value!; URL.revokeObjectURL(v); blobs.delete(k) }
    return url
  } catch {
    return null
  }
}

let zhVoice: SpeechSynthesisVoice | null | undefined
async function deviceVoice(text: string, slow: boolean, id: number): Promise<boolean> {
  if (native) {
    try {
      const { TextToSpeech } = await import('@capacitor-community/text-to-speech')
      if (!(await TextToSpeech.isLanguageSupported({ lang: 'zh-CN' })).supported) return false
      if (id === turn) await TextToSpeech.speak({ text, lang: 'zh-CN', rate: slow ? 0.6 : 0.9 })
      return true
    } catch { return false }
  }
  const synth = globalThis.speechSynthesis
  if (!synth) return false
  if (zhVoice === undefined) {
    if (!synth.getVoices().length) await new Promise<void>((r) => { synth.addEventListener('voiceschanged', () => r(), { once: true }); setTimeout(r, 700) })
    const v = synth.getVoices()
    zhVoice = v.find((x) => /^zh[-_]CN/i.test(x.lang) && x.localService) ?? v.find((x) => /^zh[-_]CN/i.test(x.lang)) ?? null
  }
  if (!zhVoice || id !== turn) return false
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text)
    u.voice = zhVoice!
    u.lang = 'zh-CN'
    u.rate = slow ? 0.6 : 0.9
    u.onend = () => resolve(true)
    u.onerror = (e) => resolve(e.error === 'canceled' || e.error === 'interrupted')
    synth.speak(u)
  })
}

const syllableUrl = (base: string, tone: number) => `/audio/s/${base.replace('ü', 'v')}${tone}.mp3`

/** Phát một từ hoặc câu: người thật → giọng AI máy chủ → giọng của máy → ghép âm tiết. */
export async function play(u: Utterance, o: { slow?: boolean } = {}): Promise<VoiceSource | null> {
  stopAudio()
  const id = turn
  const slow = !!o.slow
  if (u.a) {
    try { await playUrl(`/audio/${u.a}.mp3`, slow ? 0.7 : 1, id); return 'nguoi' } catch (e) { if (e instanceof BlockedError) throw e }
    if (id !== turn) return null
  }
  const url = await serverVoice(u.text, slow)
  if (id !== turn) return null
  if (url) { try { await playUrl(url, 1, id); return 'ai' } catch (e) { if (e instanceof BlockedError) throw e } }
  if (id !== turn) return null
  if (await deviceVoice(u.text, slow, id)) return 'may'
  if (id !== turn) return null
  const syl = parsePinyin(u.pinyin ?? '')
  if (!syl.length) throw new Error('Chưa có giọng đọc cho câu này. Hãy đăng nhập máy chủ, hoặc cài giọng tiếng Trung trong cài đặt điện thoại.')
  for (const s of syl) {
    if (id !== turn) return null
    await playUrl(syllableUrl(s.base, s.tone), slow ? 0.8 : 1.15, id).catch(() => {})
  }
  return 'ghep'
}
export const playSyllable = async (marked: string, slow = false): Promise<void> => {
  const s = parsePinyin(marked)[0]
  if (!s) return
  stopAudio()
  await playUrl(syllableUrl(s.base, s.tone), slow ? 0.7 : 1, turn)
}
