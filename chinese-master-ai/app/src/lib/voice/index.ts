import type { Transcript } from '@cma/ai/speech'
import type { Voice } from '@cma/core'
import { useSyncExternalStore } from 'react'
import { type Recording, toWav } from '../recorder.ts'
import { download, dropGroup, type Group, hasGroup, sizeOf } from './files.ts'
import type { Job } from './worker.ts'

/** Bộ giọng nói trên máy: tải một lần, sau đó nghe và đọc tiếng Trung không cần máy chủ. */
export interface VoiceKit { ear: 'nghe' | 'nghe-ky' | null; mouth: boolean; /** Đang tải: số byte đã có trên tổng. */ job: { got: number; total: number } | null; error: string | null }
let kit: VoiceKit = { ear: null, mouth: false, job: null, error: null }
const subs = new Set<() => void>()
const set = (p: Partial<VoiceKit>) => { kit = { ...kit, ...p }; subs.forEach((f) => f()) }
export const voiceKit = () => kit
export const useVoiceKit = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => kit)

export async function initVoice(): Promise<void> {
  try {
    const [a, b, c] = await Promise.all([hasGroup('nghe'), hasGroup('nghe-ky'), hasGroup('doc')])
    set({ ear: b ? 'nghe-ky' : a ? 'nghe' : null, mouth: c })
  } catch { /* không có kho tệp: coi như chưa tải */ }
}

// Mỗi mô hình một luồng riêng để vừa đọc vừa nghe được; nghỉ 3 phút thì tắt để trả bộ nhớ.
class Engine {
  private w: Worker | null = null
  private ready: Promise<number> | null = null
  private id = 0
  private wait = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>()
  private idle: ReturnType<typeof setTimeout> | undefined
  private group: () => Group
  constructor(group: () => Group) { this.group = group }
  private post(job: Job): Promise<unknown> {
    const id = ++this.id
    return new Promise((ok, no) => { this.wait.set(id, { ok, no }); this.w!.postMessage({ id, job }) })
  }
  /** Trả về tốc độ đo lúc nạp: số giây tính toán cho một giây âm thanh. */
  load(): Promise<number> {
    if (!this.ready) {
      const w = (this.w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }))
      w.onmessage = (e: MessageEvent<{ id: number; out?: unknown; error?: string }>) => {
        const p = this.wait.get(e.data.id)
        this.wait.delete(e.data.id)
        if (e.data.error) p?.no(new Error(e.data.error)); else p?.ok(e.data.out)
      }
      w.onerror = () => { if (this.w === w) this.close(new Error('Bộ giọng nói bị lỗi. Hãy thử lại.')) }
      this.ready = this.post({ do: 'load', group: this.group() }) as Promise<number>
      this.ready.catch((e: Error) => { if (this.w === w) this.close(e) })
    }
    this.touch()
    return this.ready
  }
  private touch() { clearTimeout(this.idle); this.idle = setTimeout(() => (this.wait.size ? this.touch() : this.close()), 180_000) }
  async run<T>(job: Job): Promise<T> { await this.load(); return this.post(job) as Promise<T> }
  close(e = new Error('Đã dừng.')): void {
    clearTimeout(this.idle)
    this.w?.terminate()
    this.w = this.ready = null
    const all = [...this.wait.values()]
    this.wait.clear()
    all.forEach((p) => p.no(e))
  }
}
const ear = new Engine(() => kit.ear ?? 'nghe')
const mouth = new Engine(() => 'doc')

/** Nạp sẵn khi vào phòng, để câu đầu tiên không phải chờ. */
export function warmVoice(): void {
  if (kit.ear) void ear.load().catch(() => {})
  if (kit.mouth) void mouth.load().catch(() => {})
}

let ac: AbortController | null = null
/** Tốc độ tối thiểu để theo kịp người nói: bản nghe kỹ nặng gấp khoảng 4 lần bản gọn. */
const HEAVIER = 4
const KEEP_UP = 0.8
export async function installVoice(): Promise<void> {
  if (kit.job) return
  ac = new AbortController()
  const { signal } = ac
  let got = 0
  let total = sizeOf('nghe') + sizeOf('doc') + sizeOf('nghe-ky')
  let shown = 0
  const on = (n: number) => { got += n; const now = performance.now(); if (now - shown > 200) { shown = now; set({ job: { got, total } }) } }
  set({ job: { got, total }, error: null })
  try {
    void navigator.storage?.persist?.()
    await download('nghe', on, signal)
    set({ ear: kit.ear ?? 'nghe' })
    // Máy yếu thì dừng ở bản gọn: nghe nhanh còn hơn nghe kỹ mà phải chờ.
    const strong = kit.ear === 'nghe-ky' || (await ear.load()) * HEAVIER < KEEP_UP
    if (!strong) { total -= sizeOf('nghe-ky'); set({ job: { got, total } }) }
    await download('doc', on, signal)
    set({ mouth: true })
    if (strong && kit.ear !== 'nghe-ky') {
      await download('nghe-ky', on, signal)
      ear.close()
      set({ ear: 'nghe-ky' })
      const ok = await ear.load().then((r) => r < 1, () => false)
      if (!ok) { ear.close(); set({ ear: 'nghe' }); await dropGroup('nghe-ky') }
    }
    set({ job: null })
  } catch (e) {
    set({ job: null, error: signal.aborted ? null : (e as Error).message })
  }
}
export const pauseVoice = () => ac?.abort()
export async function removeVoice(): Promise<void> {
  ear.close()
  mouth.close()
  set({ ear: null, mouth: false, error: null })
  for (const g of ['nghe', 'nghe-ky', 'doc'] as const) await dropGroup(g)
}

export const hear = (r: Recording) => ear.run<Transcript>({ do: 'hear', samples: r.samples, rate: r.rate })
export const hearLive = (samples: Float32Array, rate: number, end: boolean) => ear.run<Transcript>({ do: 'live', samples, rate, end })
export const dropLive = () => { if (kit.ear) void ear.run({ do: 'drop' }).catch(() => {}) }

/** Chỉ có một giọng gốc; các nhân vật khác nhau nhờ nâng hoặc hạ cao độ. */
const PITCH: Record<Voice, number> = { nu: 1, nu2: 1.09, nam: 0.84, nam2: 0.78 }
export async function speakLocal(text: string, slow: boolean, voice: Voice): Promise<Blob> {
  const p = PITCH[voice]
  const a = await mouth.run<Recording>({ do: 'say', text, speed: (slow ? 0.72 : 0.95) / p })
  return toWav({ samples: a.samples, rate: Math.round(a.rate * p) })
}
