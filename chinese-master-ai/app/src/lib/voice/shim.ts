/** Hệ tệp trong bộ nhớ, chỉ đọc: đủ cho sherpa-onnx mở tệp mô hình. */
export type Files = Map<string, Uint8Array[]>

const fail = (code: string) => Object.assign(new Error(code), { code })

export function makeRequire(files: Files): (m: string) => unknown {
  const open = new Map<number, string>()
  let next = 10
  const size = (p: string) => files.get(p)!.reduce((n, c) => n + c.length, 0)
  const stat = (path: string) => {
    const file = files.has(path)
    if (!file && ![...files.keys()].some((k) => k.startsWith(path === '/' ? '/' : `${path}/`))) throw fail('ENOENT')
    const t = new Date(0)
    return {
      dev: 1, ino: 1, nlink: 1, uid: 0, gid: 0, rdev: 0, blksize: 4096, blocks: 0, mode: file ? 0o100644 : 0o040755, size: file ? size(path) : 0,
      atime: t, mtime: t, ctime: t, atimeMs: 0, mtimeMs: 0, ctimeMs: 0, isDirectory: () => !file, isSymbolicLink: () => false,
    }
  }
  const of = (fd: number) => { const p = open.get(fd); if (!p) throw fail('EBADF'); return p }
  const fs = {
    lstatSync: stat, statSync: stat, fstatSync: (fd: number) => stat(of(fd)),
    openSync(path: string) { if (!files.has(path)) throw fail('ENOENT'); open.set(++next, path); return next },
    closeSync(fd: number) { open.delete(fd) },
    readSync(fd: number, buf: Uint8Array, offset: number, length: number, position: number): number {
      let skip = position
      let done = 0
      for (const c of files.get(of(fd))!) {
        if (skip >= c.length) { skip -= c.length; continue }
        const part = c.subarray(skip, skip + length - done)
        buf.set(part, offset + done)
        done += part.length
        skip = 0
        if (done === length) break
      }
      return done
    },
    // Chỉ stdout/stderr được ghi; nhật ký của thư viện không cần cho người học.
    writeSync: (_fd: number, _b: Uint8Array, _o: number, length: number) => length,
  }
  const clean = (...p: string[]) => {
    const out: string[] = []
    for (const s of p.join('/').split('/')) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s) }
    return `/${out.join('/')}`
  }
  const path = {
    isAbsolute: (p: string) => p.startsWith('/'), normalize: (p: string) => clean(p), join: clean,
    dirname: (p: string) => clean(p, '..'), basename: (p: string) => p.slice(p.lastIndexOf('/') + 1),
    posix: { resolve: (...p: string[]) => clean(p.slice(Math.max(0, p.findLastIndex((x) => x.startsWith('/')))).join('/')), relative: (_a: string, b: string) => b },
  }
  const crypto = { randomFillSync: (v: Uint8Array<ArrayBuffer>) => globalThis.crypto.getRandomValues(v) }
  return (m) => {
    if (m === 'fs') return fs
    if (m === 'path') return path
    if (m === 'crypto') return crypto
    throw new Error(`Không có mô-đun ${m}`)
  }
}
export const makeProcess = () => ({
  versions: { node: '22.0.0' }, platform: 'linux', argv: [] as string[], env: {}, stdin: { fd: 0 }, cwd: () => '/',
  on() {}, exitCode: 0,
  binding: () => ({ fs: { O_APPEND: 1024, O_CREAT: 64, O_EXCL: 128, O_NOCTTY: 256, O_RDONLY: 0, O_RDWR: 2, O_SYNC: 4096, O_TRUNC: 512, O_WRONLY: 1, O_NOFOLLOW: 131072 } }),
})
