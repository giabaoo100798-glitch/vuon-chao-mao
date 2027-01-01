import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify'
import { pinyin } from 'pinyin-pro'
import { z } from 'zod'
import { assess, parsePinyin, trackPitch, type Voice } from '@cma/core'
import { HttpError } from '../errors.ts'
import type { Speech, Transcript } from './service.ts'
import { decodeWav } from './wav.ts'

/** Giọng đọc: chỉ số người nói trong mô hình Kokoro v1.1-zh. */
export const VOICES: Record<Voice, number> = { nu: 3, nam: 58, nu2: 48, nam2: 68 }

const MAX_SECONDS = 30
const isHan = (c: string) => /\p{Script=Han}/u.test(c)

/**
 * Pinyin của lời nhận dạng. Chữ trùng với văn bản mẫu dùng luôn âm của mẫu để
 * tránh chấm sai chữ đa âm (vd 行 xíng/háng).
 */
export function heardPinyin(t: Transcript, text: string, target: string): { text: string; pinyin: string; times: number[] } {
  const chars = [...text].filter(isHan)
  const syl = target.trim().split(/\s+/)
  const known = new Map<string, string>()
  if (chars.length === syl.length) chars.forEach((c, i) => known.set(c, syl[i]!))
  const erhua = chars.some((c, i) => c === '儿' && i > 0 && parsePinyin(known.get('儿') ?? 'er')[0]?.base !== 'er')
  const list = t.chars.map((c, i) => ({ c, t: t.times[i]! })).filter((x) => isHan(x.c) && !(erhua && x.c === '儿'))
  const auto = pinyin(list.map((x) => x.c).join(''), { type: 'array' })
  return { text: t.chars.join(''), pinyin: list.map((x, i) => known.get(x.c) ?? auto[i]!).join(' '), times: list.map((x) => x.t) }
}

export function speechRoutes(app: FastifyInstance, speech: Speech, requireUser: preHandlerAsyncHookHandler) {
  app.addContentTypeParser(['audio/wav', 'audio/x-wav'], { parseAs: 'buffer', bodyLimit: 6 * 1024 * 1024 }, (_req, body, done) => done(null, body))
  const opts = { preHandler: requireUser, config: { rateLimit: { max: 90, timeWindow: '1 minute' } } }
  const audio = (body: unknown) => {
    if (!Buffer.isBuffer(body)) throw new HttpError(415, 'Cần gửi âm thanh dạng audio/wav.')
    const w = decodeWav(body)
    if (w.samples.length > w.rate * MAX_SECONDS) throw new HttpError(413, `Bản ghi quá dài (tối đa ${MAX_SECONDS} giây).`)
    if (w.samples.length < w.rate * 0.15) throw new HttpError(422, 'Bản ghi quá ngắn. Hãy giữ nút và đọc rõ.')
    return w
  }

  app.post('/api/speech/transcribe', opts, async (req) => {
    const w = audio(req.body)
    const t = await speech.transcribe(w.samples, w.rate)
    return { text: t.chars.join('') }
  })

  /** Chữ hiện dần trong lúc nói: mỗi lần gửi đoạn âm thanh mới, nhận về toàn bộ chữ nghe được tới lúc đó. */
  app.post('/api/speech/live/:id', { preHandler: requireUser, config: { rateLimit: { max: 400, timeWindow: '1 minute' } } }, async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params)
    if (!Buffer.isBuffer(req.body)) throw new HttpError(415, 'Cần gửi âm thanh dạng audio/wav.')
    const w = decodeWav(req.body)
    if (w.samples.length > w.rate * 5) throw new HttpError(413, 'Đoạn âm thanh quá dài.')
    const t = await speech.live(`${req.user.id}:${id}`, w.samples, w.rate)
    return { text: t.chars.join('') }
  })

  app.post('/api/speech/assess', opts, async (req) => {
    const q = z.object({ text: z.string().min(1).max(80), pinyin: z.string().min(1).max(600), register: z.coerce.number().min(-24).max(48).optional() }).parse(req.query)
    const w = audio(req.body)
    const t = await speech.transcribe(w.samples, w.rate)
    const r = assess({ text: q.text, pinyin: q.pinyin, track: trackPitch(w.samples, w.rate), heard: heardPinyin(t, q.text, q.pinyin), register: q.register ?? null })
    if (!r) throw new HttpError(422, 'Không nghe rõ giọng bạn. Hãy đến chỗ yên tĩnh hơn, để điện thoại gần miệng và đọc lại.')
    return r
  })

  app.get('/api/speech/tts', opts, async (req, reply) => {
    const q = z.object({ text: z.string().trim().min(1).max(300), voice: z.enum(['nu', 'nam', 'nu2', 'nam2']).default('nu'), slow: z.enum(['0', '1']).default('0') }).parse(req.query)
    const { data, mime } = await speech.speak(q.text, VOICES[q.voice], q.slow === '1' ? 0.72 : 0.95)
    return reply.type(mime).header('cache-control', 'private, max-age=31536000, immutable').send(data)
  })
}
