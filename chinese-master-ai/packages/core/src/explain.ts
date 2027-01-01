import { parsePinyin } from './pinyin.ts'
import type { Gloss, Question } from './quiz.ts'
import { normHan } from './text.ts'
import { isPunct, plain, type Sentence } from './types.ts'

/** Cách dùng và vị trí của các từ hay sai. Hiện khi người học chọn sai hoặc đặt sai chỗ. */
export const USAGE: Record<string, string> = {
  吗: '吗 luôn đứng CUỐI câu, biến câu kể thành câu hỏi “…không?”. Câu đã có từ để hỏi như 什么, 谁, 哪儿 thì không thêm 吗.',
  呢: '呢 đứng cuối câu: “còn … thì sao?” (你呢？) hoặc nhấn việc đang xảy ra (在看书呢).',
  吧: '吧 đứng cuối câu để rủ, đề nghị hoặc đoán: “…nhé”, “…chứ?”.',
  的: '的 nằm giữa phần mô tả và danh từ, ngược trật tự tiếng Việt: 我的书 = sách của tôi.',
  得: '得 đứng ngay sau động từ, trước phần nhận xét: 说得很好 = nói rất tốt.',
  地: '地 đứng sau từ chỉ cách thức và trước động từ: 慢慢地走 = đi từ từ.',
  了: '了 đứng sau động từ để báo việc đã xong, hoặc cuối câu để báo tình hình đã đổi.',
  过: '过 đứng ngay sau động từ: “đã từng”: 去过中国 = từng đi Trung Quốc.',
  着: '着 đứng ngay sau động từ, chỉ trạng thái đang giữ nguyên: 坐着 = đang ngồi.',
  不: '不 đứng NGAY TRƯỚC động từ hoặc tính từ: 我不去 = tôi không đi.',
  没: '没 đứng trước động từ để nói việc chưa xảy ra, và khi đó bỏ 了: 我没买.',
  没有: '没有 = không có, hoặc chưa. Phủ định của 有 luôn là 没有, không nói 不有.',
  不是: '不是 = không phải là, đứng giữa hai danh từ: 他不是老师.',
  别: '别 đứng trước động từ: “đừng…”.',
  是: '是 = là, nối hai danh từ: A 是 B. Trước tính từ dùng 很, không dùng 是.',
  很: '很 đứng trước tính từ: 我很忙 = tôi (rất) bận. Câu này không dùng 是.',
  太: '太 đứng trước tính từ, thường đi với 了: 太热了 = nóng quá.',
  最: '最 đứng trước tính từ: “nhất”: 最好 = tốt nhất.',
  更: '更 đứng trước tính từ: “hơn nữa”.',
  也: '也 = cũng, đứng SAU chủ ngữ và TRƯỚC động từ: 我也去 = tôi cũng đi.',
  都: '都 = đều, đứng SAU chủ ngữ và TRƯỚC động từ: 我们都是学生.',
  还: '还 đứng trước động từ hoặc tính từ: “vẫn, còn”.',
  就: '就 đứng sau chủ ngữ và trước động từ: “thì, liền”.',
  才: '才 đứng trước động từ: “mãi mới”.',
  再: '再 đứng trước động từ: “lại” cho việc chưa xảy ra. Việc đã lặp lại rồi thì dùng 又.',
  又: '又 đứng trước động từ: “lại” cho việc đã xảy ra. Việc sắp làm thì dùng 再.',
  在: '在 + nơi chốn đứng TRƯỚC động từ: 我在学校学习 = tôi học ở trường. 在 đứng ngay trước động từ nghĩa là “đang”.',
  从: '从 + điểm bắt đầu đứng trước động từ: 从北京来 = đến từ Bắc Kinh.',
  给: '给 + người nhận thường đứng trước động từ: 给我打电话 = gọi điện cho tôi.',
  跟: '跟 + người đứng trước động từ: 跟我去 = đi với tôi.',
  和: '和 chỉ nối hai danh từ hoặc đại từ (A 和 B), không nối hai câu.',
  比: 'A 比 B + tính từ: 他比我高 = anh ấy cao hơn tôi. Không thêm 很 trước tính từ.',
  把: '把 đưa vật bị tác động lên TRƯỚC động từ: 把门关上 = đóng cửa lại.',
  被: '被 đứng trước người gây ra hành động: “bị, được”.',
  离: 'A 离 B + 远/近: A cách B xa/gần.',
  想: '想 + động từ = muốn làm gì. Không muốn là 不想.',
  要: '要 + động từ = cần, muốn, sắp làm gì.',
  会: '会 + động từ = biết làm nhờ đã học.',
  能: '能 + động từ = có thể, đủ điều kiện làm.',
  可以: '可以 + động từ = được phép, có thể.',
  请: '请 đứng trước động từ: “xin mời, hãy”: 请坐 = mời ngồi.',
  什么: '什么 đứng đúng chỗ của câu trả lời, không đảo lên đầu câu: 你吃什么？',
  谁: '谁 đứng đúng chỗ của người được hỏi: 他是谁？',
  哪儿: '哪儿 đứng đúng chỗ của nơi chốn: 你去哪儿？',
  怎么: '怎么 + động từ = làm thế nào: 怎么去？',
  怎么样: '怎么样 đứng cuối câu: “thế nào?”.',
  几: '几 đứng ở chỗ của con số, hỏi số nhỏ: 几个人？ = mấy người?',
  多少: '多少 đứng ở chỗ của con số, hỏi số bất kỳ: 多少钱？',
  为什么: '为什么 đứng trước động từ hoặc đầu câu, không đứng cuối câu.',
  个: '个 là lượng từ, nằm giữa số và danh từ: 三个人 = ba người.',
  这: '这 đứng trước lượng từ và danh từ, ngược tiếng Việt: 这个人 = người này.',
  那: '那 đứng trước lượng từ và danh từ, ngược tiếng Việt: 那个人 = người kia.',
  今天: 'Từ chỉ thời gian đứng đầu câu hoặc ngay sau chủ ngữ, không đứng cuối câu.',
  明天: 'Từ chỉ thời gian đứng đầu câu hoặc ngay sau chủ ngữ, không đứng cuối câu.',
  昨天: 'Từ chỉ thời gian đứng đầu câu hoặc ngay sau chủ ngữ, không đứng cuối câu.',
  现在: 'Từ chỉ thời gian đứng đầu câu hoặc ngay sau chủ ngữ, không đứng cuối câu.',
  因为: '因为 … 所以 …: vì … nên …. 因为 mở đầu vế nguyên nhân.',
  所以: '所以 mở đầu vế kết quả.',
  虽然: '虽然 … 但是 …: tuy … nhưng ….',
  但是: '但是 mở đầu vế sau: “nhưng”.',
  如果: '如果 … 就 …: nếu … thì ….',
}

export interface Explanation {
  /** Điều người học đã chọn. */
  given?: Gloss
  right?: Gloss
  /** Sai ở đâu. */
  where: string[]
  /** Sửa thế nào. */
  fix: string[]
  /** Nghĩa từng từ của câu. */
  gloss: Gloss[]
}

const TONE = ['thanh nhẹ', 'thanh 1 (cao, ngang)', 'thanh 2 (đi lên)', 'thanh 3 (xuống thấp rồi lên)', 'thanh 4 (rơi mạnh)']
const short = (vi: string) => vi.split(';')[0]!.trim()
const say = (x: Gloss) => `${x.h} (${x.p})`

/** So cách đọc hai từ, chỉ nói khi chúng dễ nghe nhầm. */
function soundNote(a: Gloss, b: Gloss): string | undefined {
  const x = parsePinyin(a.p)
  const y = parsePinyin(b.p)
  if (x.length !== y.length || !x.length) return
  const k = x.findIndex((s, i) => s.base !== y[i]!.base || s.tone !== y[i]!.tone)
  if (k < 0 || !x.every((s, i) => s.base === y[i]!.base)) return
  const t = (n: number) => TONE[n % 5]!
  return `Hai từ chỉ khác thanh điệu: ${a.p} đọc ${t(x[k]!.tone)}, còn ${b.p} đọc ${t(y[k]!.tone)}.`
}

/** Những vị trí thuộc dãy con chung dài nhất, tức là các từ đã đứng đúng thứ tự. */
function inOrder(a: string[], b: string[]): Set<number> {
  const n = a.length
  const m = b.length
  const d = Array.from({ length: n + 1 }, () => Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) d[i]![j] = a[i] === b[j] ? d[i + 1]![j + 1]! + 1 : Math.max(d[i + 1]![j]!, d[i]![j + 1]!)
  const ok = new Set<number>()
  for (let i = 0, j = 0; i < n && j < m;) {
    if (a[i] === b[j]) { ok.add(j); i++; j++ } else if (d[i + 1]![j]! >= d[i]![j + 1]!) i++
    else j++
  }
  return ok
}

/** Cách đọc và nghĩa ngắn của từng từ trong câu, bỏ dấu câu và từ lặp. */
export function glossOf(s: Sentence, find: (h: string) => Gloss | undefined): Gloss[] {
  const real = s.w.map((h, i) => ({ h, p: s.p[i]! })).filter((x) => !isPunct(x.h) && x.p)
  return [...new Map(real.map((x) => [x.h, { ...x, vi: short(find(x.h)?.vi ?? '') }])).values()]
}

/**
 * Chỉ ra chỗ sai và cách sửa cho một câu trả lời sai. Chạy trên máy, không cần mạng.
 * @param given với câu trắc nghiệm là phương án đã chọn; với câu sắp xếp là các từ nối bằng dấu cách
 * @param find tra từ điển
 */
export function explainWrong(q: Question, given: string, find: (h: string) => Gloss | undefined): Explanation {
  const real = (q.s?.w ?? []).map((h, i) => ({ h, p: q.s!.p[i]! })).filter((x) => !isPunct(x.h))
  const gloss = q.s ? glossOf(q.s, find) : []
  const out: Explanation = { where: [], fix: [], gloss }
  const note = (h: string) => { const u = USAGE[h]; if (u && !out.fix.includes(u)) out.fix.push(u) }

  if (q.kind === 'trac-nghiem' || q.kind === 'nghe' || q.kind === 'dien-tu') {
    const r = (out.right = q.from[q.answer]!)
    const k = q.options.indexOf(given)
    const g = k >= 0 ? (out.given = q.from[k]!) : undefined
    if (g) {
      if (q.kind === 'nghe') out.where.push(`Âm vừa nghe là ${say(r)}. “${g.vi}” là nghĩa của ${say(g)}.`)
      else if (q.kind === 'dien-tu') out.where.push(`${say(g)} nghĩa là “${g.vi}”. Điền vào sẽ thành “${plain(q.s!).replace(r.h, g.h)}”, không còn nghĩa là “${q.s!.vi}”`)
      else if (q.options[q.answer] === r.h) out.where.push(`${say(g)} nghĩa là “${g.vi}”, không phải “${r.vi}”.`)
      else out.where.push(`“${g.vi}” là nghĩa của ${say(g)}, không phải của ${say(r)}.`)
      const n = soundNote(r, g)
      if (n) out.where.push(n)
    }
    out.fix.push(`Đáp án đúng là ${say(r)}: ${r.vi}.`)
    note(r.h)
    if (!USAGE[r.h] && q.mem) out.fix.push(q.mem)
  } else if (q.kind === 'sap-xep') {
    const mine = given.split(' ').filter(Boolean)
    const ok = inOrder(mine, q.answer)
    const moved = q.answer.map((h, i) => ({ h, i })).filter((x) => !ok.has(x.i))
    for (const { h, i } of moved.slice(0, 3)) {
      const before = q.answer[i - 1]
      out.where.push(!before ? `“${h}” phải đứng đầu câu.` : i === q.answer.length - 1 ? `“${h}” phải đứng cuối câu, sau “${before}”.` : `“${h}” phải đứng ngay sau “${before}”.`)
    }
    out.fix.push(`Câu đúng: ${q.answer.join(' ')}`)
    for (const { h } of moved) if (out.fix.length < 3) note(h)
    // Từ bị lệch có thể không có quy tắc riêng; khi đó nhắc quy tắc của từ chức năng trong câu.
    for (const h of q.answer) if (out.fix.length < 2) note(h)
  } else if (q.kind === 'dich' && q.dir === 'vi-zh') {
    let rest = normHan(given)
    if (given.trim() && !/\p{Script=Han}/u.test(given)) out.where.push('Câu này cần viết bằng chữ Hán. Hãy bật bàn phím tiếng Trung, gõ pinyin rồi chọn chữ.')
    else if (rest) {
      const miss = real.filter((x) => { const k = rest.indexOf(normHan(x.h)); if (k < 0) return true; rest = rest.slice(0, k) + ' ' + rest.slice(k + normHan(x.h).length); return false })
      const extra = rest.split(' ').filter(Boolean)
      if (miss.length) out.where.push(`So với câu mẫu, bạn thiếu: ${miss.map((x) => { const v = find(x.h)?.vi; return `${x.h} (${x.p})${v ? ` “${short(v)}”` : ''}` }).join(', ')}.`)
      if (extra.length) out.where.push(`Phần không có trong câu mẫu: ${extra.join(', ')}.`)
      if (!miss.length && !extra.length) out.where.push('Bạn dùng đủ từ nhưng thứ tự khác câu mẫu.')
      for (const x of miss) if (out.fix.length < 2) note(x.h)
    }
    out.fix.unshift(`Câu mẫu: ${q.answer}`)
  } else if (q.kind === 'dich') {
    if (given.trim()) out.where.push('Bản dịch của bạn khác nghĩa của câu. Hãy so với nghĩa từng từ bên dưới.')
    out.fix.push(`Nghĩa của câu: ${q.answer}`)
    for (const x of real) if (out.fix.length < 2) note(x.h)
  }
  return out
}
