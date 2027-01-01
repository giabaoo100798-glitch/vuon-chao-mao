import type { Transcript } from '@cma/ai/speech'
import makeSherpa from 'virtual:sherpa'
import { makeProcess, makeRequire, type Files } from './shim.ts'
import { readResult } from './transcript.ts'

/** Nhận dạng tiếng Trung và đọc thành tiếng, chạy ngay trên máy bằng sherpa-onnx (WASM). */
function load(wasm: ArrayBuffer, files: Files) {
  const process = makeProcess()
  // Mã nối WASM hỏi cả `globalThis.process` để biết mình đang ở đâu.
  const had = (globalThis as { process?: unknown }).process
  ;(globalThis as { process?: unknown }).process = process
  try {
    const s = makeSherpa(makeRequire(files), process, '/sherpa.js', '/')
    const Module = { wasmBinary: wasm, print: () => {}, printErr: () => {} }
    void s.glue(Module)
    return { Module, asr: s.asr, tts: s.tts }
  } finally { (globalThis as { process?: unknown }).process = had }
}

export interface Ear {
  /** Nghe trọn một bản ghi. */
  hear(samples: Float32Array, rate: number): Transcript
  /** Nghe dần trong lúc đang nói; `end` để lấy kết quả cuối. */
  live(samples: Float32Array, rate: number, end: boolean): Transcript
  drop(): void
}
export function makeEar(wasm: ArrayBuffer, files: Files): Ear {
  const { Module, asr } = load(wasm, files)
  const rec = asr.createOnlineRecognizer(Module, {
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: { zipformer2Ctc: { model: '/model.onnx' }, tokens: '/tokens.txt', numThreads: 1, provider: 'cpu' },
  })
  const run = (st: any) => { while (rec.isReady(st)) rec.decode(st); return readResult(rec.getResult(st)) }
  // Mô hình streaming cần một đoạn im lặng cuối để phát hết chữ.
  const finish = (st: any, rate: number) => { st.acceptWaveform(rate, new Float32Array(Math.floor(rate * 0.8))); st.inputFinished(); const t = run(st); st.free(); return t }
  let now: any = null
  return {
    hear(samples, rate) { const st = rec.createStream(); st.acceptWaveform(rate, samples); return finish(st, rate) },
    live(samples, rate, end) {
      now ??= rec.createStream()
      if (samples.length) now.acceptWaveform(rate, samples)
      if (!end) return run(now)
      const st = now
      now = null
      return finish(st, rate)
    },
    drop() { now?.free(); now = null },
  }
}

// Người Trung đọc chữ cái viết tắt gần như thế này; mô hình chỉ biết chữ Hán.
const LETTERS = '诶,必,西,弟,一,艾弗,记,艾取,爱,摘,开,艾勒,艾母,恩,欧,屁,扣,阿,艾丝,踢,优,威,达不溜,艾克斯,歪,贼'.split(',')
export const spell = (t: string) => t.replace(/[A-Za-z]+/g, (w) => [...w.toUpperCase()].map((c) => LETTERS[c.charCodeAt(0) - 65]).join(''))

export type Mouth = (text: string, speed: number) => { samples: Float32Array; rate: number }
export function makeMouth(wasm: ArrayBuffer, files: Files): Mouth {
  const { Module, tts } = load(wasm, files)
  const t = tts.createOfflineTts(Module, {
    offlineTtsModelConfig: {
      offlineTtsMatchaModelConfig: { acousticModel: '/model.onnx', vocoder: '/vocos.onnx', lexicon: '/lexicon.txt', tokens: '/tokens.txt', dataDir: '', noiseScale: 0.667, lengthScale: 1 },
      numThreads: 1, debug: 0, provider: 'cpu',
    },
    ruleFsts: '/date-zh.fst,/phone-zh.fst,/number-zh.fst', maxNumSentences: 1,
  })
  return (text, speed) => { const a = t.generate({ text: spell(text), sid: 0, speed }); return { samples: a.samples, rate: a.sampleRate } }
}
