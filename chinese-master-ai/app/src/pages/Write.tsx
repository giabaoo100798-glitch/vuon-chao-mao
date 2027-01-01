import type { CharInfo } from '@cma/core'
import { Search } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { fold, getChars, getLessons, getRadicals, search } from '../lib/content.ts'
import { cards, useSettings, useStore } from '../lib/store.ts'
import { Loading, Page, Pinyin, SaySyllable, Tian, useLoad } from '../ui/kit.tsx'
import { WritePad } from '../ui/WritePad.tsx'

const han = (s: string) => [...s].filter((c) => /\p{Script=Han}/u.test(c))
const CharGrid = ({ list }: { list: string[] }) => <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(62px, 1fr))', gap: 8 }}>{list.map((c) => <Link key={c} to={`/viet/${encodeURIComponent(c)}`} className="tian" style={{ ['--s' as string]: '100%', fontSize: '2.1rem' }}><span>{c}</span></Link>)}</div>

export function Write() {
  const { level } = useSettings()
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const learned = useStore(() => [...new Set(cards().filter((c) => c.reps > 0 || c.created).sort((a, b) => b.created - a.created).flatMap((c) => han(c.word)))])
  const { data, error, retry } = useLoad(async () => ({ chars: await getChars(), lessons: await getLessons(level) }), [level])
  const go = async () => {
    const c = han(q)[0] ?? han((await search(q))[0]?.h ?? '')[0]
    if (c) nav(`/viet/${encodeURIComponent(c)}`)
  }
  const fromLevel = data ? [...new Set(data.lessons.flatMap((l) => l.words.flatMap(han)))].filter((c) => data.chars[c]) : []
  return (
    <Page title="Viết chữ Hán" back="/">
      <form className="row" onSubmit={(e) => { e.preventDefault(); void go() }}><input aria-label="Tìm chữ" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chữ, pinyin hoặc nghĩa" /><button className="btn" aria-label="Tìm"><Search size={20} /></button></form>
      <Link to="/bo-thu" className="card row"><Tian text="氵" size={54} /><div className="grow"><h3>214 bộ thủ</h3><p className="small muted">Nền tảng để đoán nghĩa và nhớ chữ</p></div></Link>
      {!data ? <Loading error={error} retry={retry} /> : <>
        {learned.length > 0 && <><h2>Chữ bạn đã gặp</h2><CharGrid list={learned.filter((c) => data.chars[c]).slice(0, 40)} /></>}
        <h2>Chữ trong cấp đang học</h2><CharGrid list={fromLevel.slice(0, 120)} />
      </>}
    </Page>
  )
}

const TYPE = { pictographic: 'Chữ tượng hình: vẽ lại hình dáng của vật.', ideographic: 'Chữ hội ý: ghép nghĩa của các thành phần.', pictophonetic: 'Chữ hình thanh: một phần gợi nghĩa, một phần gợi âm.' }
const ROLE = { nghia: 'gợi nghĩa', am: 'gợi âm' }
export function WriteChar() {
  const { c = '' } = useParams()
  const { data, error, retry } = useLoad(async () => {
    const info = (await getChars())[c]
    if (!info) throw new Error(`Chưa có dữ liệu nét của chữ “${c}”.`)
    return { info, rad: (await getRadicals()).find((r) => r.c === info.radical || r.forms?.includes(info.radical)) }
  }, [c])
  if (!data) return <Page title="Viết chữ" back><Loading error={error} retry={retry} /></Page>
  const i: CharInfo = data.info
  return (
    <Page title={`Viết chữ ${c}`} back>
      <div className="row wrap">{i.p.map((p) => <SaySyllable key={p} s={p} />)}{i.hv && <span className="muted">Hán Việt: {i.hv}</span>}</div>
      {i.vi && <p style={{ fontSize: '1.125rem', fontWeight: 600 }}>{i.vi}</p>}
      <WritePad c={c} />
      <section className="card stack"><h2>Cấu tạo chữ</h2>
        <p>{i.strokes} nét{data.rad ? <> · bộ <b className="zh">{i.radical}</b> {data.rad.name} ({data.rad.vi})</> : <> · bộ <b className="zh">{i.radical}</b></>}</p>
        {i.type && <p className="muted">{TYPE[i.type]}</p>}
        {i.parts.length > 0 && <ul className="stack tight">{i.parts.map((p, k) => <li key={k} className="row"><Tian text={p.c} size={44} /><span className="grow">{p.vi ?? 'thành phần cấu tạo'}{p.role && <span className="tag" style={{ marginLeft: 8 }}>{ROLE[p.role]}</span>}</span></li>)}</ul>}
      </section>
      <Link className="btn line" to={`/tu-dien?q=${encodeURIComponent(c)}`}>Các từ có chữ {c}</Link>
    </Page>
  )
}

export function Radicals() {
  const { data, error, retry } = useLoad(getRadicals, [])
  const [q, setQ] = useState('')
  const f = fold(q.trim())
  const list = data?.filter((r) => !f || r.c === q.trim() || r.forms?.includes(q.trim()) || fold(r.name).includes(f) || fold(r.vi).includes(f) || String(r.strokes) === f)
  return (
    <Page title="214 bộ thủ" back="/viet">
      <p className="muted">Bộ thủ là phần cốt lõi của chữ Hán và thường gợi nghĩa. Ví dụ chữ có bộ <span className="zh">氵</span> hay liên quan đến nước.</p>
      <input type="search" aria-label="Tìm bộ thủ" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tên bộ, nghĩa hoặc số nét" />
      {!list ? <Loading error={error} retry={retry} /> : <ul className="list">{list.map((r) => <li key={r.n} className="item"><span className="zh" style={{ fontSize: '1.6rem', minWidth: 44 }}>{r.c}</span><span className="grow"><b>{r.name}</b> – {r.vi}{r.forms && <><br /><span className="small muted">Biến thể: <span className="zh">{r.forms}</span></span></>}</span><span className="small muted">{r.strokes} nét</span></li>)}</ul>}
    </Page>
  )
}
