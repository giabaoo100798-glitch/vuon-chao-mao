import manifest from './files.json'
import type { Files } from './shim.ts'

/** nghe = nhận dạng bản gọn, nghe-ky = bản chính xác hơn, doc = giọng đọc. */
export type Group = keyof typeof manifest
const CHUNK = 8 * 1024 * 1024
const store = () => caches.open('bo-giong-v1')
const key = (g: Group, name: string, i: number) => `/__giong__/${g}/${name}/${i}`
export const sizeOf = (g: Group) => manifest[g].reduce((n, f) => n + f.size, 0)

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')

export async function hasGroup(g: Group): Promise<boolean> {
  if (!globalThis.caches) return false
  const c = await store()
  // Đoạn cuối cùng của tệp cuối cùng chỉ được ghi khi mọi đoạn trước đã xong.
  const f = manifest[g].at(-1)!
  return !!(await c.match(key(g, f.name, f.sha256.length - 1)))
}

/** Tải từng đoạn 8 MB, kiểm tra mã băm rồi mới cất; đứt mạng thì lần sau tải tiếp từ đoạn còn thiếu. */
export async function download(g: Group, on: (bytes: number) => void, signal: AbortSignal): Promise<void> {
  const c = await store()
  for (const f of manifest[g]) {
    for (let i = 0; i < f.sha256.length; i++) {
      const from = i * CHUNK
      const to = Math.min(f.size, from + CHUNK)
      const k = key(g, f.name, i)
      if (await c.match(k)) { on(to - from); continue }
      for (let attempt = 0; ; attempt++) {
        let got = 0
        try {
          const r = await fetch(f.url, { headers: { range: `bytes=${from}-${to - 1}` }, signal, cache: 'no-store' })
          if (r.status !== 206 && !(r.status === 200 && f.sha256.length === 1)) throw new Error(`HTTP ${r.status}`)
          const buf = new Uint8Array(to - from)
          for (const reader = r.body!.getReader(); ;) {
            const { done, value } = await reader.read()
            if (done) break
            if (got + value.length > buf.length) throw new Error('Tệp dài hơn dự kiến.')
            buf.set(value, got)
            got += value.length
            on(value.length)
          }
          if (got !== buf.length || hex(await crypto.subtle.digest('SHA-256', buf)) !== f.sha256[i]) throw new Error('Tệp tải về bị hỏng.')
          await c.put(k, new Response(buf))
          break
        } catch (e) {
          on(-got)
          if (signal.aborted) throw e
          if ((e as DOMException).name === 'QuotaExceededError') throw new Error('Điện thoại không đủ chỗ trống. Hãy xoá bớt ảnh hoặc ứng dụng rồi tải tiếp.')
          if (attempt >= 3) throw new Error(navigator.onLine ? 'Tải bị gián đoạn. Bấm tải tiếp, phần đã tải vẫn được giữ.' : 'Mất mạng. Khi có mạng lại, bấm tải tiếp; phần đã tải vẫn được giữ.')
          await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt))
        }
      }
    }
  }
}

export async function readFiles(g: Group): Promise<Files> {
  const c = await store()
  const out: Files = new Map()
  for (const f of manifest[g]) {
    out.set(`/${f.name}`, await Promise.all(f.sha256.map(async (_, i) => {
      const r = await c.match(key(g, f.name, i))
      if (!r) throw new Error('Bộ giọng nói chưa tải đủ.')
      return new Uint8Array(await r.arrayBuffer())
    })))
  }
  return out
}
export async function dropGroup(g: Group): Promise<void> {
  const c = await store()
  for (const f of manifest[g]) for (let i = f.sha256.length - 1; i >= 0; i--) await c.delete(key(g, f.name, i))
}
