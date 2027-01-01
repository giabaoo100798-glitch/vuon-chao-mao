import { createHash, randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Db } from './db.ts'
import { HttpError } from './errors.ts'
import type { Mailer } from './mail.ts'

const kdf = promisify(scrypt) as (p: string, s: Buffer, n: number, o: object) => Promise<Buffer>
const N = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
const SESSION_MS = 180 * 86400_000

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16)
  return `scrypt$${salt.toString('base64')}$${(await kdf(pw.normalize('NFKC'), salt, 32, N)).toString('base64')}`
}
export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [, salt, hash] = stored.split('$')
  const want = Buffer.from(hash!, 'base64')
  return timingSafeEqual(await kdf(pw.normalize('NFKC'), Buffer.from(salt!, 'base64'), 32, N), want)
}
const sha = (s: string) => createHash('sha256').update(s).digest('hex')

export interface User { id: string; email: string; name: string; created: number }
declare module 'fastify' { interface FastifyRequest { user: User; token: string } }

const Email = z.string().trim().toLowerCase().max(200).pipe(z.email('Email không hợp lệ'))
const Password = z.string().min(8, 'Mật khẩu cần ít nhất 8 ký tự').max(200)
const Name = z.string().trim().min(1, 'Hãy nhập tên').max(60)
const Device = z.string().max(80).default('')

/** Giới hạn đăng nhập sai theo email, bổ sung cho giới hạn theo IP. */
class Throttle {
  private m = new Map<string, { n: number; until: number }>()
  check(k: string) {
    const e = this.m.get(k)
    if (e && e.n >= 8 && e.until > Date.now()) throw new HttpError(429, 'Thử sai quá nhiều lần. Vui lòng đợi 15 phút.')
    if (e && e.until <= Date.now()) this.m.delete(k)
  }
  fail(k: string) {
    if (this.m.size > 10000) this.m.clear()
    const e = this.m.get(k) ?? { n: 0, until: 0 }
    this.m.set(k, { n: e.n + 1, until: Date.now() + 15 * 60_000 })
  }
  ok(k: string) { this.m.delete(k) }
}

export function authRoutes(app: FastifyInstance, db: Db, mail: Mailer) {
  const throttle = new Throttle()
  const strict = { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }
  let dummy: Promise<string> | null = null

  const open = (user: User, device: string) => {
    const token = randomBytes(32).toString('base64url')
    const now = Date.now()
    db.run('INSERT INTO sessions VALUES (?,?,?,?,?)', sha(token), user.id, now, now, device)
    return { token, user: pub(user) }
  }
  const pub = (u: User) => ({ id: u.id, email: u.email, name: u.name, created: u.created })
  const row = (email: string) => db.get<User & { pass: string }>('SELECT * FROM users WHERE email = ?', email)

  app.decorateRequest('user', null as unknown as User)
  app.decorateRequest('token', '')
  const requireUser = async (req: FastifyRequest) => {
    const t = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1]
    if (!t) throw new HttpError(401, 'Cần đăng nhập.')
    const h = sha(t)
    const s = db.get<User & { seen: number }>('SELECT u.id, u.email, u.name, u.created, s.seen FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?', h)
    if (!s || s.seen < Date.now() - SESSION_MS) throw new HttpError(401, 'Phiên đăng nhập đã hết hạn.')
    if (s.seen < Date.now() - 3600_000) db.run('UPDATE sessions SET seen = ? WHERE token_hash = ?', Date.now(), h)
    req.user = s
    req.token = h
  }

  app.post('/api/auth/register', strict, async (req) => {
    const b = z.object({ email: Email, password: Password, name: Name, device: Device }).parse(req.body)
    const pass = await hashPassword(b.password)
    if (row(b.email)) throw new HttpError(409, 'Email này đã được đăng ký.')
    const u: User = { id: randomUUID(), email: b.email, name: b.name, created: Date.now() }
    db.run('INSERT INTO users VALUES (?,?,?,?,?)', u.id, u.email, u.name, pass, u.created)
    return open(u, b.device)
  })

  app.post('/api/auth/login', strict, async (req) => {
    const b = z.object({ email: Email, password: z.string().max(200), device: Device }).parse(req.body)
    throttle.check(b.email)
    const u = row(b.email)
    // Luôn tính băm để thời gian phản hồi không lộ email có tồn tại hay không.
    const ok = await verifyPassword(b.password, u?.pass ?? (await (dummy ??= hashPassword(randomUUID()))))
    if (!u || !ok) {
      throttle.fail(b.email)
      throw new HttpError(401, 'Email hoặc mật khẩu không đúng.')
    }
    throttle.ok(b.email)
    return open(u, b.device)
  })

  app.post('/api/auth/forgot', strict, async (req) => {
    const { email } = z.object({ email: Email }).parse(req.body)
    if (!mail.enabled) throw new HttpError(503, 'Máy chủ chưa cấu hình gửi email nên chưa thể đặt lại mật khẩu tự động. Hãy liên hệ người quản trị.')
    const u = row(email)
    if (u) {
      const code = String(randomInt(0, 1e8)).padStart(8, '0')
      db.run('INSERT INTO resets VALUES (?,?,?,0) ON CONFLICT(user_id) DO UPDATE SET code_hash = excluded.code_hash, expires = excluded.expires, tries = 0', u.id, sha(u.id + code), Date.now() + 20 * 60_000)
      mail.send(u.email, 'Mã đặt lại mật khẩu – Chinese Master AI', `Chào ${u.name},\n\nMã đặt lại mật khẩu của bạn là: ${code}\nMã có hiệu lực trong 20 phút. Nếu bạn không yêu cầu, hãy bỏ qua email này.`)
        .catch((e) => req.log.error(e, 'gửi email thất bại'))
    }
    return { ok: true }
  })

  app.post('/api/auth/reset', strict, async (req) => {
    const b = z.object({ email: Email, code: z.string().trim().max(20), password: Password }).parse(req.body)
    const bad = new HttpError(400, 'Mã không đúng hoặc đã hết hạn.')
    const u = row(b.email)
    const r = u && db.get<{ code_hash: string; expires: number; tries: number }>('SELECT * FROM resets WHERE user_id = ?', u.id)
    if (!u || !r || r.expires < Date.now() || r.tries >= 5) throw bad
    if (r.code_hash !== sha(u.id + b.code)) {
      db.run('UPDATE resets SET tries = tries + 1 WHERE user_id = ?', u.id)
      throw bad
    }
    const pass = await hashPassword(b.password)
    db.tx(() => {
      db.run('UPDATE users SET pass = ? WHERE id = ?', pass, u.id)
      db.run('DELETE FROM resets WHERE user_id = ?', u.id)
      db.run('DELETE FROM sessions WHERE user_id = ?', u.id)
    })
    return open(u, '')
  })

  const authed = { preHandler: requireUser }
  const authedStrict = { preHandler: requireUser, ...strict }
  app.get('/api/me', authed, async (req) => ({ user: pub(req.user) }))
  app.patch('/api/me', authed, async (req) => {
    const { name } = z.object({ name: Name }).parse(req.body)
    db.run('UPDATE users SET name = ? WHERE id = ?', name, req.user.id)
    return { user: pub({ ...req.user, name }) }
  })
  app.post('/api/auth/logout', authed, async (req) => {
    db.run('DELETE FROM sessions WHERE token_hash = ?', req.token)
    return { ok: true }
  })
  app.post('/api/auth/password', authedStrict, async (req) => {
    const b = z.object({ current: z.string().max(200), password: Password }).parse(req.body)
    throttle.check(req.user.email)
    if (!(await verifyPassword(b.current, row(req.user.email)!.pass))) {
      throttle.fail(req.user.email)
      throw new HttpError(403, 'Mật khẩu hiện tại không đúng.')
    }
    const pass = await hashPassword(b.password)
    db.tx(() => {
      db.run('UPDATE users SET pass = ? WHERE id = ?', pass, req.user.id)
      db.run('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', req.user.id, req.token)
    })
    return { ok: true }
  })
  /** Tải toàn bộ dữ liệu cá nhân. */
  app.get('/api/me/export', authedStrict, async (req) => ({
    user: pub(req.user),
    records: db.all<{ kind: string; id: string; updated: number; data: string }>('SELECT kind, id, updated, data FROM records WHERE user_id = ? AND deleted = 0', req.user.id).map((r) => ({ ...r, data: JSON.parse(r.data) as unknown })),
    chats: db.all<{ id: string; title: string; mode: string; messages: string }>('SELECT id, title, mode, messages FROM chats WHERE user_id = ?', req.user.id).map((c) => ({ ...c, messages: JSON.parse(c.messages) as unknown })),
  }))
  app.post('/api/me/delete', authedStrict, async (req) => {
    const { password } = z.object({ password: z.string().max(200) }).parse(req.body)
    throttle.check(req.user.email)
    if (!(await verifyPassword(password, row(req.user.email)!.pass))) {
      throttle.fail(req.user.email)
      throw new HttpError(403, 'Mật khẩu không đúng.')
    }
    db.run('DELETE FROM users WHERE id = ?', req.user.id)
    return { ok: true }
  })
  return { requireUser }
}
