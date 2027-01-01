import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const env = process.env
const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d)

export const config = {
  port: num(env.PORT, 8787),
  host: env.HOST ?? '0.0.0.0',
  dataDir: resolve(env.DATA_DIR ?? resolve(root, 'data')),
  modelDir: resolve(env.MODEL_DIR ?? resolve(root, 'models')),
  contentDir: resolve(root, 'app/public/content'),
  webDir: resolve(root, 'app/dist'),
  /** Các nguồn web được phép gọi API (ngoài ứng dụng di động và chính máy chủ). */
  origins: (env.ALLOWED_ORIGINS ?? 'http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean),
  trustProxy: env.TRUST_PROXY === '1',
  anthropicKey: env.ANTHROPIC_API_KEY || null,
  aiModel: env.AI_MODEL || 'claude-opus-5-6',
  aiDailyLimit: num(env.AI_DAILY_LIMIT, 150),
  smtpUrl: env.SMTP_URL || null,
  mailFrom: env.MAIL_FROM || 'Chinese Master AI <no-reply@localhost>',
  speechThreads: num(env.SPEECH_THREADS, 2),
  logLevel: env.LOG_LEVEL ?? 'info',
}
export type Config = typeof config
export const hasWeb = () => existsSync(resolve(config.webDir, 'index.html'))
