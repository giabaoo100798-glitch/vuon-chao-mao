import { useSyncExternalStore } from 'react'
import { loadSecret, native, saveSecret } from './native.ts'

/** Lỗi có thông điệp tiếng Việt để hiển thị thẳng cho người dùng. */
export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}
export interface User { id: string; email: string; name: string; created: number }
export interface Features { ai: boolean; asr: boolean; tts: boolean; mail: boolean }
export interface Session {
  user: User | null
  token: string | null
  /** Địa chỉ máy chủ; '' = cùng nguồn với trang web. null = chưa cấu hình. */
  base: string | null
  features: Features | null
  /** Người học đã nhập khoá Claude API của mình: AI chạy thẳng từ máy, không qua máy chủ. */
  own: boolean
}

const BUILD_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, '') || null
let session: Session = { user: null, token: null, base: null, features: null, own: false }
const subs = new Set<() => void>()
function set(p: Partial<Session>) { session = { ...session, ...p }; subs.forEach((f) => f()) }
export const getSession = () => session
export const useSession = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => session)

export function normaliseBase(url: string): string {
  const u = new URL(/^https?:\/\//.test(url.trim()) ? url.trim() : `https://${url.trim()}`)
  if (u.protocol !== 'https:' && !['localhost', '127.0.0.1', '10.0.2.2'].includes(u.hostname)) throw new Error('Máy chủ phải dùng https:// để bảo vệ mật khẩu và giọng nói của bạn.')
  return u.origin
}

export async function initSession(): Promise<void> {
  const saved = localStorage.getItem('cma.base')
  const base = saved ?? BUILD_URL ?? (native ? null : '')
  let user: User | null = null
  let token: string | null = null
  try {
    token = await loadSecret('token')
    user = JSON.parse(localStorage.getItem('cma.user') ?? 'null') as User | null
  } catch { /* kho khoá không mở được: coi như chưa đăng nhập */ }
  const own = !!(await loadSecret('claude').catch(() => null))
  set({ base, own, token: user ? token : null, user: token ? user : null })
  void refreshFeatures()
}

export async function refreshFeatures(): Promise<Features | null> {
  if (session.base === null) return null
  try {
    const r = await fetch(`${session.base}/api/health`, { signal: AbortSignal.timeout(6000) })
    const j = (await r.json()) as { ok?: boolean; features?: Features }
    if (!j.features) throw new Error()
    set({ features: j.features })
    return j.features
  } catch {
    set({ features: null })
    return null
  }
}
export async function setBase(url: string): Promise<boolean> {
  const base = url.trim() ? normaliseBase(url) : BUILD_URL ?? (native ? null : '')
  if (base !== session.base) await signOut()
  if (url.trim()) localStorage.setItem('cma.base', base!)
  else localStorage.removeItem('cma.base')
  set({ base, features: null })
  return !!(await refreshFeatures())
}
export async function signIn(r: { token: string; user: User }): Promise<void> {
  await saveSecret('token', r.token)
  localStorage.setItem('cma.user', JSON.stringify(r.user))
  set(r)
}
export function setUser(user: User) { localStorage.setItem('cma.user', JSON.stringify(user)); set({ user }) }
export async function signOut(): Promise<void> {
  await saveSecret('token', null)
  localStorage.removeItem('cma.user')
  set({ token: null, user: null })
}

/** Lưu (hoặc xoá) khoá Claude API trong kho khoá của máy. Khoá không bao giờ được gửi đi đâu ngoài Claude. */
export async function setOwnKey(key: string | null): Promise<void> {
  await saveSecret('claude', key)
  set({ own: !!key })
}
const isOwn = (path: string) => session.own && path.startsWith('/api/ai/')
const ownAi = () => import('./own-ai.ts')

interface Opts { method?: string; json?: unknown; body?: BodyInit; type?: string; signal?: AbortSignal; timeout?: number }
export async function request(path: string, o: Opts = {}): Promise<Response> {
  if (session.base === null) throw new ApiError(0, 'Chưa cấu hình địa chỉ máy chủ. Vào Tôi → Máy chủ để nhập.')
  const headers: Record<string, string> = {}
  if (session.token) headers.authorization = `Bearer ${session.token}`
  if (o.json !== undefined) headers['content-type'] = 'application/json'
  if (o.type) headers['content-type'] = o.type
  const timeout = AbortSignal.timeout(o.timeout ?? 30_000)
  let r: Response
  try {
    r = await fetch(session.base + path, {
      method: o.method ?? (o.json !== undefined || o.body ? 'POST' : 'GET'), headers,
      body: o.json !== undefined ? JSON.stringify(o.json) : o.body ?? null,
      signal: o.signal ? AbortSignal.any([o.signal, timeout]) : timeout,
    })
  } catch (e) {
    if (o.signal?.aborted) throw e
    throw new ApiError(0, navigator.onLine ? 'Không kết nối được máy chủ. Vui lòng thử lại.' : 'Bạn đang ngoại tuyến. Chức năng này cần mạng.')
  }
  if (!r.ok) {
    const msg = await r.json().then((j: { error?: string }) => j.error, () => undefined)
    if (r.status === 401 && session.token && !path.startsWith('/api/auth/login')) await signOut()
    throw new ApiError(r.status, msg ?? `Máy chủ báo lỗi ${r.status}.`)
  }
  return r
}
export const api = async <T>(path: string, o: Opts = {}): Promise<T> => (isOwn(path) ? (await ownAi()).ownCall(path, o.method ?? (o.json ? 'POST' : 'GET'), o.json) : (await request(path, o)).json()) as Promise<T>

/** Đọc luồng sự kiện SSE từ phản hồi của gia sư AI. */
export async function stream<T>(path: string, json: unknown, on: (e: T) => void, signal: AbortSignal): Promise<void> {
  if (isOwn(path)) return (await ownAi()).ownChat(json, on as (e: unknown) => void, signal)
  const r = await request(path, { json, signal, timeout: 300_000 })
  const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader()
  let buf = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buf += value
    let k: number
    while ((k = buf.indexOf('\n\n')) >= 0) {
      const line = buf.slice(0, k)
      buf = buf.slice(k + 2)
      if (line.startsWith('data: ')) on(JSON.parse(line.slice(6)) as T)
    }
  }
}
export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Có lỗi xảy ra. Vui lòng thử lại.')
