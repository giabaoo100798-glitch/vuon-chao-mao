import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import type { Config } from '../config.ts'
import { HttpError } from '../errors.ts'
import { encodeWav } from './wav.ts'

const MAX_QUEUE = 24

class Lane<I, O> {
  private w: Worker | null = null
  private seq = 0
  private stopped = false
  private waiting = new Map<number, { ok: (o: O) => void; no: (e: Error) => void; idle: Promise<unknown> }>()
  private readonly role: 'asr' | 'tts'
  private readonly dir: string
  private readonly threads: number
  constructor(role: 'asr' | 'tts', dir: string, threads: number) { this.role = role; this.dir = dir; this.threads = threads }

  private start(): Worker {
    const w = new Worker(new URL('./worker.ts', import.meta.url), { workerData: { role: this.role, dir: this.dir, threads: this.threads } })
    w.on('message', (m: { id?: number; output?: O; error?: string }) => {
      const p = m.id !== undefined && this.waiting.get(m.id)
      if (!p) return
      this.waiting.delete(m.id!)
      if (m.error) p.no(new Error(m.error))
      else p.ok(m.output!)
    })
    const die = (e: Error) => {
      if (this.w !== w) return
      this.w = null
      for (const p of this.waiting.values()) p.no(e)
      this.waiting.clear()
    }
    w.on('error', die)
    w.on('exit', () => die(new Error('luồng giọng nói đã dừng')))
    return w
  }
  run(input: I): Promise<O> {
    if (this.stopped) throw new HttpError(503, 'Máy chủ đang khởi động lại. Vui lòng thử lại sau ít giây.')
    if (this.waiting.size >= MAX_QUEUE) throw new HttpError(503, 'Máy chủ giọng nói đang bận, thử lại sau vài giây.')
    this.w ??= this.start()
    const id = ++this.seq
    const { promise, resolve, reject } = Promise.withResolvers<O>()
    this.waiting.set(id, { ok: resolve, no: reject, idle: promise.catch(() => {}) })
    this.w.postMessage({ id, input })
    return promise
  }
  /** Đợi việc đang chạy xong rồi để luồng tự thoát: ngắt giữa chừng khi mô hình đang tính sẽ làm sập tiến trình. */
  async stop() {
    const w = this.w
    if (!w) return
    this.stopped = true
    while (this.waiting.size) await Promise.allSettled([...this.waiting.values()].map((p) => p.idle))
    await new Promise<void>((r) => { w.once('exit', () => r()); w.postMessage({ stop: true }) })
    this.w = null
  }
}

export interface Transcript { chars: string[]; times: number[] }
export interface Speech {
  asr: boolean
  tts: boolean
  transcribe(samples: Float32Array, rate: number): Promise<Transcript>
  /** Nhận dạng dần: nối thêm âm thanh vào luồng mang khoá này và trả về chữ nghe được tới giờ. */
  live(key: string, samples: Float32Array, rate: number): Promise<Transcript>
  /** Trả về đường dẫn tệp âm thanh đã lưu đệm và kiểu MIME. */
  speak(text: string, voice: number, speed: number): Promise<{ data: Buffer; mime: string }>
  stop(): Promise<void>
}

/** Nén sang AAC bằng ffmpeg nếu máy chủ có sẵn; nếu không thì giữ WAV. */
function toAac(wav: Buffer): Promise<Buffer | null> {
  return new Promise((ok) => {
    const p = spawn('ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-c:a', 'aac', '-b:a', '48k', '-f', 'adts', 'pipe:1'])
    const out: Buffer[] = []
    p.on('error', () => ok(null))
    p.stdout.on('data', (d: Buffer) => out.push(d))
    p.on('close', (c) => ok(c === 0 && out.length ? Buffer.concat(out) : null))
    p.stdin.on('error', () => {})
    p.stdin.end(wav)
  })
}

export function makeSpeech(c: Config): Speech {
  const asr = existsSync(join(c.modelDir, 'asr/model.int8.onnx'))
  const tts = existsSync(join(c.modelDir, 'tts/model.onnx'))
  const asrLane = new Lane<{ samples: Float32Array; rate: number; live?: string }, Transcript>('asr', c.modelDir, c.speechThreads)
  const ttsLane = new Lane<{ text: string; voice: number; speed: number }, { samples: Float32Array; rate: number }>('tts', c.modelDir, c.speechThreads)
  const cache = join(c.dataDir, 'tts-cache')
  const pending = new Map<string, Promise<{ data: Buffer; mime: string }>>()

  const synth = async (key: string, text: string, voice: number, speed: number) => {
    const { samples, rate } = await ttsLane.run({ text, voice, speed })
    const wav = encodeWav(samples, rate)
    const aac = await toAac(wav)
    const [data, ext, mime] = aac ? [aac, 'aac', 'audio/aac'] as const : [wav, 'wav', 'audio/wav'] as const
    await mkdir(cache, { recursive: true })
    const tmp = join(cache, `${randomUUID()}.tmp`)
    await writeFile(tmp, data)
    await rename(tmp, join(cache, `${key}.${ext}`))
    return { data, mime }
  }

  return {
    asr, tts,
    async transcribe(samples, rate) {
      if (!asr) throw new HttpError(503, 'Máy chủ chưa cài mô hình nhận dạng giọng nói (npm run models).')
      return asrLane.run({ samples, rate })
    },
    async live(key, samples, rate) {
      if (!asr) throw new HttpError(503, 'Máy chủ chưa cài mô hình nhận dạng giọng nói (npm run models).')
      return asrLane.run({ samples, rate, live: key })
    },
    async speak(text, voice, speed) {
      if (!tts) throw new HttpError(503, 'Máy chủ chưa cài mô hình giọng đọc (npm run models).')
      const key = createHash('sha256').update(JSON.stringify([text, voice, speed])).digest('hex').slice(0, 40)
      for (const [ext, mime] of [['aac', 'audio/aac'], ['wav', 'audio/wav']] as const) {
        const data = await readFile(join(cache, `${key}.${ext}`)).catch(() => null)
        if (data) return { data, mime }
      }
      let p = pending.get(key)
      if (!p) pending.set(key, (p = synth(key, text, voice, speed).finally(() => pending.delete(key))))
      return p
    },
    async stop() { await asrLane.stop(); await ttsLane.stop() },
  }
}
