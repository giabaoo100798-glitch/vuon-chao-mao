import wasmUrl from 'sherpa-onnx/sherpa-onnx-wasm-nodejs.wasm?url'
import { makeEar, makeMouth, type Ear, type Mouth } from './engine.ts'
import { readFiles, type Group } from './files.ts'

export type Job =
  | { do: 'load'; group: Group }
  | { do: 'hear'; samples: Float32Array; rate: number }
  | { do: 'live'; samples: Float32Array; rate: number; end: boolean }
  | { do: 'drop' }
  | { do: 'say'; text: string; speed: number }

let ear: Ear | null = null
let mouth: Mouth | null = null
/** Đo tốc độ: số giây tính toán cho một giây âm thanh. */
const timed = (fn: () => number) => { const t = performance.now(); const s = fn(); return (performance.now() - t) / 1000 / s }

async function run(j: Job): Promise<unknown> {
  if (j.do === 'load') {
    const [wasm, files] = await Promise.all([fetch(wasmUrl).then((r) => { if (!r.ok) throw new Error('Thiếu bộ máy giọng nói.'); return r.arrayBuffer() }), readFiles(j.group)])
    if (j.group === 'doc') {
      mouth = makeMouth(wasm, files)
      files.clear()
      return timed(() => { const a = mouth!('你好，请坐。', 1); return a.samples.length / a.rate })
    }
    ear = makeEar(wasm, files)
    files.clear()
    const noise = Float32Array.from({ length: 32000 }, () => (Math.random() - 0.5) * 0.02)
    return timed(() => { ear!.hear(noise, 16000); return 2.8 })
  }
  if (j.do === 'hear') return ear!.hear(j.samples, j.rate)
  if (j.do === 'live') return ear!.live(j.samples, j.rate, j.end)
  if (j.do === 'drop') return ear!.drop()
  return mouth!(j.text, j.speed)
}

// Làm lần lượt: mô hình chỉ xử lý được một việc mỗi lúc.
let last: Promise<unknown> = Promise.resolve()
self.onmessage = (e: MessageEvent<{ id: number; job: Job }>) => {
  const { id, job } = e.data
  last = last.then(() => run(job)).then((out) => self.postMessage({ id, out }), (err) => self.postMessage({ id, error: String((err as Error)?.message ?? err) }))
}
