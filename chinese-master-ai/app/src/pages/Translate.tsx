import { ArrowLeftRight } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { api, errorText, useSession } from '../lib/api.ts'
import { search, type SearchHit } from '../lib/content.ts'
import type { Recording } from '../lib/recorder.ts'
import { transcribe, useCanHear } from '../lib/speech.ts'
import { useSettings } from '../lib/store.ts'
import { Page, Pinyin, Say, WordSheet } from '../ui/kit.tsx'
import { MicButton, SpeakPad } from '../ui/SpeakPad.tsx'

export function Translate() {
  const [p, set] = useSearchParams()
  const make = p.get('muc') === 'hoi-thoai'
  const { token, features, base, own } = useSession()
  const ready = own || (!!token && !!features?.ai)
  return (
    <Page title={make ? 'Tạo hội thoại' : 'Dịch Việt – Trung'} back>
      <div className="chips"><button className="chip" aria-pressed={!make} onClick={() => set({}, { replace: true })}>Dịch</button><button className="chip" aria-pressed={make} onClick={() => set({ muc: 'hoi-thoai' }, { replace: true })}>Tạo hội thoại</button></div>
      {!ready && <p className="note">{base === null ? <><Link className="link" to="/ai">Nhập khoá Claude API</Link> để dịch cả câu bằng AI.</> : token ? 'Máy chủ chưa bật AI.' : <><Link className="link" to="/dang-nhap">Đăng nhập</Link> để dịch cả câu bằng AI.</>} {!make && 'Hiện chỉ tra được từng từ trong từ điển của ứng dụng.'}</p>}
      {make ? <Make ready={ready} /> : <Tr ready={ready} />}
    </Page>
  )
}

interface Out { translation: string; hanzi: string; pinyin: string; words: Array<{ hanzi: string; pinyin: string; vi: string }>; note: string }
function Tr({ ready }: { ready: boolean }) {
  const canHear = useCanHear()
  const [to, setTo] = useState<'zh' | 'vi'>('zh')
  const [text, setText] = useState('')
  const [out, setOut] = useState<Out | null>(null)
  const [hits, setHits] = useState<SearchHit[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [speak, setSpeak] = useState(false)
  const [word, setWord] = useState<string | null>(null)
  const run = async (t = text) => {
    setBusy(true); setErr(null); setOut(null); setHits(null); setSpeak(false)
    try {
      if (ready) setOut(await api<Out>('/api/ai/translate', { json: { text: t, to }, timeout: 60_000 }))
      else setHits(await search(t, 8))
    } catch (e) { setErr(errorText(e)) } finally { setBusy(false) }
  }
  const heard = async (r: Recording) => { setBusy(true); try { const t = await transcribe(r); setText(t); setBusy(false); if (t) await run(t) } catch (e) { setErr(errorText(e)); setBusy(false) } }
  return <>
    <div className="row between"><b>{to === 'zh' ? 'Tiếng Việt' : 'Tiếng Trung'}</b><button className="btn soft sm" onClick={() => { setTo(to === 'zh' ? 'vi' : 'zh'); setOut(null); setText('') }} aria-label="Đổi chiều dịch"><ArrowLeftRight size={18} /></button><b>{to === 'zh' ? 'Tiếng Trung' : 'Tiếng Việt'}</b></div>
    <textarea rows={3} aria-label="Nội dung cần dịch" className={to === 'vi' ? 'zh' : ''} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder={to === 'zh' ? 'Ví dụ: Lô hàng này bị lệch kích thước.' : 'Ví dụ：这批货尺寸不对。'} />
    <div className="row"><button className="btn grow" disabled={!text.trim() || busy} onClick={() => void run()}>{busy ? <><span className="spin" />Đang dịch</> : 'Dịch'}</button>{to === 'vi' && ready && canHear && <div style={{ transform: 'scale(.72)', margin: '-10px' }}><MicButton disabled={busy} onDone={(r) => void heard(r)} onError={setErr} /></div>}</div>
    {err && <p className="note bad" role="alert">{err}</p>}
    {out && <section className="card stack" aria-live="polite">
      {to === 'vi' && <p style={{ fontSize: '1.1875rem', fontWeight: 600 }}>{out.translation}</p>}
      <div className="row" style={{ alignItems: 'flex-start' }}><div className="grow"><p className="zh" style={{ fontSize: '1.5rem', lineHeight: 1.4 }}>{out.hanzi}</p><Pinyin p={out.pinyin} /></div><Say u={{ text: out.hanzi, pinyin: out.pinyin }} /></div>
      {out.note && <p className="note good">{out.note}</p>}
      {out.words.length > 0 && <ul className="stack tight">{out.words.map((w) => <li key={w.hanzi}><button className="row" onClick={() => setWord(w.hanzi)}><span className="zh" style={{ fontSize: '1.2rem' }}>{w.hanzi}</span><Pinyin p={w.pinyin} /><span className="muted">{w.vi}</span></button></li>)}</ul>}
      {to === 'zh' && [...out.hanzi].length <= 40 && !speak && <button className="btn soft sm" onClick={() => setSpeak(true)}>Luyện nói câu này</button>}
      {speak && <SpeakPad text={out.hanzi} pinyin={out.pinyin} />}
    </section>}
    {hits && (hits.length ? <ul className="list">{hits.map(({ h, e }) => <li key={h} className="item"><button className="grow row" onClick={() => setWord(h)}><span className="zh" style={{ fontSize: '1.3rem', minWidth: 56 }}>{h}</span><span className="grow"><Pinyin p={e[0]} /><br /><span className="small">{e[1]}</span></span></button></li>)}</ul> : <p className="muted">Không tìm thấy trong từ điển. Hãy thử từng từ ngắn.</p>)}
    <WordSheet h={word} onClose={() => setWord(null)} />
  </>
}

interface Dia { title: string; scene: string; lines: Array<{ who: string; hanzi: string; pinyin: string; vi: string }> }
function Make({ ready }: { ready: boolean }) {
  const { level } = useSettings()
  const [topic, setTopic] = useState('')
  const [lv, setLv] = useState<string>(level)
  const [d, setD] = useState<Dia | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const run = async () => { setBusy(true); setErr(null); try { setD(await api<Dia>('/api/ai/dialogue', { json: { topic, level: lv }, timeout: 90_000 })) } catch (e) { setErr(errorText(e)) } finally { setBusy(false) } }
  return <>
    <label className="field"><span>Chủ đề</span><input value={topic} maxLength={200} onChange={(e) => setTopic(e.target.value)} placeholder="Ví dụ: xin nghỉ phép với quản lý" /></label>
    <label className="field"><span>Trình độ</span><select value={lv} onChange={(e) => setLv(e.target.value)}>{[['goc', 'Mất gốc'], ['hsk1', 'HSK 1'], ['hsk2', 'HSK 2'], ['hsk3', 'HSK 3'], ['hsk4', 'HSK 4'], ['hsk5', 'HSK 5'], ['hsk6', 'HSK 6'], ['xuong', 'Công xưởng']].map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
    <button className="btn" disabled={!ready || !topic.trim() || busy} onClick={() => void run()}>{busy ? <><span className="spin" />Đang soạn</> : 'Tạo hội thoại'}</button>
    {err && <p className="note bad" role="alert">{err}</p>}
    {d && <><h2>{d.title}</h2><p className="muted">{d.scene}</p>{d.lines.map((l, i) => <section key={i} className="card row" style={{ alignItems: 'flex-start' }}><div className="grow"><p className="small muted"><b>{l.who}</b></p><p className="zh" style={{ fontSize: '1.3rem' }}>{l.hanzi}</p><Pinyin p={l.pinyin} /><p className="muted">{l.vi}</p></div><Say u={{ text: l.hanzi, pinyin: l.pinyin }} /></section>)}<p className="small muted">Hội thoại do AI soạn, không thuộc giáo trình. Nếu thấy chỗ nào lạ, hãy hỏi lại Gia sư hoặc người bản xứ.</p></>}
  </>
}
