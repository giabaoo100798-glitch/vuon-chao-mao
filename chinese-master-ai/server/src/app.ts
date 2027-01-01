import cors from '@fastify/cors'
import helmet from '@fastify/helmet'
import rateLimit from '@fastify/rate-limit'
import fastifyStatic from '@fastify/static'
import Fastify, { type FastifyError } from 'fastify'
import { ZodError } from 'zod'
import { aiRoutes } from './ai/routes.ts'
import { makeTutor, type Tutor } from './ai/tutor.ts'
import { authRoutes } from './auth.ts'
import { hasWeb, type Config } from './config.ts'
import { loadWordIndex } from './content.ts'
import type { Db } from './db.ts'
import { makeMailer, type Mailer } from './mail.ts'
import { speechRoutes } from './speech/routes.ts'
import { makeSpeech, type Speech } from './speech/service.ts'
import { syncRoutes } from './sync.ts'

/** Nguồn của ứng dụng Capacitor trên Android và iOS. */
const APP_ORIGINS = ['https://localhost', 'capacitor://localhost']

export interface Deps { db: Db; config: Config; speech?: Speech; tutor?: Tutor; mailer?: Mailer; rateLimit?: boolean }

export async function buildApp({ db, config, speech = makeSpeech(config), tutor, mailer = makeMailer(config), rateLimit: limit = true }: Deps) {
  const app = Fastify({
    logger: config.logLevel === 'silent' ? false : { level: config.logLevel, redact: ['req.headers.authorization'] },
    trustProxy: config.trustProxy, bodyLimit: 64 * 1024,
  })
  tutor ??= makeTutor(db, config, loadWordIndex(config.contentDir))

  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"], scriptSrc: ["'self'", "'wasm-unsafe-eval'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:', 'blob:'],
        mediaSrc: ["'self'", 'blob:', 'data:'], connectSrc: ["'self'", 'https://api.anthropic.com', 'https://huggingface.co', 'https://*.hf.co'], workerSrc: ["'self'", 'blob:'], objectSrc: ["'none'"], baseUri: ["'self'"], frameAncestors: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
  await app.register(cors, { origin: [...APP_ORIGINS, ...config.origins], methods: ['GET', 'POST', 'PATCH', 'DELETE'], allowedHeaders: ['authorization', 'content-type'], maxAge: 86400 })
  if (limit) await app.register(rateLimit, { max: 300, timeWindow: '1 minute', errorResponseBuilder: () => Object.assign(new Error('Bạn thao tác quá nhanh. Vui lòng đợi một lát.'), { statusCode: 429 }) })

  app.setErrorHandler((err: FastifyError | ZodError, req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: err.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' })
    const code = err.statusCode ?? 500
    if (code >= 500 && err.constructor.name !== 'HttpError') {
      req.log.error(err)
      return reply.code(500).send({ error: 'Máy chủ gặp lỗi. Vui lòng thử lại.' })
    }
    return reply.code(code).send({ error: err.message })
  })

  const { requireUser } = authRoutes(app, db, mailer)
  syncRoutes(app, db, requireUser)
  speechRoutes(app, speech, requireUser)
  aiRoutes(app, tutor, requireUser)
  app.get('/api/health', async () => ({ ok: true, version: '1.0.3', features: { ai: tutor.enabled, asr: speech.asr, tts: speech.tts, mail: mailer.enabled } }))

  if (hasWeb()) {
    await app.register(fastifyStatic, {
      root: config.webDir,
      setHeaders: (res, path) => { res.header('cache-control', /[\\/]assets[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache') },
    })
    app.setNotFoundHandler((req, reply) => {
      if (req.method !== 'GET' || req.url.startsWith('/api/') || /\.\w+(\?|$)/.test(req.url)) return reply.code(404).send({ error: 'Không tìm thấy.' })
      return reply.sendFile('index.html')
    })
  }
  app.addHook('onClose', async () => { await speech.stop() })
  return app
}
