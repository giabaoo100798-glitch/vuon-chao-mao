/**
 * Thu sẵn giọng đọc tự nhiên cho mọi câu trong nội dung, và cho từ chưa có bản ghi người thật,
 * để ứng dụng đọc được cả câu khi không có mạng. Mỗi câu được nhận dạng lại để chắc chắn không mất chữ.
 *
 *   npm run models && node scripts/make-clips.ts [--only goc,hsk1] [--jobs 4] [--out thư-mục-tạm]
 *
 * Câu đã có tệp thì bỏ qua, nên chỉ cần chạy lại sau khi thêm bài.
 * Có --out thì tệp mới nằm ở thư mục đó, thu xong mới chép vào app/public/audio/c.
 */
import { fork, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { clipId, levenshtein, parsePinyin, resample } from '@cma/core'
import { pinyin } from 'pinyin-pro'
import { ROOT } from './lib/content.ts'

const { values: arg } = parseArgs({ options: { only: { type: 'string' }, jobs: { type: 'string', default: '4' }, out: { type: 'string' } } })
const OUT = `${ROOT}/app/public/audio/c`
const NEW = arg.out ?? OUT
const M = process.env.MODEL_DIR ?? `${ROOT}/models`
interface Item { id: string; text: string; p: string }

/** Các giọng thử lần lượt: giọng chính của ứng dụng, đọc chậm hơn, rồi giọng nữ khác. */
const TRIES = [[3, 0.92], [3, 0.8], [14, 0.88], [48, 0.88], [3, 1.05]] as const

if (process.send) worker()
else main()

function main(): void {
  const all = new Map<string, Item>()
  const add = (text: string, p: string) => { if (text && p) all.set(clipId(text), { id: clipId(text), text, p }) }
  const walk = (o: unknown): void => {
    if (Array.isArray(o)) o.forEach(walk)
    else if (o && typeof o === 'object') {
      const s = o as { w?: unknown; p?: unknown; h?: string; a?: string }
      if (Array.isArray(s.w) && Array.isArray(s.p)) add(s.w.join(''), s.p.filter(Boolean).join(' '))
      else {
        if (typeof s.h === 'string' && typeof s.p === 'string' && !s.a) add(s.h, s.p)
        Object.values(o).forEach(walk)
      }
    }
  }
  const C = `${ROOT}/app/public/content`
  const keep = new Set<string>()
  const only = arg.only?.split(',')
  const sets: Item[] = []
  for (const l of ['goc', 'hsk1', 'xuong', 'hsk2', 'hsk3', 'hsk4', 'hsk5', 'hsk6']) for (const d of ['lessons', 'words']) {
    all.clear()
    walk(JSON.parse(readFileSync(`${C}/${d}/${l}.json`, 'utf8')))
    for (const it of all.values()) if (!keep.has(it.id)) { keep.add(it.id); if (!only || only.includes(l)) sets.push(it) }
  }
  mkdirSync(OUT, { recursive: true })
  mkdirSync(NEW, { recursive: true })
  for (const f of readdirSync(OUT)) if (f.endsWith('.tmp.mp3') || !keep.has(f.replace('.mp3', ''))) rmSync(join(OUT, f))
  const todo = sets.filter((x) => ![OUT, NEW].some((d) => existsSync(join(d, `${x.id}.mp3`))))
  console.log(`${sets.length} câu, còn ${todo.length} câu cần thu`)
  let i = 0
  let done = 0
  const bad: string[] = []
  const t0 = Date.now()
  for (let j = 0; j < Number(arg.jobs); j++) {
    const c = fork(import.meta.filename, process.argv.slice(2), { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] })
    c.on('message', (m: { ready?: boolean; text?: string; heard?: string; ok?: boolean }) => {
      if (!m.ready) {
        done++
        if (!m.ok) bad.push(`${m.text}  →  ${m.heard}`)
        if (done % 100 === 0) console.log(`${done}/${todo.length} sau ${((Date.now() - t0) / 60000).toFixed(1)} phút, ${bad.length} câu cần nghe lại`)
      }
      if (i < todo.length) c.send(todo[i++]!)
      else c.disconnect()
    })
  }
  process.on('exit', () => { console.log(`Xong ${done} câu. Máy nghe lại chưa khớp ${bad.length} câu:\n${bad.join('\n')}`) })
}

function worker(): void {
  const sherpa = createRequire(import.meta.url)('sherpa-onnx-node') as any
  const t = `${M}/tts`
  const tts = new sherpa.OfflineTts({
    model: { kokoro: { model: `${t}/model.onnx`, voices: `${t}/voices.bin`, tokens: `${t}/tokens.txt`, lexicon: `${t}/lexicon-us-en.txt,${t}/lexicon-zh.txt` }, numThreads: 1 },
    maxNumSentences: 1, ruleFsts: `${t}/date-zh.fst,${t}/phone-zh.fst,${t}/number-zh.fst`,
  })
  const asr = new sherpa.OnlineRecognizer({ featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig: { zipformer2Ctc: { model: `${M}/asr/model.int8.onnx` }, tokens: `${M}/asr/tokens.txt`, numThreads: 1 } })
  const hear = (samples: Float32Array, rate: number): string => {
    const st = asr.createStream()
    st.acceptWaveform({ sampleRate: 16000, samples: resample(samples, rate, 16000) })
    st.acceptWaveform({ sampleRate: 16000, samples: new Float32Array(16000) })
    st.inputFinished()
    while (asr.isReady(st)) asr.decode(st)
    return asr.getResult(st).text as string
  }
  const syl = (zh: string) => pinyin(zh.replace(/[^\p{Script=Han}]/gu, ''), { type: 'array', toneType: 'none' })
  process.on('message', (it: Item) => {
    void (async () => {
      const want = parsePinyin(it.p).map((x) => x.base.replace('v', 'ü'))
      // Chữ số và chữ Latin không so được theo pinyin, nên chỉ đòi phần chữ Hán.
      const mixed = /[\dA-Za-z]/.test(it.text)
      let best: { miss: number; samples: Float32Array; rate: number; heard: string } | null = null
      for (const [sid, speed] of TRIES) {
        const a = tts.generate({ text: it.text.replace(/[“”‘’]/g, ''), sid, speed })
        const heard = hear(a.samples, a.sampleRate)
        const got = syl(heard)
        const miss = (mixed ? want.filter((x) => !got.includes(x)).length : levenshtein(want, got)) / Math.max(1, want.length)
        if (!best || miss < best.miss) best = { miss, samples: a.samples, rate: a.sampleRate, heard }
        if (miss === 0) break
      }
      await save(join(NEW, `${it.id}.mp3`), best!.samples, best!.rate)
      process.send!({ text: it.text, heard: best!.heard, ok: best!.miss === 0 })
    })()
  })
  process.send!({ ready: true })
}

/** Cắt khoảng lặng hai đầu, đưa về cùng độ to với bản ghi từ, nén MP3. */
async function save(file: string, x: Float32Array, rate: number): Promise<void> {
  let s = 0
  let e = x.length
  while (s < e && Math.abs(x[s]!) < 0.008) s++
  while (e > s && Math.abs(x[e - 1]!) < 0.008) e--
  s = Math.max(0, s - Math.floor(rate * 0.06))
  e = Math.min(x.length, e + Math.floor(rate * 0.18))
  let sum = 0
  let peak = 1e-6
  for (let i = s; i < e; i++) { sum += x[i]! * x[i]!; peak = Math.max(peak, Math.abs(x[i]!)) }
  const gain = Math.min(0.1 / Math.sqrt(sum / Math.max(1, e - s) + 1e-9), 0.97 / peak)
  const pcm = Buffer.alloc((e - s) * 2)
  for (let i = s; i < e; i++) pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i]! * gain)) * 32767), (i - s) * 2)
  const tmp = file.replace('.mp3', '.tmp.mp3')
  await new Promise<void>((ok, no) => {
    const p = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 's16le', '-ar', String(rate), '-ac', '1', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', '32k', tmp], { stdio: ['pipe', 'inherit', 'inherit'] })
    p.on('error', no)
    p.on('close', (c) => (c === 0 ? ok() : no(new Error(`ffmpeg lỗi ${c}`))))
    p.stdin.end(pcm)
  })
  renameSync(tmp, file)
}
