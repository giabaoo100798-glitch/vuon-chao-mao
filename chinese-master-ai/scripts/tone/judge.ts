/** Chấm một thư mục wav (tên tệp = câu) để so sánh chất lượng thanh điệu của các giọng đọc. */
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { pinyin } from 'pinyin-pro'
import { assess, trackPitch } from '../../packages/core/src/index.ts'
for (const dir of process.argv.slice(2)) {
  let s = 0, n = 0
  for (const f of readdirSync(dir)) {
    const text = f.replace(/\.\w+$/, '').replace(/[。？！，]/g, '')
    const b = execFileSync('ffmpeg', ['-v', 'error', '-i', `${dir}/${f}`, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], { maxBuffer: 1e8 })
    const pcm = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.byteLength & ~3)))
    const r = assess({ text, pinyin: pinyin(text), track: trackPitch(pcm, 16000), heard: null })
    for (const y of r?.syllables ?? []) { n++; if (y.heardTone === y.targetTone) s++ }
  }
  console.log(dir, 'tỉ lệ thanh khớp', (s / n).toFixed(3), 'n =', n)
}
