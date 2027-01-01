import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { Plugin } from 'vite'

/**
 * Gói npm của sherpa-onnx chỉ dành cho Node: mã nối WASM đòi `fs`, `path`, `process`.
 * Bọc nguyên mã gốc vào một hàm nhận các thứ đó từ ngoài, để chạy được trong Web Worker.
 */
export function sherpa(): Plugin {
  const dir = dirname(createRequire(import.meta.url).resolve('sherpa-onnx/package.json'))
  const src = (f: string) => readFileSync(join(dir, f), 'utf8')
  return {
    name: 'sherpa-onnx-web',
    resolveId: (id) => (id === 'virtual:sherpa' ? '\0virtual:sherpa' : null),
    load: (id) => (id === '\0virtual:sherpa' ? sherpaModule(src) : null),
  }
}
export const sherpaModule = (src: (f: string) => string): string => `
export default function (require, process, __filename, __dirname) {
  const load = (f) => { const module = { exports: {} }; f(module, module.exports); return module.exports };
  return {
    glue: load(function (module, exports) {${src('sherpa-onnx-wasm-nodejs.js')}\n}),
    asr: load(function (module, exports) {${src('sherpa-onnx-asr.js')}\n}),
    tts: load(function (module, exports) {${src('sherpa-onnx-tts.js')}\n}),
  };
}`
