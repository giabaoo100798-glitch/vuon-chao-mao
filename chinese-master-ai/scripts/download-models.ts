/**
 * Tải mô hình giọng nói (Apache-2.0) về thư mục models/ của máy chủ, khoảng 600 MB.
 * Phiên bản được cố định và kiểm tra mã băm; tệp đã có và đúng thì bỏ qua.
 *
 *   npm run models
 *   npm run models -- --phone   (bộ giọng nói của điện thoại, chỉ cần khi chạy kiểm thử)
 */
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const phone = process.argv.includes('--phone')
const dir = resolve(process.env.MODEL_DIR ?? resolve(import.meta.dirname, '../models'), phone ? 'phone' : '.')
const ASR = 'csukuangfj/sherpa-onnx-streaming-zipformer-ctc-zh-int8-2025-06-30/resolve/3717d18b4a5ed7f0988942e50aa17ec92a44af06'
const TTS = 'csukuangfj/kokoro-multi-lang-v1_1/resolve/ab6064781289267ddf04cba00aeb701911449da0'
const FILES: Array<[repo: string, to: string, sha256: string]> = [
  [ASR, 'asr/model.int8.onnx', '24ffdc19ba9aaed5a6a9beaede1e087745217d82425cf4041bca0c696661801e'],
  [ASR, 'asr/tokens.txt', '6193c7ea1c96d0d9a1e9652789b40d13a8a913b434a5451e93158f5a09fd6652'],
  [TTS, 'tts/date-zh.fst', 'eb8aa079ae3cb81d8f4404992f39d61a0cb990947512b5b8d1e54d1f6980e718'],
  [TTS, 'tts/lexicon-us-en.txt', '7daaab53a181be9885b853a8582bf1838186317e5dadacbcef9c426d6fa0da14'],
  [TTS, 'tts/lexicon-zh.txt', 'b8a5355d282c26b2e6b739c79dcf9a899f92abd7af3361f4039684b384da9486'],
  [TTS, 'tts/model.onnx', '99db0bc8fd0c5033d249fe922db16768b71b4a6b26cfd93d206fbf66c76efb5f'],
  [TTS, 'tts/number-zh.fst', '743f402181fcfebf76cc2f0546b71fa26476e626fbe4e460fb7b4c3a7a8bd5bd'],
  [TTS, 'tts/phone-zh.fst', '1ac2b6fa56b1442320c4de7db08353bab8963a2b57f365eebcdd3a2d3562f8d7'],
  [TTS, 'tts/tokens.txt', '931ab2df2400cd65d580a22402024c2347ced8ae9ea300e545144b1aacc48e14'],
  [TTS, 'tts/voices.bin', 'e64a5a581d8c2a350d848f51c3121657cd83aa07ed6109172177345874a7244c'],
]

async function hash(f: string): Promise<string> {
  const h = createHash('sha256')
  for await (const c of createReadStream(f)) h.update(c as Buffer)
  return h.digest('hex')
}

type Item = { url: string; to: string; ok: (file: string) => Promise<boolean> }
const items: Item[] = []
if (phone) {
  // Cùng danh sách với ứng dụng: mỗi đoạn 8 MB một mã băm.
  const list = JSON.parse(readFileSync(resolve(import.meta.dirname, '../app/src/lib/voice/files.json'), 'utf8')) as Record<string, Array<{ name: string; url: string; size: number; sha256: string[] }>>
  for (const [g, files] of Object.entries(list)) for (const f of files) {
    items.push({
      url: f.url, to: `${g}/${f.name}`,
      ok: async (file) => {
        let i = 0
        if (statSync(file).size !== f.size) return false
        for await (const c of createReadStream(file, { highWaterMark: 8 << 20 })) if (createHash('sha256').update(c as Buffer).digest('hex') !== f.sha256[i++]) return false
        return i === f.sha256.length
      },
    })
  }
} else for (const [repo, to, sha] of FILES) items.push({ url: `https://huggingface.co/${repo}/${to.split('/')[1]}`, to, ok: async (file) => (await hash(file)) === sha })

for (const { url, to, ok } of items) {
  const file = join(dir, to)
  if (existsSync(file) && (await ok(file))) { console.log(`✓ ${to}`); continue }
  mkdirSync(dirname(file), { recursive: true })
  const r = await fetch(url)
  if (!r.ok || !r.body) throw new Error(`Không tải được ${url}: HTTP ${r.status}`)
  const total = Number(r.headers.get('content-length')) || 0
  let got = 0
  let shown = 0
  const count = new Transform({
    transform(c: Buffer, _, done) {
      got += c.length
      if (process.stdout.isTTY && Date.now() - shown > 300) { shown = Date.now(); process.stdout.write(`\r↓ ${to} ${(got / 1e6).toFixed(0)}${total ? ` / ${(total / 1e6).toFixed(0)}` : ''} MB`) }
      done(null, c)
    },
  })
  await pipeline(Readable.fromWeb(r.body as import('node:stream/web').ReadableStream), count, createWriteStream(`${file}.tmp`))
  if (!(await ok(`${file}.tmp`))) { rmSync(`${file}.tmp`); throw new Error(`Tệp ${to} không khớp mã băm, hãy chạy lại.`) }
  renameSync(`${file}.tmp`, file)
  console.log(`\r✓ ${to} (${(got / 1e6).toFixed(1)} MB)`)
}
console.log(`Xong. Mô hình nằm ở ${dir}`)
