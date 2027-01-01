import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import Anthropic from '@anthropic-ai/sdk'
import { makeTutor } from '../server/src/ai/tutor.ts'
import { buildApp } from '../server/src/app.ts'
import { config, type Config } from '../server/src/config.ts'
import { loadWordIndex } from '../server/src/content.ts'
import { Db } from '../server/src/db.ts'
import type { Mailer } from '../server/src/mail.ts'

export const ROOT = resolve(import.meta.dirname, '..')
export const hasModels = existsSync(join(ROOT, 'models/asr/model.int8.onnx')) && existsSync(join(ROOT, 'models/tts/model.onnx'))

export async function testServer(o: { claude?: string; limit?: number; rateLimit?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'cma-test-'))
  const c: Config = { ...config, dataDir: dir, logLevel: 'silent', aiDailyLimit: o.limit ?? 150, origins: [] }
  const db = new Db(join(dir, 't.sqlite'))
  const mails: string[] = []
  const mailer: Mailer = { enabled: true, send: async (_to, _s, t) => { mails.push(t) } }
  const client = o.claude ? new Anthropic({ apiKey: 'test', baseURL: o.claude, maxRetries: 0 }) : null
  const app = await buildApp({ db, config: c, mailer, rateLimit: o.rateLimit ?? false, tutor: makeTutor(db, c, loadWordIndex(c.contentDir), client) })
  const call = async (method: string, url: string, payload?: unknown, token?: string) => {
    const r = await app.inject({ method: method as 'GET', url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload === undefined ? {} : { payload: payload as object }) })
    return { status: r.statusCode, body: (r.headers['content-type'] ?? '').toString().includes('json') ? r.json() : r.payload, raw: r }
  }
  const user = async (email = 'a@example.com') => (await call('POST', '/api/auth/register', { email, password: 'matkhau-123', name: 'An' })).body.token as string
  return { app, db, dir, mails, call, user, close: async () => { await app.close(); db.close(); rmSync(dir, { recursive: true, force: true }) } }
}
