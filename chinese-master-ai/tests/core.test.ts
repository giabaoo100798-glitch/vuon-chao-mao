import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  applySandhi, assess, checkWriting, dueCards, explainWrong, gradeOrder, gradeTranslationOffline, makeQuiz, markTone, newCard, parsePinyin, previewIntervals, review, similarity, streak, summarise, trackPitch,
  type OrderQuestion, type Pt, type Sentence, type StudyEvent, type TranslateQuestion, type Word,
} from '@cma/core'
import Anthropic from '@anthropic-ai/sdk'
import { explainAiError } from '@cma/ai'
import { readResult } from '../app/src/lib/voice/transcript.ts'
import { decodeWav } from '../server/src/speech/wav.ts'
import { ROOT } from './helpers.ts'

describe('pinyin', () => {
  it('tách thanh điệu, ü và âm uốn lưỡi', () => {
    expect(parsePinyin('nǐ hǎo').map((s) => [s.base, s.tone])).toEqual([['ni', 3], ['hao', 3]])
    expect(parsePinyin('nǚ')[0]).toMatchObject({ base: 'nü', tone: 3 })
    expect(parsePinyin('ma')[0]!.tone).toBe(5)
  })
  it('đặt dấu đúng chỗ', () => {
    expect(markTone('liu', 2)).toBe('liú'); expect(markTone('gui', 4)).toBe('guì'); expect(markTone('xue', 2)).toBe('xué'); expect(markTone('lü', 4)).toBe('lǜ')
  })
  it('biến điệu', () => {
    expect(applySandhi([3, 3], ['你', '好'])).toEqual([2, 3])
    expect(applySandhi([4, 4], ['不', '是'])).toEqual([2, 4])
    expect(applySandhi([1, 4], ['一', '个'])).toEqual([2, 4])
    expect(applySandhi([1, 1], ['一', '天'])).toEqual([4, 1])
  })
})

describe('thanh điệu trên giọng người thật', () => {
  const wav = (f: string) => { const w = decodeWav(readFileSync(join(ROOT, 'tests/fixtures', f))); return trackPitch(w.samples, w.rate) }
  it('nhận đúng thanh 4 và phát hiện đọc thanh 1 thành thanh 4', () => {
    const ok = assess({ text: '骂', pinyin: 'mà', track: wav('ma4.wav'), heard: null })!
    expect(ok.syllables[0]!.heardTone).toBe(4)
    expect(ok.total).toBeGreaterThanOrEqual(75)
    const bad = assess({ text: '妈', pinyin: 'mā', track: wav('ma4.wav'), heard: null })!
    expect(bad.errors).toContain('thanh:1>4')
    expect(bad.total).toBeLessThan(ok.total)
  })
  it('im lặng thì không chấm', () => {
    expect(assess({ text: '妈', pinyin: 'mā', track: trackPitch(new Float32Array(16000), 16000), heard: null })).toBeNull()
  })
})

describe('chữ viết tay', () => {
  const { medians } = JSON.parse(readFileSync(join(ROOT, 'node_modules/hanzi-writer-data/十.json'), 'utf8')) as { medians: Pt[][] }
  const screen = (m: Pt[][]) => m.map((s) => s.map(([x, y]) => [x * 0.3, (900 - y) * 0.3] as Pt))
  it('viết đúng được điểm cao, dù nhỏ và lệch', () => {
    expect(checkWriting(screen(medians), medians).score).toBeGreaterThan(90)
    expect(checkWriting(screen(medians).map((s) => s.map(([x, y]) => [x * 0.5 + 40, y * 0.5 + 9] as Pt)), medians).score).toBeGreaterThan(90)
  })
  it('báo sai thứ tự, ngược hướng, thiếu nét', () => {
    expect(checkWriting(screen([...medians].reverse()), medians).issues.map((i) => i.kind)).toContain('thu-tu')
    expect(checkWriting(screen([[...medians[0]!].reverse(), medians[1]!]), medians).issues.map((i) => i.kind)).toContain('huong')
    expect(checkWriting(screen([medians[0]!]), medians).score).toBeLessThan(60)
  })
})

describe('ôn tập ngắt quãng', () => {
  it('nhớ thì giãn ra, quên thì gần lại', () => {
    const t = Date.UTC(2026, 0, 1)
    let c = newCard('学', t)
    let now = t
    const gaps: number[] = []
    for (let i = 0; i < 6; i++) { c = review(c, 3, now); gaps.push(c.due - now); now = c.due }
    expect(gaps.at(-1)!).toBeGreaterThan(gaps[2]!)
    expect(gaps.at(-1)!).toBeGreaterThan(14 * 86400e3)
    const f = review(c, 1, now)
    expect(f.lapses).toBe(1)
    expect(f.due - now).toBeLessThan(86400e3)
    expect(dueCards([f, c], now)).toEqual([c])
    expect(Object.keys(previewIntervals(c, now))).toHaveLength(4)
  })
})

describe('bài kiểm tra', () => {
  const S = (w: string[], vi: string): Sentence => ({ w, p: w.map((x) => (/[。？]/.test(x) ? '' : 'a')), vi })
  const word = (h: string, p: string, vi: string): Word => ({ h, p, vi, level: 'hsk1', ex: [], mem: '' })
  const words = [word('学生', 'xué sheng', 'học sinh'), word('老师', 'lǎo shī', 'giáo viên'), word('学校', 'xué xiào', 'trường học'), word('书', 'shū', 'sách'), word('水', 'shuǐ', 'nước')]
  const src = { words, sentences: [S(['我', '是', '学生', '。'], 'Tôi là học sinh.'), S(['他', '在', '学校', '看', '书', '。'], 'Anh ấy đọc sách ở trường.')] }
  it('đủ 6 dạng, đáp án đúng nằm trong phương án, tái lập được', () => {
    const q = makeQuiz(src, 12, 7)
    expect(new Set(q.map((x) => x.kind)).size).toBe(6)
    for (const x of q) if ('options' in x) { expect(new Set(x.options).size).toBe(4); expect(x.options[x.answer]).toBeTruthy() }
    expect(makeQuiz(src, 12, 7)).toEqual(q)
  })
  it('trả lời sai thì chỉ rõ sai ở đâu và sửa thế nào', () => {
    const s: Sentence = { w: ['妈妈', '骂', '马', '吗', '？'], p: ['mā ma', 'mà', 'mǎ', 'ma', ''], vi: 'Mẹ mắng ngựa à?' }
    const find = (h: string) => ({ h, p: 'x', vi: 'nghĩa ' + h })
    const base = { id: '', prompt: '', explain: '', s }
    const order = (t: string) => explainWrong({ ...base, kind: 'sap-xep', vi: s.vi, tokens: [], answer: ['妈妈', '骂', '马', '吗'] }, t, find)
    expect(order('妈妈 吗 骂 马').where).toEqual(['“吗” phải đứng cuối câu, sau “马”.'])
    expect(order('妈妈 吗 骂 马').fix.join()).toContain('CUỐI câu')
    expect(order('骂 妈妈 马 吗').where).toHaveLength(1)
    const from = [{ h: '妈', p: 'mā', vi: 'mẹ' }, { h: '吗', p: 'ma', vi: '…không?' }, { h: '马', p: 'mǎ', vi: 'con ngựa' }]
    const q = { ...base, kind: 'dien-tu' as const, text: '', from, options: ['妈', '吗', '马'], answer: 1 }
    const x = explainWrong(q, '马', find)
    expect(x.where[0]).toContain('妈妈骂马马？'); expect(x.where[1]).toContain('chỉ khác thanh điệu')
    expect(x.gloss.map((g) => g.h)).toEqual(['妈妈', '骂', '马', '吗'])
    const t = { ...base, kind: 'dich' as const, dir: 'vi-zh' as const, source: s.vi, answer: '妈妈骂马吗？' }
    expect(explainWrong(t, '妈妈骂马', find).where.join()).toContain('thiếu: 吗')
    expect(explainWrong(t, 'mama', find).where.join()).toContain('chữ Hán')
  })
  it('chấm sắp xếp và dịch', () => {
    const o = makeQuiz(src, 4, 1, ['sap-xep'])[0] as OrderQuestion
    expect(gradeOrder(o, o.answer).correct).toBe(true)
    expect(gradeOrder(o, [...o.answer].reverse()).correct).toBe(false)
    const g = { ...o, answer: ['明天', '我', '去', '学校'] }
    expect(gradeOrder(g, ['我', '明天', '去', '学校']).correct).toBe(true)
    expect(gradeOrder(g, ['我', '去', '学校', '明天']).correct).toBe(false)
    const t: TranslateQuestion = { id: '', kind: 'dich', dir: 'vi-zh', prompt: '', explain: '', source: 'Tôi là học sinh.', answer: '我是学生。' }
    expect(gradeTranslationOffline(t, '我是学生').score).toBe(100)
    expect(gradeTranslationOffline(t, '他是老师').correct).toBe(false)
    expect(similarity('', '', 'zh')).toBe(1)
  })
})

it('chuỗi ngày và tổng kết', () => {
  const now = new Date(2026, 4, 10, 9).getTime()
  const e = (d: number): StudyEvent => ({ at: now - d * 86400e3, type: 'on-tap' })
  expect(streak([e(1), e(2), e(4)], now)).toBe(2)
  expect(streak([e(0), e(1), e(2)], now)).toBe(3)
  expect(streak([e(3)], now)).toBe(0)
  expect(summarise({ cards: [], events: [], lessons: [], quizzes: [], mistakes: [] }, now)).toMatchObject({ learned: 0, quizAverage: null })
})

describe('báo lỗi khi dùng khoá Claude API riêng', () => {
  const err = (status: number, type: string, message: string) => Anthropic.APIError.generate(status, { type: 'error', error: { type, message } }, undefined, new Headers())
  it.each([
    [err(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.'), 402, /hết tiền/],
    [err(401, 'authentication_error', 'invalid x-api-key'), 401, /không đúng/],
    [err(403, 'permission_error', 'no'), 403, /không được phép/],
    [err(429, 'rate_limit_error', 'x'), 429, /hơi nhanh/],
    [new Anthropic.APIConnectionError({ message: 'x' }), 0, /kiểm tra mạng/],
  ])('%s', (e, status, text) => {
    const r = explainAiError(e, true)
    expect(r.statusCode).toBe(status); expect(r.message).toMatch(text)
  })
  it('mô hình tách theo byte vẫn ra đúng chữ và thời điểm', async () => {
    // 你 = 3 byte, 好 = 3 byte; ký hiệu lạ bị bỏ.
    expect(readResult({ text: '你<unk>好', tokens: ['▁abc', '<unk>', '▁de', 'f'], timestamps: [0.2, 0.3, 0.5, 0.6] })).toEqual({ chars: ['你', '好'], times: [0.2, 0.5] })
    expect(readResult({ text: '你好', tokens: ['你', '好'], timestamps: [0.1, 0.4] })).toEqual({ chars: ['你', '好'], times: [0.1, 0.4] })
  })
})
