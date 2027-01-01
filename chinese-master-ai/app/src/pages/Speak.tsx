import { isPunct, parsePinyin, plain, type LevelId, type Mistake, type Word } from '@cma/core'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { playSyllable } from '../lib/audio.ts'
import { getIndex, getLessons, getLevelWords, getWords } from '../lib/content.ts'
import { useSession } from '../lib/api.ts'
import { buzz } from '../lib/native.ts'
import { list, logEvent, noteMistake, useSettings, useStore } from '../lib/store.ts'
import { Loading, Page, Pinyin, SaySyllable, toast, useLoad } from '../ui/kit.tsx'
import { SpeakList } from './Lesson.tsx'

type Tab = 'cau' | 'thanh' | 'nghe' | 'loi'
export function Speak() {
  const [p, set] = useSearchParams()
  const tab = (p.get('muc') ?? 'cau') as Tab
  const { features, token, base } = useSession()
  return (
    <Page title="Nói và thanh điệu" back="/">
      <div className="scrollx">{([['cau', 'Nói theo câu'], ['thanh', 'Cặp thanh'], ['nghe', 'Nghe thanh'], ['loi', 'Lỗi của tôi']] as const).map(([k, t]) => <button key={k} className="chip" aria-pressed={tab === k} onClick={() => set({ muc: k }, { replace: true })}>{t}</button>)}</div>
      {tab !== 'nghe' && !(token && features?.asr) && <p className="note small">Đang chấm thanh điệu ngay trên máy. {base === null ? 'Chấm phụ âm và vần cần có máy chủ.' : <><Link className="link" to="/dang-nhap">Đăng nhập</Link> để chấm thêm phụ âm và vần.</>}</p>}
      {tab === 'cau' ? <Sentences /> : tab === 'thanh' ? <Pairs /> : tab === 'nghe' ? <Ear /> : <Mine />}
    </Page>
  )
}
const asItem = (w: Word) => ({ text: w.h, pinyin: w.p, vi: w.vi, a: w.a })

function Sentences() {
  const s = useSettings()
  const [level, setLevel] = useState<LevelId>(s.level)
  const { data: idx } = useLoad(getIndex, [])
  const { data, error, retry } = useLoad(async () => (await getLessons(level)).map((l) => ({ title: l.title, items: [...(l.dialogue?.lines.map((x) => x.s) ?? []), ...l.grammar.flatMap((g) => g.ex)].filter((x) => plain(x).length <= 30).map((x) => ({ text: plain(x), pinyin: x.p.filter((_, i) => !isPunct(x.w[i]!)).join(' '), vi: x.vi })) })).filter((l) => l.items.length), [level])
  const [n, setN] = useState(0)
  return <>
    <div className="row"><select aria-label="Cấp" value={level} onChange={(e) => { setLevel(e.target.value as LevelId); setN(0) }}>{idx?.levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></div>
    {!data ? <Loading error={error} retry={retry} /> : <><select aria-label="Bài" value={n} onChange={(e) => setN(Number(e.target.value))}>{data.map((l, i) => <option key={i} value={i}>{l.title}</option>)}</select>{data[n] && <SpeakList key={level + n} items={data[n]!.items} />}</>}
  </>
}

/** Luyện từ hai âm tiết theo cặp thanh – cách hiệu quả nhất để sửa thanh điệu. */
function Pairs() {
  const [a, setA] = useState(3)
  const [b, setB] = useState(2)
  const { data, error, retry } = useLoad(async () => (await Promise.all((['goc', 'hsk1', 'hsk2', 'hsk3', 'hsk4'] as const).map(getLevelWords))).flatMap((l) => l.words).filter((w) => [...w.h].length === 2 && w.a && !/[一不]/.test(w.h)), [])
  const items = data?.filter((w) => { const t = parsePinyin(w.p); return t.length === 2 && t[0]!.tone === a && t[1]!.tone === b }).slice(0, 30).map(asItem)
  const pick = (v: number, set: (n: number) => void, label: string, max: number) => <div className="stack tight"><p className="small muted">{label}</p><div className="chips">{Array.from({ length: max }, (_, i) => i + 1).map((t) => <button key={t} className="chip" aria-pressed={v === t} onClick={() => set(t)}><span className="sr">Thanh </span>{t === 5 ? 'nhẹ' : t}</button>)}</div></div>
  return <>
    {pick(a, setA, 'Thanh của âm tiết đầu', 4)}{pick(b, setB, 'Thanh của âm tiết sau', 5)}
    {a === 3 && b === 3 && <p className="note">Hai thanh 3 đi liền: thanh 3 đầu đọc thành thanh 2.</p>}
    {!items ? <Loading error={error} retry={retry} /> : items.length ? <SpeakList key={`${a}${b}`} items={items} /> : <p className="muted">Chưa có từ nào với cặp thanh này.</p>}
  </>
}

const BASES = ['ma', 'ba', 'tang', 'shi', 'yi', 'wu', 'yu', 'fei', 'hao', 'mian', 'qing', 'shu', 'xie', 'zhong', 'guo', 'ji', 'lan', 'tong', 'ren', 'hua']
const MARK: Record<string, string[]> = { a: ['ā', 'á', 'ǎ', 'à'], e: ['ē', 'é', 'ě', 'è'], i: ['ī', 'í', 'ǐ', 'ì'], o: ['ō', 'ó', 'ǒ', 'ò'], u: ['ū', 'ú', 'ǔ', 'ù'] }
const mark = (b: string, t: number) => { const v = /a/.test(b) ? 'a' : /e/.test(b) ? 'e' : /ou/.test(b) ? 'o' : b.match(/[aeiou](?!.*[aeiou])/)![0]; return b.replace(new RegExp(`${v}(?!.*${v})`), MARK[v]![t - 1]!) }
function Ear() {
  const next = () => ({ b: BASES[Math.floor(Math.random() * BASES.length)]!, t: 1 + Math.floor(Math.random() * 4) })
  const [q, setQ] = useState(next)
  const [ans, setAns] = useState<number | null>(null)
  const [s, setS] = useState({ ok: 0, n: 0 })
  const syl = mark(q.b, q.t)
  useEffect(() => { void playSyllable(syl).catch((e: Error) => toast(e.message)) }, [q]) // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (t: number) => {
    if (ans) return
    setAns(t)
    setS({ ok: s.ok + (t === q.t ? 1 : 0), n: s.n + 1 })
    void buzz(t === q.t ? 'ok' : 'bad')
    logEvent({ type: 'noi', ref: `nghe:${syl}`, score: t === q.t ? 100 : 0 })
    if (t !== q.t) noteMistake(`nghe:${q.t}>${t}`)
  }
  return (
    <section className="stack" style={{ gap: 18 }}>
      <div className="row between"><h2>Bạn nghe thấy thanh mấy?</h2><p className="muted">{s.ok} / {s.n}</p></div>
      <div className="row" style={{ justifyContent: 'center' }}><button className="btn soft" onClick={() => void playSyllable(syl)}>Nghe lại</button>{ans && <span style={{ fontSize: '1.5rem' }}><Pinyin p={syl} /></span>}</div>
      <div className="options">{[1, 2, 3, 4].map((t) => <button key={t} className={`opt${ans ? (t === q.t ? ' right' : t === ans ? ' wrong' : '') : ''}`} onClick={() => pick(t)}><Pinyin p={mark(q.b, t)} /> – {['cao, ngang', 'đi lên', 'xuống thấp rồi nhấc nhẹ', 'rơi mạnh'][t - 1]}</button>)}</div>
      {ans && <div className="stack"><div className="chips">{[1, 2, 3, 4].map((t) => <SaySyllable key={t} s={mark(q.b, t)} />)}</div><button className="btn" onClick={() => { setAns(null); setQ(next()) }}>Câu tiếp</button></div>}
    </section>
  )
}

/** Luyện lại các từ từng đọc sai. */
function Mine() {
  const bad = useStore(() => list<Mistake>('mistake').filter((m) => /^(thanh|am|van|thieu):/.test(m.code)).sort((a, b) => b.last - a.last))
  const { data, error } = useLoad(() => getWords([...new Set(bad.map((m) => m.note).filter((x): x is string => !!x))].slice(0, 30)), [])
  if (!data) return <Loading error={error} />
  return data.length ? <SpeakList items={data.map(asItem)} /> : <div className="empty"><p>Chưa ghi nhận lỗi phát âm nào. Hãy luyện vài từ trước nhé.</p></div>
}
