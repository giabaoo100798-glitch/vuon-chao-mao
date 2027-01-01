import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Danh sách từ có trong nội dung ứng dụng, để AI chỉ thêm từ có thật vào bộ ôn tập. */
export function loadWordIndex(dir: string): (w: string) => boolean {
  const f = join(dir, 'index.json')
  if (!existsSync(f)) return () => false
  const set = new Set(Object.keys((JSON.parse(readFileSync(f, 'utf8')) as { words: Record<string, unknown> }).words))
  return (w) => set.has(w)
}
