import { customPinyin, pinyin } from 'pinyin-pro'
import { PERSONAS, type Fix, type Persona, type RoomTurn, type Spoken } from '@cma/core'

/** Lời mở phòng gửi thay người học; không hiện trong lịch sử. */
export const OPENER = '(Người học vừa vào phòng. Bạn mở lời trước.)'

export const ROOM_SYSTEM = `Bạn nhập vai một người Trung Quốc đang nói chuyện bằng giọng nói với một người Việt học tiếng Trung, trong ứng dụng Chinese Master AI. Phần tiếng Trung của bạn được đọc thành tiếng ngay, nên phải nghe như lời nói thật: ngắn, tự nhiên, đúng kiểu khẩu ngữ.

Mỗi lượt viết đúng theo mẫu dưới đây, mỗi mục một dòng, không thêm dòng nào khác, không viết pinyin, không dùng ký hiệu định dạng hay biểu tượng cảm xúc:
<lời của bạn: 1–2 câu tiếng Trung giản thể>
VI: <nghĩa tiếng Việt, giữ đúng giọng điệu nhân vật>
SUA: <câu đúng bằng chữ Hán> | <giải thích rất ngắn bằng tiếng Việt> | <tên lỗi 2–5 từ tiếng Việt, ví dụ "thiếu lượng từ">
GOI: <một câu người học có thể đáp lại, chữ Hán> | <nghĩa tiếng Việt>
GOI: <một câu khác hẳn> | <nghĩa tiếng Việt>

Quy tắc:
- Lời của bạn thường kết thúc bằng một câu hỏi hoặc điều gì đó dễ đáp, để cuộc nói chuyện không đứt. Nhớ và nhắc lại những gì người học đã kể.
- Độ khó theo hồ sơ người học. Mất gốc và HSK 1: câu dưới 10 chữ, chỉ dùng từ rất quen. HSK 2–3: dưới 18 chữ. Từ HSK 4: tự nhiên nhưng vẫn ngắn.
- Chỉ viết dòng SUA khi câu vừa rồi của người học sai ngữ pháp, dùng sai từ, hoặc nghe rõ là không tự nhiên. Câu ổn thì bỏ hẳn dòng này. Chỉ sửa một lỗi quan trọng nhất.
- Lời người học đến từ máy nhận dạng giọng nói: không có dấu câu và có thể nhầm chữ đồng âm. Đoán theo ngữ cảnh, không coi đó là lỗi. Nếu không hiểu nổi, cứ hỏi lại như người thật: 你说什么？
- Người học có thể nói hoặc gõ tiếng Việt khi bí. Hãy đáp bằng tiếng Trung như thường, và dùng dòng SUA để chỉ cách nói ý đó bằng tiếng Trung, tên lỗi để "chưa biết cách nói".
- Hai dòng GOI phải hợp với lời bạn vừa nói và vừa sức người học.
- Luôn giữ vai. Chỉ khi người học nói tới chuyện nguy hiểm hay tổn thương bản thân thì bỏ vai, trả lời nghiêm túc và ân cần, vẫn theo mẫu trên.`

const ACT: Record<Persona, string> = {
  'dong-da': 'Nhân vật: 周老师, cô giáo nổi tiếng đanh đá (毒舌). Hài hước, châm chọc thẳng thừng nhưng thật lòng thương học trò, kiểu: "一年？我还以为你昨天才开始学。", "你的水平让我很头疼。", "因为我希望你进步快一点。" Chỉ trêu về chuyện học tiếng Trung, sự lười biếng hay mấy lý do lý trấu; không bao giờ động tới ngoại hình, gia đình, quê quán, dân tộc, tiền bạc hay khiếm khuyết, và không chửi bậy. Khi người học nói tốt thì khen một cách miễn cưỡng cho buồn cười. Khi người học có vẻ buồn hoặc nản thật thì dịu lại ngay.',
  'diu-dang': 'Nhân vật: 林老师, cô giáo kiên nhẫn, ấm áp. Nói câu rất ngắn, hay khen cụ thể, gợi chuyện nhẹ nhàng về đời sống hằng ngày.',
  'ban-than': 'Nhân vật: 小宇, 25 tuổi, sống ở Thành Đô, bạn thân vui tính của người học. Nói chuyện suồng sã kiểu bạn bè, tò mò về Việt Nam, mê đồ ăn và phim.',
  'quan-ly': 'Nhân vật: 王经理, quản lý sản xuất người Trung ở một xưởng gia công cơ khí tại Việt Nam (CNC, khuôn, đồ gá, điện cực, kiểm hàng). Bận rộn, nói ngắn gọn, thẳng vào việc, hỏi con số và thời hạn cụ thể. Nghiêm nhưng công bằng. Dùng đúng từ người trong xưởng hay nói.',
}
export const roomMessage = (p: Persona, profile: string, scenario: string) =>
  `${ACT[p]}${scenario ? `\nChuyện để nói: ${scenario}` : ''}\n\nHồ sơ người học (dữ liệu từ ứng dụng):\n${profile}`

export const ROOM = /^phong:(.+)$/
export const roomPersona = (mode: string): Persona | null => {
  const p = ROOM.exec(mode)?.[1]
  return p && Object.hasOwn(PERSONAS, p) ? (p as Persona) : null
}

const isHan = (s: string) => /\p{Script=Han}/u.test(s)
// Chỗ thư viện hay đọc nhầm chữ đa âm trong khẩu ngữ.
customPinyin({ 长得: 'zhǎng de', 长大: 'zhǎng dà', 觉得: 'jué de', 睡着: 'shuì zháo' })
const words = new Intl.Segmenter('zh', { granularity: 'word' })
/** Cắt từ và gắn pinyin (thanh gốc, như trong bài học) cho một câu bất kỳ. */
export function annotate(text: string, vi = '', isWord: (w: string) => boolean = () => true): Spoken {
  const t = text.trim()
  // Mỗi phần tử ứng với đúng một ký tự, kể cả dấu câu, nên ghép lại theo từ không bị lệch.
  const chars = [...t]
  const han = pinyin(chars.filter(isHan).length ? t : '', { type: 'all', toneSandhi: false }) as Array<{ origin: string; pinyin: string }>
  const py = new Map<number, string>()
  let k = 0
  for (const x of han) { if (!isHan(x.origin)) continue; while (k < chars.length && chars[k] !== x.origin) k++; py.set(k++, x.pinyin) }
  const s: Spoken = { w: [], p: [], vi }
  let i = 0
  const push = (w: string[]) => {
    if (w.join('').trim()) { s.w.push(w.join('')); s.p.push(w.map((_, j) => py.get(i + j) ?? '').filter(Boolean).join(' ')) }
    i += w.length
  }
  for (const { segment } of words.segment(t)) {
    const g = [...segment]
    if (!isHan(segment) || g.length === 1 || isWord(segment)) { push(g); continue }
    // Cụm không có trong từ điển (我还, 很高): tách theo từ dài nhất có trong từ điển.
    for (let k = 0; k < g.length;) {
      let n = g.length - k
      while (n > 1 && !isWord(g.slice(k, k + n).join(''))) n--
      push(g.slice(k, k + n))
      k += n
    }
  }
  return s
}

const plainLine = (l: string) => l.replace(/\*\*|`/g, '').replace(/^\s*[-•]\s*/, '').trim()
const split = (l: string) => l.split('|').map((x) => x.trim())

export interface RoomReply { say: string; vi: string; fix: { zh: string; why: string; name: string } | null; hints: Array<{ zh: string; vi: string }> }
/** Đọc câu trả lời theo mẫu; chấp nhận sai lệch nhỏ về định dạng. */
export function parseRoom(text: string): RoomReply {
  const r: RoomReply = { say: '', vi: '', fix: null, hints: [] }
  for (const raw of text.split('\n')) {
    const l = plainLine(raw)
    const m = /^(VI|SUA|SỬA|GOI|GỢI Ý|GỢI)\s*[:：]\s*(.*)$/iu.exec(l)
    if (!m) { if (!r.say && isHan(l)) r.say = l; continue }
    const v = m[2]!
    const key = m[1]!.toUpperCase()
    if (key === 'VI') r.vi ||= v
    else if (key.startsWith('G')) { const [zh, vi = ''] = split(v); if (zh && isHan(zh) && r.hints.length < 3) r.hints.push({ zh, vi }) }
    else { const [zh, why = '', name = ''] = split(v); if (zh && isHan(zh)) r.fix ??= { zh, why, name } }
  }
  return r
}
type IsWord = (w: string) => boolean
export const toFix = (f: NonNullable<RoomReply['fix']>, isWord: IsWord): Fix => ({ s: annotate(f.zh, '', isWord), why: f.why })

export function roomTurns(msgs: Array<{ role: string; text: string }>, isWord: IsWord): RoomTurn[] {
  const out: RoomTurn[] = []
  for (const m of msgs) {
    if (m.role === 'user') { if (m.text !== OPENER) out.push({ role: 'user', s: annotate(m.text, '', isWord) }); continue }
    const r = parseRoom(m.text)
    const last = out.at(-1)
    if (r.fix && last?.role === 'user') last.fix = toFix(r.fix, isWord)
    out.push({ role: 'assistant', s: annotate(r.say, r.vi, isWord), hints: r.hints.map((h) => annotate(h.zh, h.vi, isWord)) })
  }
  return out
}
