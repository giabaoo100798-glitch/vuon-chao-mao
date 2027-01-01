/**
 * Trích dữ liệu thô từ các nguồn mở vào content/source và app/public/audio.
 * Chỉ cần chạy lại khi muốn cập nhật nguồn; kết quả đã được lưu sẵn trong kho mã.
 *
 *   node scripts/import-sources.ts --audio <audio-cmn> --mmah <makemeahanzi> --hanviet <hanviet.csv>
 *
 *  - Audio-CMN (CC BY-SA 4.0): bản ghi giọng người bản xứ.
 *  - Make Me a Hanzi (LGPL / Arphic PL): cấu tạo chữ.
 *  - hanviet-pinyin-wordlist (MIT): âm Hán Việt.
 *  - hsk-sentences-audio (CC BY-SA 4.0, npm): câu ví dụ đã tách từ. Bản dịch tiếng Việt nằm ở content/examples.vi.txt.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { parseArgs } from 'node:util'
import { isHan, lessonFiles, lines, ROOT, wordFiles } from './lib/content.ts'

const require = createRequire(import.meta.url)
const { values: arg } = parseArgs({ options: { audio: { type: 'string' }, mmah: { type: 'string' }, hanviet: { type: 'string' } } })
const src = `${ROOT}/content/source`
mkdirSync(src, { recursive: true })

const words = [...new Set(wordFiles().flatMap((f) => lines(f).map((l) => l.split('|')[0]!)))]
const lessonText = lessonFiles().map((f) => readFileSync(f, 'utf8')).join('')
const chars = [...new Set([...words.join(''), ...lessonText].filter(isHan))].sort()

if (arg.mmah && arg.hanviet) {
  // Phồn thể của từng chữ giản thể (để tra âm Hán Việt).
  const cedict = require('cedict-json') as Array<{ traditional: string; simplified: string }>
  const trad = new Map<string, Set<string>>()
  for (const e of cedict) {
    const s = [...e.simplified]
    const t = [...e.traditional]
    if (s.length !== t.length) continue
    s.forEach((c, i) => (trad.get(c) ?? trad.set(c, new Set()).get(c)!).add(t[i]!))
  }
  const hv = new Map<string, Array<{ r: string[]; p: string }>>()
  for (const l of readFileSync(arg.hanviet, 'utf8').split(/\r?\n/).slice(1)) {
    const m = l.match(/^(.),"?\[(.*?)\]"?,(.+)$/u)
    if (!m) continue
    const r = [...m[2]!.matchAll(/'([^']+)'/g)].map((x) => x[1]!)
    ;(hv.get(m[1]!) ?? hv.set(m[1]!, []).get(m[1]!)!).push({ r, p: m[3]! })
  }
  const dict = new Map<string, any>()
  for (const l of readFileSync(`${arg.mmah}/dictionary.txt`, 'utf8').split('\n')) if (l) { const d = JSON.parse(l); dict.set(d.character, d) }
  const parts = new Set<string>()
  for (const c of chars) for (const x of dict.get(c)?.decomposition ?? '') if (isHan(x)) parts.add(x)
  const out: Record<string, unknown> = {}
  for (const c of [...new Set([...chars, ...parts])].sort()) {
    const d = dict.get(c)
    const readings: Record<string, string[]> = {}
    for (const t of new Set([c, ...(trad.get(c) ?? [])])) for (const { r, p } of hv.get(t) ?? []) (readings[p] ??= []).push(...r.filter((x) => !readings[p]!.includes(x)))
    out[c] = {
      p: d?.pinyin ?? [], ids: d?.decomposition?.includes('？') ? '' : d?.decomposition ?? '', rad: d?.radical ?? '',
      ...(d?.etymology ? { et: { t: d.etymology.type, s: d.etymology.semantic, f: d.etymology.phonetic } } : {}),
      ...(Object.keys(readings).length ? { hv: readings } : {}),
    }
  }
  writeFileSync(`${src}/chars.json`, '{\n' + Object.entries(out).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n') + '\n}\n')
  console.log(`chars.json: ${Object.keys(out).length} chữ`)
}

// Từ điển rút gọn: chỉ các từ của giáo trình.
{
  const cedict = require('cedict-json') as Array<{ simplified: string; pinyin: string; english: string[] }>
  const want = new Set(words)
  const out: Record<string, string[]> = {}
  for (const e of cedict) if (want.has(e.simplified) && !/[A-Z]/.test(e.pinyin)) (out[e.simplified] ??= []).push(e.pinyin.replace(/u:/g, 'ü'))
  writeFileSync(`${src}/readings.json`, '{\n' + Object.entries(out).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify([...new Set(v)])}`).join(',\n') + '\n}\n')
  console.log(`readings.json: ${Object.keys(out).length} từ`)
}

// Câu ví dụ: chỉ các câu đã có bản dịch tiếng Việt.
{
  const all = JSON.parse(readFileSync(`${ROOT}/node_modules/hsk-sentences-audio/data/sentences.json`, 'utf8')) as Array<{ id: string; chinese: string; tokens: Array<{ word: string; pinyin: string }> }>
  const file = `${ROOT}/content/examples.vi.txt`
  const ids = new Set(existsSync(file) ? lines(file).map((l) => l.split('|')[0]) : [])
  const out = all.filter((s) => ids.has(s.id)).map((s) => JSON.stringify({ id: s.id, zh: s.chinese, t: s.tokens.map((t) => [t.word, t.pinyin]) }))
  writeFileSync(`${src}/examples.json`, `[\n${out.join(',\n')}\n]\n`)
  console.log(`examples.json: ${out.length} câu`)
}

if (arg.audio) {
  const dir = `${ROOT}/app/public/audio`
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(`${dir}/w`, { recursive: true })
  mkdirSync(`${dir}/s`, { recursive: true })
  const hex = (w: string) => [...w].map((c) => c.codePointAt(0)!.toString(16)).join('-')
  let n = 0
  // Từ một chữ dùng bản ghi âm tiết (đúng thanh điệu mong muốn) nên không lấy ở đây.
  for (const w of words) if ([...w].length > 1 && existsSync(`${arg.audio}/24k-abr/hsk/cmn-${w}.mp3`)) { copyFileSync(`${arg.audio}/24k-abr/hsk/cmn-${w}.mp3`, `${dir}/w/${hex(w)}.mp3`); n++ }
  let s = 0
  for (const f of readdirSync(`${arg.audio}/24k-abr/syllabs`)) {
    const m = f.match(/^cmn-([a-zü:]+[1-5])\.mp3$/)
    if (m) { copyFileSync(`${arg.audio}/24k-abr/syllabs/${f}`, `${dir}/s/${m[1]!.replace(/u:|ü/, 'v')}.mp3`); s++ }
  }
  console.log(`audio: ${n}/${words.length} từ, ${s} âm tiết`)
}
