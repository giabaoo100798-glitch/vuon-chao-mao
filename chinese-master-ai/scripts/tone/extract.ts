/**
 * Trích đặc trưng thanh điệu từ bản ghi có nhãn để huấn luyện bộ chấm thanh điệu.
 *   node scripts/tone/extract.ts <thư mục audio-cmn> <out.jsonl>
 * Nguồn: Audio-CMN (người bản xứ: Chen Wang, Yue Tan – CC BY-SA 4.0).
 * Không dùng giọng tổng hợp: đo thực tế cho thấy TTS đọc sai đường nét thanh 1 ở từ ngắn.
 */
import { execFile } from 'node:child_process'
import { readdirSync, writeFileSync } from 'node:fs'
import { promisify } from 'node:util'
import { pinyin } from 'pinyin-pro'
import { createRequire } from 'node:module'
import { applySandhi, parsePinyin } from '../../packages/core/src/pinyin.ts'
import { medianSemitone, trackPitch } from '../../packages/core/src/pitch.ts'
import { contour, segmentSyllables, toneFeatures } from '../../packages/core/src/tone.ts'

const run = promisify(execFile)
const [cmn, out] = process.argv.slice(2) as [string, string]
const cedict = createRequire(import.meta.url)('cedict-json') as Array<{ simplified: string; pinyin: string }>
const readings = new Map<string, Set<string>>()
for (const e of cedict) (readings.get(e.simplified) ?? readings.set(e.simplified, new Set()).get(e.simplified)!).add(e.pinyin.toLowerCase())

interface Job { file: string; speaker: string; text: string; py: string }
const jobs: Job[] = []
for (const f of readdirSync(`${cmn}/64k/syllabs`)) {
  const m = /^cmn-([a-zü:]+)([1-4])\.mp3$/.exec(f)
  if (m) jobs.push({ file: `${cmn}/64k/syllabs/${f}`, speaker: 'chen', text: '', py: m[1] + m[2]! })
}
// Chỉ dùng từ có đúng một cách đọc để nhãn chắc chắn đúng.
const wordPy = (w: string) => {
  const r = readings.get(w)
  return r?.size === 1 ? pinyin(w, { toneType: 'num' }).replaceAll('0', '5') : null
}
readdirSync(`${cmn}/64k/hsk`).forEach((f, i) => {
  const w = /^cmn-([\u4e00-\u9fff]{1,4})\.mp3$/.exec(f)?.[1]
  const py = w && i % 4 === 0 ? wordPy(w) : null
  if (w && py) jobs.push({ file: `${cmn}/64k/hsk/${f}`, speaker: 'yue', text: w, py })
})

const rows: string[] = []
let skipped = 0
async function work() {
  for (let j = jobs.pop(); j; j = jobs.pop()) {
    const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', j.file, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], { encoding: 'buffer', maxBuffer: 1e8 })
    const pcm = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + (stdout.byteLength & ~3)))
    const syl = parsePinyin(j.py)
    const tones = applySandhi(syl.map((s) => s.tone), [...j.text])
    const t = trackPitch(pcm, 16000)
    const segs = segmentSyllables(t, syl.length)
    const reg = medianSemitone(t)
    if (!segs || reg == null) { skipped++; continue }
    const cs = segs.map((s) => contour(t, s))
    const feats = segs.map((_, i) => toneFeatures(t, segs, cs, i, 0))
    rows.push(JSON.stringify({ s: j.speaker, t: j.text || j.py, tones, reg, c: cs.map((c) => c && c.map((v) => +v.toFixed(2))), f: feats.map((f) => f && f.map((v) => +v.toFixed(4))) }))
  }
}
await Promise.all(Array.from({ length: 4 }, work))
writeFileSync(out, rows.join('\n'))
console.log('utterances', rows.length, 'skipped', skipped)
