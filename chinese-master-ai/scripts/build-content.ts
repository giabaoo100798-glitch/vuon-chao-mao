/**
 * Dựng dữ liệu học từ content/ → app/public/content.
 * Dừng với lỗi nếu có bất kỳ từ nào thiếu nghĩa, pinyin, ví dụ hoặc gợi ý ghi nhớ.
 *   node scripts/build-content.ts [--allow-missing]
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { pinyin as pinyinPro } from 'pinyin-pro'
import { markTone, parsePinyin, parseSyllable } from '../packages/core/src/pinyin.ts'
import { isFree, isPunct, type CharInfo, type Lesson, type LevelId, type LevelInfo, type Radical, type Sentence, type Word } from '../packages/core/src/types.ts'
import { isHan, lessonFiles, lines, ROOT } from './lib/content.ts'

const OUT = `${ROOT}/app/public/content`
const allowMissing = process.argv.includes('--allow-missing')
const problems: string[] = []
const warn = (m: string) => { problems.push(m) }
const json = <T>(f: string): T => JSON.parse(readFileSync(`${ROOT}/content/source/${f}`, 'utf8'))

const LEVELS: Array<{ id: LevelId; name: string; desc: string; file: string }> = [
  { id: 'goc', name: 'Mất gốc', desc: 'Pinyin, 4 thanh điệu, nét chữ và những câu đầu tiên', file: '0-goc' },
  { id: 'hsk1', name: 'HSK 1', desc: 'Giới thiệu bản thân, gia đình, mua sắm, giờ giấc', file: '1-hsk1' },
  { id: 'hsk2', name: 'HSK 2', desc: 'Sinh hoạt hằng ngày, đi lại, sức khoẻ, so sánh', file: '2-hsk2' },
  { id: 'hsk3', name: 'HSK 3', desc: 'Kể chuyện, công việc, câu chữ 把 và 被', file: '3-hsk3' },
  { id: 'hsk4', name: 'HSK 4', desc: 'Phỏng vấn, thuê nhà, bày tỏ ý kiến, liên từ phức', file: '4-hsk4' },
  { id: 'hsk5', name: 'HSK 5', desc: 'Thương mại, công nghệ, tranh luận, văn viết', file: '5-hsk5' },
  { id: 'hsk6', name: 'HSK 6', desc: 'Kinh tế, khoa học, thành ngữ, viết tóm tắt', file: '6-hsk6' },
  { id: 'xuong', name: 'Tiếng Trung công xưởng', desc: 'CNC, khuôn, đồ gá, điện cực, báo cáo, an toàn, công tác', file: '7-xuong' },
]

// ───── 1. Nghĩa và cách đọc ─────
interface Entry { h: string; vi: string; level: LevelId; p?: string; ex?: Sentence }
const entries = new Map<string, Entry>()
const overrides = new Map(lines(`${ROOT}/content/overrides.txt`).map((l) => { const [h, p, vi] = l.split('|'); return [h!.trim(), { p: p!.trim(), vi: vi?.trim() }] }))
const readings = json<Record<string, string[]>>('readings.json')

/** "xue2 xiao4" → ["xué","xiào"]; 5 = thanh nhẹ. */
const marked = (num: string) => num.split(/\s+/).filter((s) => s !== '·' && s !== ',').map((s) => { const m = s.toLowerCase().match(/^([a-zü]+)([1-5])$/); return m ? markTone(m[1]!, Number(m[2]) as 1 | 2 | 3 | 4 | 5) : s })
const pro = (s: string) => pinyinPro(s, { type: 'array', toneSandhi: false }) as string[]
const bare = (p: string) => parseSyllable(p)?.base ?? p
const hanCount = (w: string) => [...w].filter(isHan).length

/** "diǎn r" → "diǎnr": âm uốn lưỡi viết liền. */
const erhua = (p: string) => p.replace(/ r$/, 'r')

function readingOf(h: string): string {
  const o = overrides.get(h)
  if (o) return o.p
  const guess = pro(h)
  const cands = (readings[h] ?? []).map(marked).filter((c) => c.length === [...h].length)
  if (cands.length === 1) return erhua(cands[0]!.join(' '))
  if (cands.length > 1) {
    // Nhiều cách đọc: lấy cách khớp nhất với bộ đoán theo ngữ cảnh; ưu tiên thanh nhẹ của từ điển.
    const fit = (c: string[]) => c.reduce((n, s, i) => n + (s === guess[i] ? 2 : bare(s) === bare(guess[i]!) ? 1 : 0), 0)
    return erhua(cands.sort((a, b) => fit(b) - fit(a))[0]!.join(' '))
  }
  // 儿 hoá cuối từ và các từ không có trong từ điển.
  return guess.map((s, i) => (i > 0 && [...h][i] === '儿' && i === [...h].length - 1 && s === 'ér' ? 'er' : s)).join(' ')
}


/** Các chữ chức năng đứng một mình trong câu: cách đọc phụ thuộc ngữ pháp, không nên đoán. */
const PARTICLE: Record<string, string> = { 的: 'de', 地: 'de', 着: 'zhe', 得: 'de', 吗: 'ma', 呢: 'ne', 吧: 'ba', 嘛: 'ma', 都: 'dōu', 还: 'hái', 为: 'wèi', 和: 'hé', 只: 'zhǐ', 没: 'méi', 教: 'jiāo', 要: 'yào', 长: 'cháng', 好: 'hǎo', 倒: 'dào', 把: 'bǎ', 种: 'zhǒng' }
const MEASURE = /^[一二两三四五六七八九十几半这那哪每\d]+$/

/** Câu tự soạn: "我 是 老师 。" – có thể ép cách đọc bằng 字{pīn yīn}. */
function sentence(zh: string, vi: string, where: string): Sentence {
  const raw = zh.trim().split(/\s+(?![^{]*\})/)
  const w: string[] = []
  const force: Array<string | undefined> = []
  for (const t of raw) { const m = t.match(/^([^{]+)(?:\{(.+)\})?$/); if (!m) { warn(`${where}: từ hỏng "${t}"`); continue } w.push(m[1]!); force.push(m[2]) }
  const guess = pro(w.join(''))
  let k = 0
  const p = w.map((t, i) => {
    const cs = [...t]
    const g = guess.slice(k, k + cs.length)
    k += cs.length
    if (!cs.some(isHan)) return ''
    if (force[i]) return force[i]!
    if (cs.length > 1 && entries.has(t)) return readingOf(t)
    if (cs.length === 1) {
      const prev = w[i - 1] ?? ''
      if (t === '了') return (prev === '不' || prev === '得') && i > 1 ? 'liǎo' : 'le'
      if (t === '只' && MEASURE.test(prev)) return 'zhī'
      if (PARTICLE[t]) return PARTICLE[t]!
    }
    return cs.map((c, j) => (isHan(c) ? g[j]! : '')).filter(Boolean).join(' ')
  })
  const s: Sentence = { w, p, vi: vi.trim(), src: 'cma' }
  checkSentence(s, where)
  return s
}

function checkSentence(s: Sentence, where: string): void {
  if (!s.vi) warn(`${where}: thiếu bản dịch "${s.w.join('')}"`)
  s.w.forEach((t, i) => {
    const n = hanCount(t)
    const syl = parsePinyin(s.p[i]!)
    const erhua = /儿/.test(t) ? 1 : 0
    if (n && syl.length !== n && syl.length !== n - erhua) warn(`${where}: "${t}" có ${n} chữ nhưng pinyin "${s.p[i]}" có ${syl.length} âm`)
    if (!n && !isPunct(t) && !/^[\dA-Za-z%.]+$/.test(t)) warn(`${where}: ký tự lạ "${t}"`)
  })
}

/** Từ ngoài danh sách HSK: cấp lấy theo bài đầu tiên dùng đến. */
const floating = new Set<string>()
const own = new Map<string, Sentence[]>()
const addOwn = (h: string, s: Sentence) => { (own.get(h) ?? own.set(h, []).get(h)!).push(s) }
{
  const pending: Array<[string, string, string]> = []
  for (const [level, file] of [...LEVELS.filter((l) => l.id.startsWith('hsk')).map((l) => [l.id, l.id] as const), ['xuong', 'xuong'] as const, ['goc', 'khac'] as const, ['goc', 'trong-bai'] as const]) {
    for (const l of lines(`${ROOT}/content/words/${file}.txt`)) {
      const [h, vi, exZh, exVi, p] = l.split('|').map((x) => x.trim())
      if (!h || !vi) { warn(`${file}: dòng hỏng "${l}"`); continue }
      if (!entries.has(h)) entries.set(h, { h, vi: overrides.get(h)?.vi || vi, level })
      if (level === 'goc') floating.add(h)
      if (p) overrides.set(h, { p, vi: undefined })
      if (exZh) pending.push([h, exZh, exVi ?? ''])
    }
  }
  // Câu ví dụ bổ sung cho các từ không xuất hiện trong nguồn câu nào.
  const extra = `${ROOT}/content/examples.own.txt`
  if (existsSync(extra)) for (const l of lines(extra)) { const [h, zh, vi] = l.split('|').map((x) => x.trim()); pending.push([h!, zh!, vi ?? '']) }
  for (const [h, zh, vi] of pending) {
    const s = sentence(zh, vi, `ví dụ của ${h}`)
    if (!s.w.join('').includes(h)) warn(`ví dụ của ${h} không chứa từ đó: ${zh}`)
    addOwn(h, s)
  }
}
for (const h of overrides.keys()) if (!entries.has(h)) warn(`overrides: "${h}" không có trong danh sách từ`)

// ───── 2. Bài học ─────
const lessons = new Map<LevelId, Lesson[]>()
const bySentenceWord = new Map<string, Sentence[]>()
const index = (s: Sentence) => { for (const t of new Set(s.w)) if (entries.has(t)) (bySentenceWord.get(t) ?? bySentenceWord.set(t, []).get(t)!).push(s) }

for (const file of lessonFiles()) {
  const level = LEVELS.find((l) => l.file === basename(file, '.txt'))!.id
  const list: Lesson[] = []
  let cur: Lesson | undefined
  for (const [n, l] of readFileSync(file, 'utf8').split(/\r?\n/).entries()) {
    const where = `${basename(file)}:${n + 1}`
    if (!l.trim()) continue
    const body = l.slice(2).trim()
    if (l.startsWith('# ')) {
      const [id, title, zh] = body.split('|').map((x) => x.trim())
      cur = { id: id!, level, title: title!, zh: zh!, goals: [], words: [], grammar: [], dialogue: null }
      if (!title || !zh || list.some((x) => x.id === id)) warn(`${where}: tiêu đề bài hỏng`)
      list.push(cur)
    } else if (!cur) warn(`${where}: nội dung nằm ngoài bài`)
    else if (l.startsWith('> ')) cur.goals = body.split(';').map((x) => x.trim())
    else if (l.startsWith('= ')) {
      cur.words = [...new Set(body.split(/\s+/))]
      for (const h of cur.words) if (!entries.has(h)) warn(`${where}: từ "${h}" chưa có nghĩa`)
    } else if (l.startsWith('% ')) {
      const [label, note, items] = body.split('::').map((x) => x.trim())
      for (const s of items!.split(/\s+/)) if (!parseSyllable(s)) warn(`${where}: âm tiết hỏng "${s}"`)
      ;(cur.sounds ??= []).push({ label: label!, note: note!, items: items!.split(/\s+/) })
    } else if (l.startsWith('* ')) {
      const k = body.indexOf('::')
      if (k < 0) warn(`${where}: mục ngữ pháp thiếu "::"`)
      cur.grammar.push({ title: body.slice(0, k).trim(), body: body.slice(k + 2).trim(), ex: [] })
    } else if (l.startsWith('+ ')) {
      const [zh, vi] = body.split('|')
      const g = cur.grammar.at(-1)
      if (!g) warn(`${where}: câu ví dụ không thuộc mục ngữ pháp nào`)
      else { const s = sentence(zh!, vi ?? '', where); g.ex.push(s); index(s) }
    } else if (l.startsWith('~ ')) cur.dialogue = { scene: body, lines: [] }
    else {
      const m = l.match(/^([^:|]+): (.+?)\|(.+)$/)
      if (!m || !cur.dialogue) { warn(`${where}: dòng không hiểu được "${l}"`); continue }
      const s = sentence(m[2]!, m[3]!, where)
      cur.dialogue.lines.push({ who: m[1]!.trim(), s })
      index(s)
    }
  }
  for (const l of list) if (!l.goals.length || !l.words.length || !l.grammar.length) warn(`${l.id}: thiếu mục tiêu, từ vựng hoặc ngữ pháp`)
  lessons.set(level, list)
}

/** Những từ đã dạy tính tới lúc gặp mỗi từ lần đầu, để chọn câu ví dụ vừa sức. */
const taughtAt = new Map<string, Set<string>>()
{
  let path = new Set<string>()
  for (const { id } of LEVELS) {
    if (id === 'xuong') path = new Set(['goc', 'hsk1'].flatMap((x) => lessons.get(x as LevelId)!.flatMap((l) => [...l.words, ...l.extra!])))
    for (const l of lessons.get(id) ?? []) {
      for (const h of l.words) path.add(h)
      const used = [...l.grammar.flatMap((g) => g.ex), ...(l.dialogue?.lines.map((x) => x.s) ?? [])].flatMap((s) => s.w)
      l.extra = [...new Set(used)].filter((h) => !path.has(h) && entries.has(h))
      for (const h of used) if (!entries.has(h) && !isFree(h)) warn(`${l.id}: câu có từ "${h}" chưa có nghĩa, hãy thêm vào content/words/trong-bai.txt`)
      for (const h of l.extra) path.add(h)
      const now = new Set(path)
      for (const h of [...l.words, ...l.extra]) {
        if (!taughtAt.has(h)) taughtAt.set(h, now)
        if (floating.delete(h)) entries.get(h)!.level = id
      }
    }
  }
  for (const h of floating) warn(`"${h}" không có trong bài học nào`)
}

// ───── 3. Câu ví dụ từ hsk-sentences-audio, bản dịch tiếng Việt của dự án ─────
{
  const f = `${ROOT}/content/examples.vi.txt`
  if (existsSync(f)) {
    const src = new Map(json<Array<{ id: string; zh: string; t: Array<[string, string]> }>>('examples.json').map((s) => [s.id, s]))
    for (const l of lines(f)) {
      const k = l.indexOf('|')
      const s = src.get(l.slice(0, k))
      if (!s) { warn(`examples.vi: ${l.slice(0, k)} chưa có trong source/examples.json – chạy import-sources`); continue }
      // Chèn lại dấu câu vào giữa các từ.
      const w: string[] = []
      const p: string[] = []
      let pos = 0
      let ok = true
      for (const [t, py] of s.t) {
        const at = s.zh.indexOf(t, pos)
        if (at < 0) { ok = false; break }
        for (const c of s.zh.slice(pos, at)) { w.push(c); p.push('') }
        w.push(t); p.push([...t].some(isHan) ? py : '')
        pos = at + t.length
      }
      for (const c of s.zh.slice(pos)) { w.push(c); p.push('') }
      if (!ok) { warn(`examples.vi: ${s.id} tách từ không khớp`); continue }
      const sent: Sentence = { w, p, vi: l.slice(k + 1).trim(), src: 'hsa' }
      checkSentence(sent, s.id)
      index(sent)
    }
  }
}

// ───── 4. Chữ Hán, bộ thủ ─────
const rawChars = json<Record<string, { p: string[]; ids: string; rad: string; et?: { t: string; s?: string; f?: string }; hv?: Record<string, string[]> }>>('chars.json')
const radicals: Radical[] = lines(`${ROOT}/content/radicals.txt`).map((l) => { const [n, c, forms, name, vi, strokes] = l.split('|'); return { n: Number(n), c: c!, name: name!, vi: vi!, strokes: Number(strokes), ...(forms ? { forms } : {}) } })
const radOf = new Map<string, Radical>()
for (const r of radicals) for (const f of [r.c, ...(r.forms?.split(' ') ?? [])]) if (!radOf.has(f)) radOf.set(f, r)
const first = (vi: string) => vi.replace(/\([^)]*\)/g, '').split(/[;,]/)[0]!.trim()

/** Âm Hán Việt của một chữ theo đúng cách đọc trong từ. */
function hanViet(c: string, py?: string): string | undefined {
  const hv = rawChars[c]?.hv
  if (!hv) return undefined
  const s = py ? parseSyllable(py) : undefined
  if (s) {
    const key = s.base.replace('ü', 'v')
    const norm = (k: string) => k.replace(/u:|ü/, 'v')
    const exact = Object.entries(hv).find(([k]) => norm(k) === `${key}${s.tone}`)
    if (exact) return exact[1][0]
    if (hv['*']) return hv['*'][0]
    const near = Object.entries(hv).find(([k]) => norm(k).replace(/\d/, '') === key)
    if (near) return near[1][0]
  }
  return hv['*']?.[0] ?? Object.values(hv)[0]?.[0]
}
const charVi = (c: string) => { const e = entries.get(c); return e && !/^\(/.test(e.vi) ? first(e.vi) : undefined }
const describe = (c: string) => {
  const r = radOf.get(c)
  const hv = hanViet(c)
  const vi = charVi(c) === hv ? undefined : charVi(c)
  if (r && !vi) return `${c} (bộ ${r.name} – ${r.vi})`
  return `${c} (${[hv, vi].filter(Boolean).join(' – ') || rawChars[c]?.p[0] || 'bộ phận chữ'})`
}

const used = new Set<string>()
for (const h of entries.keys()) for (const c of h) if (isHan(c)) used.add(c)
const chars: Record<string, CharInfo> = {}
for (const c of [...used].sort()) {
  const r = rawChars[c]
  const file = `${ROOT}/node_modules/hanzi-writer-data/${c}.json`
  if (!r || !existsSync(file)) { warn(`chữ ${c}: thiếu dữ liệu nét hoặc cấu tạo`); continue }
  const strokes = (JSON.parse(readFileSync(file, 'utf8')) as { strokes: string[] }).strokes.length
  const leaf = [...new Set([...r.ids].filter((x) => isHan(x) && x !== c))]
  const parts = leaf.map((x) => ({ c: x, vi: charVi(x) ?? radOf.get(x)?.vi, role: x === r.et?.f ? 'am' as const : x === r.et?.s ? 'nghia' as const : undefined }))
  const p = entries.has(c) ? [readingOf(c), ...r.p] : r.p
  chars[c] = { c, p: [...new Set(p)].slice(0, 4), hv: hanViet(c, p[0]), vi: charVi(c), radical: r.rad, strokes, ids: r.ids, parts, type: r.et?.t as CharInfo['type'] }
}

function structure(c: string): string {
  const r = rawChars[c]
  if (!r) return ''
  const et = r.et
  const rad = radOf.get(r.rad)
  const radText = rad ? `bộ ${r.rad} (${rad.name} – ${rad.vi})` : ''
  if (et?.t === 'pictophonetic' && et.s && et.f) {
    const s = radOf.get(et.s)
    return `Chữ hình thanh: ${s ? `bộ ${et.s} (${s.name} – ${s.vi})` : describe(et.s)} gợi NGHĨA, ${et.f}${rawChars[et.f]?.p[0] ? ` (đọc ${rawChars[et.f]!.p[0]})` : ''} gợi ÂM.`
  }
  const leaf = [...new Set([...r.ids].filter((x) => isHan(x) && x !== c))]
  if (et?.t === 'pictographic' && !leaf.length) return `Chữ tượng hình, vẽ lại hình dáng sự vật${radText ? `; thuộc ${radText}` : ''}.`
  if (leaf.length > 1) return `Ghép từ ${leaf.map(describe).join(' + ')}.`
  return radText ? `Thuộc ${radText}, ${chars[c]?.strokes ?? '?'} nét.` : ''
}

// ───── 5. Gợi ý ghi nhớ và ghép thành từ hoàn chỉnh ─────
const falseFriends = new Map(lines(`${ROOT}/content/false-friends.txt`).map((l) => { const [h, note] = l.split('|'); return [h!, note!] }))
for (const h of falseFriends.keys()) if (!entries.has(h)) warn(`false-friends: "${h}" không có trong danh sách từ`)
const norm = (s: string) => s.toLowerCase().replace(/uỷ/g, 'ủy').replace(/oà/g, 'òa').replace(/oá/g, 'óa').replace(/oả/g, 'ỏa').replace(/uý/g, 'úy').replace(/uỳ/g, 'ùy').replace(/y\b/g, 'i').trim()

function build(e: Entry): Word {
  const p = readingOf(e.h)
  const cs = [...e.h].filter(isHan)
  const syl = parsePinyin(p)
  if (syl.length !== cs.length && !(e.h.endsWith('儿') && syl.length === cs.length - 1)) warn(`${e.h}: pinyin "${p}" không khớp số chữ`)
  const hvs = cs.map((c, i) => hanViet(c, p.split(' ')[i]))
  const hv = hvs.every(Boolean) ? hvs.join(' ') : undefined
  const mem: string[] = []
  const glosses = e.vi.replace(/\([^)]*\)/g, '').split(/[;,]/).map(norm)
  const ff = falseFriends.get(e.h)
  if (hv && glosses.includes(norm(hv))) mem.push(`Từ Hán Việt “${hv}”: nghĩa giống tiếng Việt, chỉ cần nhớ cách đọc ${p}.`)
  else if (hv) mem.push(`Âm Hán Việt: “${hv}”.`)
  if (ff) mem.push(`⚠ ${ff}`)
  if (cs.length === 1) mem.push(structure(cs[0]!))
  else {
    const uniq = [...new Set(cs)]
    // Chỉ dùng nghĩa của chữ khi nó đọc giống như lúc đứng một mình (行 trong 银行 không phải “được”).
    const known = uniq.map((c) => { const v = charVi(c); return v && bare(readingOf(c)) === syl[cs.indexOf(c)]?.base ? `${c} = ${v}` : undefined })
    if (uniq.length === 1) mem.push(`Lặp lại chữ ${uniq[0]}. ${structure(uniq[0]!)}`)
    else if (known.filter(Boolean).length >= 2) mem.push(`Ghép nghĩa: ${known.filter(Boolean).join(', ')}.`)
    // Chữ khó nhất (nhiều nét nhất) được giải thích cấu tạo.
    const hard = uniq.filter((c) => structure(c)).sort((a, b) => (chars[b]?.strokes ?? 0) - (chars[a]?.strokes ?? 0))[0]
    if (hard && uniq.length > 1) mem.push(`${hard}: ${structure(hard)}`)
  }
  const seen = new Set<string>()
  const at = taughtAt.get(e.h)
  const strange = (s: Sentence) => (at ? s.w.filter((w) => !at.has(w) && !isFree(w)).length : 0)
  const ex = [...(own.get(e.h) ?? []), ...(bySentenceWord.get(e.h) ?? [])].filter((s) => { const k = s.w.join(''); if (seen.has(k)) return false; seen.add(k); return true })
    .sort((a, b) => strange(a) - strange(b) || score(a) - score(b))
    // Người mới chỉ xem câu đọc được hết; từ ở cấp cao hơn thì giữ thêm một câu khó.
    .filter((s, i) => i === 0 || !at || at.size > 320 || strange(s) === 0).slice(0, 2)
  const a = audioOf(e.h, p)
  const w: Word = { h: e.h, p, vi: e.vi, level: e.level, ex, mem: mem.filter(Boolean).join(' ') }
  if (hv) w.hv = hv
  if (a) w.a = a
  if (!w.mem) warn(`${e.h}: thiếu gợi ý ghi nhớ`)
  if (!ex.length) noExample.push(e.h)
  return w
}
/** Câu dài vừa phải (6–14 chữ) minh hoạ tốt nhất. */
const score = (s: Sentence) => { const n = s.w.join('').length; return Math.max(0, 6 - n) * 2 + Math.max(0, n - 14) }
const hex = (w: string) => [...w].map((c) => c.codePointAt(0)!.toString(16)).join('-')
function audioOf(h: string, p: string): string | undefined {
  const syl = parsePinyin(p)
  const f = [...h].length === 1 && syl[0] ? `s/${syl[0].base.replace('ü', 'v')}${syl[0].tone}` : `w/${hex(h)}`
  return existsSync(`${ROOT}/app/public/audio/${f}.mp3`) ? f : undefined
}
const noExample: string[] = []
const built = new Map([...entries.values()].map((e) => [e.h, build(e)]))

// ───── 6. Xuất ─────
if (noExample.length) warn(`${noExample.length} từ chưa có câu ví dụ: ${noExample.slice(0, 40).join(' ')}${noExample.length > 40 ? ' …' : ''}`)
rmSync(OUT, { recursive: true, force: true })
for (const d of ['lessons', 'words', 'strokes']) mkdirSync(`${OUT}/${d}`, { recursive: true })
const files = new Map<string, string>()
const emit = (f: string, data: unknown) => files.set(f, JSON.stringify(data))

const inLesson = new Set([...lessons.values()].flat().flatMap((l) => [...l.words, ...(l.extra ?? [])]))
const PACK = 20
const info: LevelInfo[] = LEVELS.map((L) => {
  const ls = lessons.get(L.id) ?? []
  const all = [...built.values()].filter((w) => w.level === L.id)
  const rest = all.filter((w) => !inLesson.has(w.h))
  emit(`lessons/${L.id}.json`, ls)
  emit(`words/${L.id}.json`, { words: all, rest: rest.map((w) => w.h) })
  return { id: L.id, name: L.name, desc: L.desc, lessons: ls.map((l) => ({ id: l.id, title: l.title, zh: l.zh, count: l.words.length })), wordCount: new Set([...all.map((w) => w.h), ...ls.flatMap((l) => [...l.words, ...l.extra!])]).size, packs: Math.ceil(rest.length / PACK) }
})
emit('chars.json', chars)
emit('radicals.json', radicals)
emit('index.json', { version: '', levels: info, words: Object.fromEntries([...built.values()].map((w) => [w.h, [w.p, w.vi, w.level, w.hv ?? '']])) })
const version = createHash('sha256').update([...files.values()].join('')).digest('hex').slice(0, 12)
files.set('index.json', files.get('index.json')!.replace('"version":""', `"version":"${version}"`))
for (const [f, data] of files) writeFileSync(`${OUT}/${f}`, data)
for (const c of Object.keys(chars)) {
  const d = JSON.parse(readFileSync(`${ROOT}/node_modules/hanzi-writer-data/${c}.json`, 'utf8'))
  writeFileSync(`${OUT}/strokes/${hex(c)}.json`, JSON.stringify(d))
}

const withAudio = [...built.values()].filter((w) => w.a).length
console.log(`Nội dung ${version}: ${[...lessons.values()].flat().length} bài, ${built.size} từ (${withAudio} có giọng người thật), ${Object.keys(chars).length} chữ, ${radicals.length} bộ thủ.`)
for (const L of info) console.log(`  ${L.name.padEnd(24)} ${String(L.lessons.length).padStart(3)} bài ${String(L.wordCount).padStart(5)} từ ${String(L.packs).padStart(4)} gói`)
if (problems.length) {
  console.error(`\n${problems.length} vấn đề:\n- ${problems.slice(0, 80).join('\n- ')}`)
  if (!allowMissing) process.exit(1)
}
