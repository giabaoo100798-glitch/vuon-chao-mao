import { type IDBPDatabase, openDB } from 'idb'
import { useSyncExternalStore } from 'react'
import { newCard, review, type LessonProgress, type LevelId, type Mistake, type QuizResult, type RecordKind, type ReviewGrade, type SrsCard, type StudyEvent, type SyncRecord } from '@cma/core'

/**
 * Kho dữ liệu học trên thiết bị. Mọi thứ ghi vào IndexedDB trước, đồng bộ sau,
 * nên ứng dụng dùng được khi không có mạng.
 */
export interface Settings {
  level: LevelId
  /** Mục tiêu: số lượt học (từ, câu, bài) mỗi ngày. */
  goal: number
  voice: 'nu' | 'nam'
  pinyin: boolean
  theme: 'auto' | 'light' | 'dark'
  reminder: string | null
  /** Âm vực đo được của người học, giúp chấm thanh điệu chính xác hơn. */
  register: number | null
  onboarded: boolean
}
export const DEFAULTS: Settings = { level: 'goc', goal: 30, voice: 'nu', pinyin: true, theme: 'auto', reminder: null, register: null, onboarded: false }

interface Local extends SyncRecord { dirty: 0 | 1 }
interface Schema { records: { key: [string, string]; value: Local; indexes: { dirty: number } }; meta: { key: string; value: unknown } }

let db: IDBPDatabase<Schema>
const mem = new Map<RecordKind, Map<string, Local>>()
const of = (k: RecordKind) => mem.get(k) ?? mem.set(k, new Map()).get(k)!
const listeners = new Set<() => void>()
let version = 0
let scheduled = false
function changed() {
  version++
  if (scheduled) return
  scheduled = true
  queueMicrotask(() => { scheduled = false; listeners.forEach((l) => l()) })
}
/** Gọi lại khi có dữ liệu mới cần đồng bộ. */
export const hooks: { dirty?: () => void; settings?: (s: Settings) => void } = {}

export async function openStore(): Promise<void> {
  db = await openDB<Schema>('chinese-master', 1, {
    upgrade(d) {
      d.createObjectStore('records', { keyPath: ['kind', 'id'] }).createIndex('dirty', 'dirty')
      d.createObjectStore('meta')
    },
    // Tab khác đang giữ phiên bản cũ: đóng để không treo ứng dụng.
    blocking(_c, _b, e) { (e.target as IDBDatabase).close() },
  })
  for (const r of await db.getAll('records')) of(r.kind).set(r.id, r)
  void navigator.storage?.persist?.()
}

export const getMeta = <T>(k: string) => db.get('meta', k) as Promise<T | undefined>
export const setMeta = (k: string, v: unknown) => db.put('meta', v, k)
export const delMeta = (k: string) => db.delete('meta', k)
export const allMeta = <T>(prefix: string) => db.getAll('meta', IDBKeyRange.bound(prefix, `${prefix}\uffff`)) as Promise<T[]>

function write(list: Local[]): Promise<void> {
  for (const r of list) of(r.kind).set(r.id, r)
  changed()
  return (async () => {
    const tx = db.transaction('records', 'readwrite')
    for (const r of list) void tx.store.put(r)
    // Chốt ngay để dữ liệu không mất nếu ứng dụng bị đóng liền sau đó.
    tx.commit()
    await tx.done
  })()
}

export function put(kind: RecordKind, id: string, data: unknown): void {
  // Luôn mới hơn bản cũ, kể cả khi đồng hồ vừa bị chỉnh lùi.
  const updated = Math.max(Date.now(), (of(kind).get(id)?.updated ?? 0) + 1)
  void write([{ kind, id, data, updated, dirty: 1 }])
  hooks.dirty?.()
}
export function remove(kind: RecordKind, id: string): void {
  const old = of(kind).get(id)
  if (!old) return
  void write([{ ...old, data: null, deleted: true, updated: Math.max(Date.now(), old.updated + 1), dirty: 1 }])
  hooks.dirty?.()
}

export function read<T>(kind: RecordKind, id: string): T | undefined {
  const r = of(kind).get(id)
  return r && !r.deleted ? (r.data as T) : undefined
}
export const list = <T>(kind: RecordKind): T[] => [...of(kind).values()].filter((r) => !r.deleted).map((r) => r.data as T)

// ───── Đồng bộ ─────
export const dirtyRecords = (max: number): SyncRecord[] => [...mem.values()].flatMap((m) => [...m.values()]).filter((r) => r.dirty).slice(0, max).map(({ dirty: _, ...r }) => r)
export async function markClean(sent: SyncRecord[]): Promise<void> {
  const same = sent.map((s) => of(s.kind).get(s.id)).filter((r, i): r is Local => !!r && r.updated === sent[i]!.updated)
  await write(same.map((r) => ({ ...r, dirty: 0 as const })))
}
export async function mergeRemote(records: SyncRecord[]): Promise<void> {
  const take = records.filter((r) => { const cur = of(r.kind).get(r.id); return !cur || cur.updated <= r.updated || !cur.dirty })
  await write(take.map((r) => ({ ...r, dirty: 0 as const })))
  if (take.some((r) => r.kind === 'settings')) hooks.settings?.(settings())
}
export async function wipe(): Promise<void> {
  mem.clear()
  await db.clear('records')
  await db.clear('meta')
  changed()
}
/** Gộp dữ liệu học lúc là khách vào tài khoản mà không làm mất tiến độ đã có của tài khoản. */
export async function mergeGuest(remote: SyncRecord[]): Promise<void> {
  const theirs = new Map(remote.filter((r) => !r.deleted).map((r) => [`${r.kind} ${r.id}`, r]))
  const now = Date.now()
  const out: Local[] = []
  for (const r of [...mem.values()].flatMap((m) => [...m.values()])) {
    const t = theirs.get(`${r.kind} ${r.id}`)
    if (!t) { out.push({ ...r, dirty: 1 }); continue }
    const data = mergeData(r.kind, r.deleted ? null : r.data, t.data)
    out.push({ kind: r.kind, id: r.id, data, updated: Math.max(now, t.updated + 1), dirty: 1 })
  }
  await write(out)
}
function mergeData(kind: RecordKind, mine: unknown, theirs: unknown): unknown {
  if (!mine || kind === 'settings') return theirs
  if (kind === 'card') return (mine as SrsCard).reps > (theirs as SrsCard).reps ? mine : theirs
  if (kind === 'lesson') {
    const a = mine as LessonProgress
    const b = theirs as LessonProgress
    return { id: a.id, best: Math.max(a.best, b.best), done: a.done || b.done, steps: [...new Set([...b.steps, ...a.steps])], last: Math.max(a.last, b.last) }
  }
  if (kind === 'mistake') {
    const a = mine as Mistake
    const b = theirs as Mistake
    return { ...b, ...a, count: a.count + b.count, last: Math.max(a.last, b.last) }
  }
  return mine
}

// ───── React ─────
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export function useStore<T>(select: () => T): T {
  useSyncExternalStore(subscribe, () => version)
  return select()
}
export const settings = (): Settings => ({ ...DEFAULTS, ...read<Partial<Settings>>('settings', 'main') })
export const useSettings = () => useStore(settings)
export function setSettings(patch: Partial<Settings>): void {
  const next = { ...settings(), ...patch }
  put('settings', 'main', next)
  hooks.settings?.(next)
}

// ───── Nghiệp vụ học ─────
export function logEvent(e: Omit<StudyEvent, 'at'>): void {
  const at = Date.now()
  put('event', `${at}-${Math.random().toString(36).slice(2, 8)}`, { at, ...e })
}
export const cards = () => list<SrsCard>('card')
export const cardOf = (h: string) => read<SrsCard>('card', h)
export function addWord(h: string): void { if (!cardOf(h)) put('card', h, newCard(h)) }
export function gradeWord(h: string, g: ReviewGrade): SrsCard {
  const old = cardOf(h)
  const c = review(old ?? newCard(h), g)
  put('card', h, c)
  logEvent({ type: old && old.reps > 0 ? 'on-tap' : 'hoc-tu', ref: h, score: g === 1 ? 0 : 100 })
  return c
}
export function noteMistake(code: string, note?: string): void {
  const old = read<Mistake>('mistake', code)
  put('mistake', code, { code, count: (old?.count ?? 0) + 1, last: Date.now(), ...(note ?? old?.note ? { note: note ?? old?.note } : {}) })
}
export const lessonOf = (id: string) => read<LessonProgress>('lesson', id)
export function touchLesson(id: string, step: string): void {
  const old = lessonOf(id) ?? { id, best: 0, done: false, steps: [], last: 0 }
  if (old.steps.includes(step) && Date.now() - old.last < 60_000) return
  put('lesson', id, { ...old, steps: [...new Set([...old.steps, step])], last: Date.now() })
}
export const PASS = 70
export function saveQuiz(r: Omit<QuizResult, 'at'>): void {
  const at = Date.now()
  put('quiz', `${at}`, { at, ...r })
  logEvent({ type: 'kiem-tra', ref: r.ref, score: r.score })
  const id = r.ref.startsWith('bai:') ? r.ref.slice(4) : r.ref.startsWith('goi:') ? r.ref : null
  if (!id) return
  const old = lessonOf(id) ?? { id, best: 0, done: false, steps: [], last: 0 }
  const done = old.done || r.score >= PASS
  if (done && !old.done && !id.startsWith('goi:')) logEvent({ type: 'bai-hoc', ref: id, score: r.score })
  put('lesson', id, { ...old, best: Math.max(old.best, r.score), done, steps: [...new Set([...old.steps, 'kiem-tra'])], last: at })
}
