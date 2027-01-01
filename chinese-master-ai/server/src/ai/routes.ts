import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify'
import { z } from 'zod'
import { explainAiError, MODES, type ChatEvent, type Mode } from '@cma/ai'
import { PERSONAS, type Persona } from '@cma/core'
import type { Tutor } from './tutor.ts'

const Level = z.enum(['goc', 'hsk1', 'hsk2', 'hsk3', 'hsk4', 'hsk5', 'hsk6', 'xuong'])

const CHAT_MODES = [...(Object.keys(MODES) as Mode[]), ...(Object.keys(PERSONAS) as Persona[]).map((p) => `phong:${p}` as const)] as const

export function aiRoutes(app: FastifyInstance, tutor: Tutor, requireUser: preHandlerAsyncHookHandler) {
  const opts = { preHandler: requireUser, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }

  app.post('/api/ai/chat', opts, async (req, reply) => {
    const b = z.object({
      chatId: z.uuid().optional(), mode: z.enum(CHAT_MODES), level: Level,
      scenario: z.string().trim().max(300).default(''), text: z.string().trim().max(2000),
    }).parse(req.body)
    const ac = new AbortController()
    let open = false
    const send = (e: ChatEvent) => {
      if (!open) {
        open = true
        reply.hijack()
        // Giữ các header (CORS, bảo mật) mà Fastify đã chuẩn bị.
        for (const [k, v] of Object.entries(reply.getHeaders())) if (v !== undefined) reply.raw.setHeader(k, v)
        reply.raw.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' })
      }
      reply.raw.write(`data: ${JSON.stringify(e)}\n\n`)
    }
    reply.raw.on('close', () => ac.abort())
    try {
      await tutor.chat(req.user.id, b, send, ac.signal)
    } catch (e) {
      if (ac.signal.aborted) return
      const err = explainAiError(e)
      if (err !== e) req.log.error(e, 'lỗi gia sư AI')
      if (!open) throw err
      send({ type: 'error', message: err.message })
    }
    reply.raw.end()
  })

  app.get('/api/ai/chats', { preHandler: requireUser }, async (req) => ({ chats: tutor.list(req.user.id) }))
  app.get('/api/ai/chats/:id', { preHandler: requireUser }, async (req) => tutor.read(req.user.id, z.object({ id: z.uuid() }).parse(req.params).id))
  app.delete('/api/ai/chats/:id', { preHandler: requireUser }, async (req) => {
    tutor.remove(req.user.id, z.object({ id: z.uuid() }).parse(req.params).id)
    return { ok: true }
  })

  const call = async <T>(req: { log: { error(e: unknown, m: string): void } }, fn: () => Promise<T>) => {
    try {
      return await fn()
    } catch (e) {
      const err = explainAiError(e)
      if (err !== e) req.log.error(e, 'lỗi AI')
      throw err
    }
  }

  app.post('/api/ai/translate', opts, async (req) => {
    const b = z.object({ text: z.string().trim().min(1).max(1000), to: z.enum(['zh', 'vi']) }).parse(req.body)
    return call(req, () => tutor.translate(req.user.id, b))
  })

  app.post('/api/ai/grade', opts, async (req) => {
    const b = z.object({ source: z.string().min(1).max(400), dir: z.enum(['vi-zh', 'zh-vi']), reference: z.string().min(1).max(400), answer: z.string().trim().min(1).max(400), level: Level }).parse(req.body)
    return call(req, () => tutor.grade(req.user.id, b))
  })

  app.post('/api/ai/dialogue', opts, async (req) => {
    const b = z.object({ topic: z.string().trim().min(1).max(200), level: Level }).parse(req.body)
    return call(req, () => tutor.dialogue(req.user.id, b))
  })
}
