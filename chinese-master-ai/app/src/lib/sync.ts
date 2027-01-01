import { useSyncExternalStore } from 'react'
import type { SyncRecord } from '@cma/core'
import { api, ApiError, getSession, signIn, signOut, type User } from './api.ts'
import { dirtyRecords, getMeta, hooks, markClean, mergeGuest, mergeRemote, setMeta, wipe } from './store.ts'

export interface SyncState { running: boolean; last: number | null; error: string | null }
let state: SyncState = { running: false, last: null, error: null }
const subs = new Set<() => void>()
const set = (p: Partial<SyncState>) => { state = { ...state, ...p }; subs.forEach((f) => f()) }
export const useSync = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => state)

let current: Promise<void> | null = null
let again = false
export function syncNow(): Promise<void> {
  if (!getSession().token) return Promise.resolve()
  if (current) { again = true; return current }
  current = run().finally(() => {
    current = null
    if (again) { again = false; void syncNow() }
  })
  return current
}

async function run(): Promise<void> {
  set({ running: true, error: null })
  try {
    for (;;) {
      const since = (await getMeta<number>('cursor')) ?? 0
      const out = dirtyRecords(400)
      const r = await api<{ records: SyncRecord[]; cursor: number; more: boolean }>('/api/sync', { json: { since, records: out } })
      await markClean(out)
      await mergeRemote(r.records)
      await setMeta('cursor', r.cursor)
      if (!r.more && dirtyRecords(1).length === 0) break
    }
    const last = Date.now()
    await setMeta('synced', last)
    set({ running: false, last })
  } catch (e) {
    set({ running: false, error: e instanceof ApiError ? e.message : 'Đồng bộ thất bại.' })
  }
}

let timer: ReturnType<typeof setTimeout> | undefined
export async function initSync(): Promise<void> {
  set({ last: (await getMeta<number>('synced')) ?? null })
  hooks.dirty = () => { clearTimeout(timer); timer = setTimeout(() => void syncNow(), 4000) }
  addEventListener('online', () => void syncNow())
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' || dirtyRecords(1).length) void syncNow() })
  void syncNow()
}

async function pullAll(): Promise<SyncRecord[]> {
  const out: SyncRecord[] = []
  for (let since = 0; ;) {
    const r = await api<{ records: SyncRecord[]; cursor: number; more: boolean }>('/api/sync', { json: { since, records: [] } })
    out.push(...r.records)
    if (!r.more) return out
    since = r.cursor
  }
}

/** Đăng nhập: dữ liệu học ở chế độ khách được gộp vào; dữ liệu của tài khoản khác bị xoá khỏi máy trước. */
export async function enter(r: { token: string; user: User }): Promise<void> {
  const owner = await getMeta<string>('owner')
  if (owner && owner !== r.user.id) await wipe()
  await signIn(r)
  if (!owner) {
    // Gộp chưa xong thì coi như chưa đăng nhập, tránh ghi đè tiến độ của tài khoản.
    try { await mergeGuest(await pullAll()) } catch (e) { await signOut(); throw e }
  }
  await setMeta('cursor', owner === r.user.id ? (await getMeta<number>('cursor')) ?? 0 : 0)
  await setMeta('owner', r.user.id)
  await syncNow()
}
/** Đăng xuất: gửi nốt dữ liệu rồi xoá khỏi máy. Trả về false nếu còn dữ liệu chưa gửi được và chưa được phép bỏ. */
export async function leave(force = false): Promise<boolean> {
  await syncNow()
  if (!force && dirtyRecords(1).length) return false
  await api('/api/auth/logout', { method: 'POST' }).catch(() => {})
  await signOut()
  await wipe()
  return true
}
