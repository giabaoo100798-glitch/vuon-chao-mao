import { clipId, parsePinyin, type Voice } from '@cma/core'
import { getSession, request } from './api.ts'
import { native } from './native.ts'
import { settings } from './store.ts'
import { speakLocal, voiceKit } from './voice/index.ts'

/** Nguồn giọng đọc đã dùng, để giao diện nói rõ cho người học. */
export type VoiceSource = 'nguoi' | 'ai' | 'may' | 'ghep'
export interface Utterance { text: string; pinyin?: string; /** Tên bản ghi người bản xứ. */ a?: string | undefined; /** Giọng riêng, ví dụ của nhân vật; mặc định theo cài đặt. */ v?: Voice }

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

const query = (text: string, slow: boolean, voice: Voice) => new URLSearchParams({ text, voice, slow: slow ? '1' : '0' }).toString()
async function serverVoice(text: string, slow: boolean, voice: Voice = settings().voice): Promise<string | null> {
  const s = getSession()
  if (!s.token || !s.features?.tts || !navigator.onLine) return null
  const q = query(text, slow, voice)
  return kept(q, async () => (await request(`/api/speech/tts?${q}`)).blob())
}
let speaking: Promise<unknown> = Promise.resolve()
/** Giọng đọc chạy trên máy. Làm lần lượt từng câu, và bỏ những câu không còn cần khi người học đã ngắt lời. */
async function localVoice(text: string, slow: boolean, id: number, voice: Voice = settings().voice): Promise<string | null> {
  if (!voiceKit().mouth) return null
  const job = speaking.then(() => (id === turn ? kept(`may=1&${query(text, slow, voice)}`, () => speakLocal(text, slow, voice), false) : null))
  speaking = job
  return job
}
async function kept(q: string, make: () => Promise<Blob>, save = true): Promise<string | null> {
  const hit = blobs.get(q)
  if (hit) return hit
  try {
    // Câu đã nghe được giữ lại để nghe lại khi mất mạng hoặc mạng chậm.
    const store = save ? await globalThis.caches?.open('giong-doc-v1').catch(() => null) : null
    const key = new Request(`${location.origin}/__tts__?${q}`)
    let blob = await (await store?.match(key))?.blob()
    if (!blob) {
      blob = await make()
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

/** Phát một từ hoặc câu: người thật → giọng AI đóng sẵn hoặc của máy chủ → giọng của máy → ghép âm tiết. */
export async function play(u: Utterance, o: { slow?: boolean } = {}): Promise<VoiceSource | null> {
  stopAudio()
  const id = turn
  const slow = !!o.slow
  if (u.a) {
    try { await playUrl(`/audio/${u.a}.mp3`, slow ? 0.7 : 1, id); return 'nguoi' } catch (e) { if (e instanceof BlockedError) throw e }
    if (id !== turn) return null
  }
  // Giọng nữ mặc định đã đóng sẵn trong ứng dụng; giọng khác thì hỏi máy chủ trước.
  const clip = async () => { try { await playUrl(`/audio/c/${clipId(u.text)}.mp3`, slow ? 0.75 : 1, id); return true } catch (e) { if (e instanceof BlockedError) throw e; return false } }
  const server = async () => {
    const url = await serverVoice(u.text, slow, u.v)
    if (!url || id !== turn) return false
    try { await playUrl(url, 1, id); return true } catch (e) { if (e instanceof BlockedError) throw e; return false }
  }
  for (const from of !u.v && settings().voice === 'nu' ? [clip, server] : [server, clip]) {
    if (await from()) return 'ai'
    if (id !== turn) return null
  }
  const mine = await localVoice(u.text, slow, id, u.v)
  if (id !== turn) return null
  if (mine) { await playUrl(mine, 1, id); return 'ai' }
  if (await deviceVoice(u.text, slow, id)) return 'may'
  if (id !== turn) return null
  const syl = parsePinyin(u.pinyin ?? '')
  // Chỉ ghép cho từ ngắn: ghép cả câu nghe rời rạc, sai ngữ điệu, học theo sẽ hỏng tai.
  if (!syl.length || syl.length > 4) throw new Error('Chưa có giọng đọc tự nhiên cho câu này. Hãy tải bộ giọng nói ở Tôi → AI của bạn.')
  for (const s of syl) {
    if (id !== turn) return null
    await playUrl(syllableUrl(s.base, s.tone), slow ? 0.8 : 1.15, id).catch(() => {})
  }
  return 'ghep'
}
/** Đọc lời thoại theo từng câu, tải sẵn câu sau trong lúc đọc câu trước để bắt đầu nói sớm nhất. Trả về false nếu bị ngắt. */
export async function playSpeech(text: string, voice: Voice): Promise<boolean> {
  stopAudio()
  const id = turn
  const parts = text.match(/[^。！？!?…]+[。！？!?…]*/g)?.filter((x) => /[\p{L}\p{N}]/u.test(x)) ?? []
  const urls = parts.map(async (p) => (await serverVoice(p, false, voice)) ?? localVoice(p, false, id, voice))
  for (let i = 0; i < parts.length; i++) {
    const url = await urls[i]!
    if (id !== turn) return false
    if (url) await playUrl(url, 1, id)
    else if (!(await deviceVoice(parts[i]!, false, id)) && id === turn) throw new Error('Chưa có giọng đọc trên máy. Hãy tải bộ giọng nói ở Tôi → AI của bạn để nghe câu trả lời.')
    if (id !== turn) return false
  }
  return true
}
/** Gọi trong lúc người dùng chạm nút: iOS chỉ cho tự phát tiếng ở thẻ âm thanh từng được phát khi chạm. */
export function unlockAudio(): void {
  const b = new DataView(new ArrayBuffer(44 + 320))
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) b.setUint8(o + i, s.charCodeAt(i)) }
  str(0, 'RIFF'); b.setUint32(4, 356, true); str(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true)
  b.setUint32(24, 16000, true); b.setUint32(28, 32000, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); str(36, 'data'); b.setUint32(40, 320, true)
  stopAudio()
  void playUrl(URL.createObjectURL(new Blob([b.buffer as ArrayBuffer], { type: 'audio/wav' })), 1, turn).catch(() => {})
}
export const playSyllable = async (marked: string, slow = false): Promise<void> => {
  const s = parsePinyin(marked)[0]
  if (!s) return
  stopAudio()
  await playUrl(syllableUrl(s.base, s.tone), slow ? 0.7 : 1, turn)
}
