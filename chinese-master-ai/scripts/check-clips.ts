/**
 * Nghe lại giọng đọc đóng sẵn bằng nhận dạng tiếng nói và in ra những câu không khớp pinyin.
 *   node scripts/check-clips.ts goc hsk1
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { clipId, levenshtein, parsePinyin } from '@cma/core'
import { pinyin } from 'pinyin-pro'
import { ROOT } from './lib/content.ts'

const sherpa = createRequire(import.meta.url)('sherpa-onnx-node') as any
const M = process.env.MODEL_DIR ?? `${ROOT}/models`
const asr = new sherpa.OnlineRecognizer({ featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig: { zipformer2Ctc: { model: `${M}/asr/model.int8.onnx` }, tokens: `${M}/asr/tokens.txt`, numThreads: 2 } })
const items = new Map<string, string>()
const walk = (o: any): void => {
  if (Array.isArray(o)) o.forEach(walk)
  else if (o && typeof o === 'object') {
    if (Array.isArray(o.w) && Array.isArray(o.p)) items.set(o.w.join(''), o.p.filter(Boolean).join(' '))
    else { if (typeof o.h === 'string' && typeof o.p === 'string' && !o.a) items.set(o.h, o.p); Object.values(o).forEach(walk) }
  }
}
for (const l of process.argv.slice(2)) for (const d of ['lessons', 'words']) walk(JSON.parse(readFileSync(`${ROOT}/app/public/content/${d}/${l}.json`, 'utf8')))
let bad = 0
for (const [text, p] of items) {
  const f = `${ROOT}/app/public/audio/c/${clipId(text)}.mp3`
  if (!existsSync(f)) { bad++; console.log(`THIẾU  ${text}`); continue }
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-f', 'f32le', '-ar', '16000', '-ac', '1', 'pipe:1'])
  const samples = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length))
  const st = asr.createStream()
  st.acceptWaveform({ sampleRate: 16000, samples })
  st.acceptWaveform({ sampleRate: 16000, samples: new Float32Array(16000) })
  st.inputFinished()
  while (asr.isReady(st)) asr.decode(st)
  const heard = asr.getResult(st).text as string
  const got = pinyin(heard.replace(/[^\p{Script=Han}]/gu, ''), { type: 'array', toneType: 'none' })
  // 儿 hoá (哪儿, 一点儿) được viết liền trong pinyin nhưng máy tách thành hai âm tiết.
  const flat = (a: string[]) => a.map((x) => (x.length > 2 ? x.replace(/r$/, '') : x)).filter((x) => x !== 'er')
  const want = flat(parsePinyin(p).map((x) => x.base.replace('v', 'ü')))
  const d = levenshtein(want, flat(got))
  if (d) { bad++; console.log(`lệch ${d}/${want.length}  ${text}  →  ${heard}  (${(samples.length / 16000).toFixed(1)} giây)`) }
}
console.log(`${items.size} câu, ${bad} câu cần xem lại`)
