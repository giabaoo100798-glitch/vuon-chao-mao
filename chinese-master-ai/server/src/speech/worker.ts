/**
 * Luồng xử lý giọng nói: nhận dạng (Zipformer CTC) hoặc đọc mẫu (Kokoro), chạy
 * hoàn toàn trên máy chủ của bạn bằng sherpa-onnx, không gửi âm thanh ra ngoài.
 */
import { createRequire } from 'node:module'
import { parentPort, workerData } from 'node:worker_threads'

const sherpa = createRequire(import.meta.url)('sherpa-onnx-node') as any
const { role, dir, threads } = workerData as { role: 'asr' | 'tts'; dir: string; threads: number }

function makeAsr() {
  const rec = new sherpa.OnlineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: { zipformer2Ctc: { model: `${dir}/asr/model.int8.onnx` }, tokens: `${dir}/asr/tokens.txt`, numThreads: threads },
  })
  // Luồng đang nói dở, theo khoá; tự bỏ khi quá 30 giây âm thanh, 20 giây không dùng hoặc quá nhiều.
  const open = new Map<string, { st: any; seconds: number; used: number }>()
  return ({ samples, rate, live }: { samples: Float32Array; rate: number; live?: string }) => {
    if (live) {
      const now = Date.now()
      for (const [k, v] of open) if (now - v.used > 20_000) open.delete(k)
      let o = open.get(live)
      if (!o) {
        if (open.size >= 40) open.delete(open.keys().next().value!)
        open.set(live, (o = { st: rec.createStream(), seconds: 0, used: now }))
      }
      o.used = now
      o.seconds += samples.length / rate
      if (o.seconds <= 32) o.st.acceptWaveform({ sampleRate: rate, samples })
      while (rec.isReady(o.st)) rec.decode(o.st)
      return read(o.st)
    }
    const st = rec.createStream()
    st.acceptWaveform({ sampleRate: rate, samples })
    // Mô hình streaming cần một đoạn im lặng cuối để phát hết chữ.
    st.acceptWaveform({ sampleRate: rate, samples: new Float32Array(Math.floor(rate * 0.8)) })
    st.inputFinished()
    while (rec.isReady(st)) rec.decode(st)
    return read(st)
  }
  function read(st: any) {
    const r = rec.getResult(st) as { tokens: string[]; timestamps: number[] }
    // Chữ hiếm được phát dưới dạng 3 byte UTF-8 rời – ghép lại.
    const chars: string[] = []
    const times: number[] = []
    let bytes: number[] = []
    r.tokens.forEach((tok, i) => {
      const t = tok.trim()
      const m = /^<0x([0-9A-F]{2})>$/.exec(t)
      if (m) {
        bytes.push(parseInt(m[1]!, 16))
        const s = Buffer.from(bytes).toString('utf8')
        if (!s.includes('\ufffd')) { chars.push(s); times.push(r.timestamps[i]!); bytes = [] }
        return
      }
      bytes = []
      const parts = /\p{Script=Han}/u.test(t) ? [...t] : t ? [t] : []
      for (const c of parts) { chars.push(c); times.push(r.timestamps[i]!) }
    })
    return { chars, times }
  }
}

function makeTts() {
  const tts = new sherpa.OfflineTts({
    model: {
      kokoro: {
        model: `${dir}/tts/model.onnx`, voices: `${dir}/tts/voices.bin`, tokens: `${dir}/tts/tokens.txt`,
        lexicon: `${dir}/tts/lexicon-us-en.txt,${dir}/tts/lexicon-zh.txt`,
      },
      numThreads: threads,
    },
    maxNumSentences: 1,
    ruleFsts: `${dir}/tts/date-zh.fst,${dir}/tts/phone-zh.fst,${dir}/tts/number-zh.fst`,
  })
  return ({ text, voice, speed }: { text: string; voice: number; speed: number }) => {
    const a = tts.generate({ text, sid: voice, speed })
    return { samples: a.samples as Float32Array, rate: a.sampleRate as number }
  }
}

const handle = role === 'asr' ? makeAsr() : makeTts()
parentPort!.on('message', (m: { id: number; input: any; stop?: boolean }) => {
  if (m.stop) { parentPort!.close(); return }
  try {
    parentPort!.postMessage({ id: m.id, output: handle(m.input) })
  } catch (e) {
    parentPort!.postMessage({ id: m.id, error: String(e) })
  }
})
parentPort!.postMessage({ ready: true })
