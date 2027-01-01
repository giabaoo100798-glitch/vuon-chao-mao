/**
 * Trích đặc trưng thanh điệu từ câu đọc tự nhiên của nhiều người (Google FLEURS cmn_hans_cn, CC BY 4.0).
 *   node scripts/tone/extract-sentences.ts <thư mục fleurs> <out.jsonl> [--part i/n]
 * Thư mục cần có test.tsv, dev.tsv và x/test/*.wav, x/dev/*.wav. Chỉ giữ câu mà bộ nhận
 * dạng nghe đúng 100%, nên mốc thời gian từng chữ đáng tin cậy.
 */
import { execFile } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { promisify } from 'node:util'
import { pinyin } from 'pinyin-pro'
import { config } from '../../server/src/config.ts'
import { makeSpeech } from '../../server/src/speech/service.ts'
import { applySandhi, contour, medianSemitone, parsePinyin, segmentSyllables, toneFeatures, trackPitch } from '../../packages/core/src/index.ts'

const run = promisify(execFile)
const [dir, out, , part = '0/1'] = process.argv.slice(2) as [string, string, string?, string?]
const [pi, pn] = part.split('/').map(Number) as [number, number]
const speech = makeSpeech(config)
const rows = ['test', 'dev'].flatMap((d) => existsSync(`${dir}/${d}.tsv`)
  ? readFileSync(`${dir}/${d}.tsv`, 'utf8').trim().split('\n').map((l) => l.split('\t')).map((r) => ({ file: `${dir}/x/${d}/${r[1]}`, text: r[3]!.replace(/ /g, '') })) : [])
  .filter((r) => /^\p{Script=Han}+$/u.test(r.text) && r.text.length <= 34)
  .filter((_, i) => i % pn === pi)

const lines: string[] = []
for (const r of rows) {
  const { stdout: b } = await run('ffmpeg', ['-v', 'error', '-i', r.file, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], { encoding: 'buffer', maxBuffer: 1e8 })
  const pcm = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.byteLength & ~3)))
  const h = await speech.transcribe(pcm, 16000)
  if (h.chars.join('') !== r.text) continue
  const t = trackPitch(pcm, 16000)
  const tones = applySandhi(parsePinyin(pinyin(r.text)).map((s) => s.tone), [...r.text])
  const segs = segmentSyllables(t, tones.length, h.times)
  const reg = medianSemitone(t)
  if (!segs || reg == null || h.times.length !== tones.length) continue
  const cs = segs.map((s) => contour(t, s))
  lines.push(JSON.stringify({ s: `câu:${r.text}`, t: r.text, tones, reg, f: segs.map((_, i) => toneFeatures(t, segs, cs, i, 0)?.map((v) => +v.toFixed(4)) ?? null) }))
}
writeFileSync(out, lines.join('\n') + '\n')
console.log('câu dùng được', lines.length, '/', rows.length)
await speech.stop()
