import { gradeChoice, gradeOrder, gradeTranslationOffline, lessonSource, makeQuiz, type Graded, type LevelId, type Question, type QuestionKind, type QuizSource } from '@cma/core'
import { Check, RotateCcw, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { api, getSession } from '../lib/api.ts'
import { play } from '../lib/audio.ts'
import { findLesson, getIndex, getLessons, getLevelWords, getPack, getWords } from '../lib/content.ts'
import { buzz } from '../lib/native.ts'
import { noteMistake, PASS, saveQuiz, settings } from '../lib/store.ts'
import { Bar, Loading, Page, Pinyin, Say, toast, useLoad } from '../ui/kit.tsx'
import { SpeakPad } from '../ui/SpeakPad.tsx'

export const KIND: Record<QuestionKind, string> = { 'trac-nghiem': 'Trắc nghiệm', nghe: 'Nghe', 'dien-tu': 'Điền từ', 'sap-xep': 'Sắp xếp câu', dich: 'Dịch câu', noi: 'Nói' }
interface Loaded { title: string; ref: string; back: string; count: number; source: QuizSource; level: LevelId; next?: string | null; audio: Map<string, string | undefined> }

async function loadSource(type: string, id: string, n?: string): Promise<Loaded> {
  const audioOf = (s: QuizSource) => new Map(s.words.map((w) => [w.h, w.a]))
  if (type === 'bai') {
    const f = await findLesson(id)
    if (!f) throw new Error('Không tìm thấy bài học này.')
    const source = lessonSource(f.lesson, await getWords(f.lesson.words), (await getLevelWords(f.level.id)).words.slice(0, 160))
    return { title: f.lesson.title, ref: `bai:${id}`, back: `/bai/${id}`, count: 12, source, level: f.level.id, next: f.next, audio: audioOf(source) }
  }
  const info = (await getIndex()).levels.find((l) => l.id === id)
  if (!info) throw new Error('Không có cấp học này.')
  const all = (await getLevelWords(info.id)).words
  if (type === 'goi') {
    const source = { words: await getPack(info.id, Number(n)), sentences: [], pool: all.slice(0, 200) }
    return { title: `${info.name} · Gói ${n}`, ref: `goi:${id}:${n}`, back: `/goi/${id}/${n}`, count: 14, source, level: info.id, next: null, audio: audioOf(source) }
  }
  const sentences = (await getLessons(info.id)).flatMap((l) => lessonSource(l, []).sentences)
  const source = { words: all, sentences, pool: [] }
  return { title: `Tổng hợp ${info.name}`, ref: `tong:${id}`, back: `/hoc/${id}`, count: 24, source, level: info.id, next: null, audio: audioOf(source) }
}

export function QuizPage() {
  const { type = '', id = '', n } = useParams()
  const [seed, setSeed] = useState(() => Date.now())
  const { data, error, retry } = useLoad(() => loadSource(type, id, n), [type, id, n])
  if (!data) return <Page title="Kiểm tra" back><Loading error={error} retry={retry} /></Page>
  return <Runner key={seed} q={data} questions={makeQuiz(data.source, data.count, seed)} again={() => setSeed(Date.now())} />
}

interface Done { q: Question; g: Graded; given: string }
function Runner({ q: meta, questions: init, again }: { q: Loaded; questions: Question[]; again: () => void }) {
  const [questions] = useState(init)
  const [i, setI] = useState(0)
  const [done, setDone] = useState<Done[]>([])
  const q = questions[i]
  const cur = done.length > i ? done[i]! : null
  const saved = useRef(false)
  const finish = (g: Graded, given: string) => {
    setDone((d) => (d.length > i ? d : [...d, { q: q!, g, given }]))
    void buzz(g.correct ? 'ok' : 'bad')
    if (!g.correct && q!.word && q!.kind !== 'noi') noteMistake(`tu:${q!.word}`)
  }
  const skip = () => { setDone((d) => [...d, { q: q!, g: { score: -1, correct: false }, given: '' }]); setI(i + 1) }
  const over = i >= questions.length
  const scored = done.filter((d) => d.g.score >= 0)
  const score = scored.length ? Math.round(scored.reduce((a, d) => a + d.g.score, 0) / scored.length) : 0
  useEffect(() => {
    if (!over || saved.current || !scored.length) return
    saved.current = true
    const byKind: Record<string, { n: number; score: number }> = {}
    for (const d of scored) { const b = (byKind[d.q.kind] ??= { n: 0, score: 0 }); b.n++; b.score += d.g.score }
    for (const b of Object.values(byKind)) b.score = Math.round(b.score / b.n)
    // Bỏ quá nửa số câu thì không tính là đã kiểm tra.
    if (scored.length * 2 >= questions.length) saveQuiz({ ref: meta.ref, title: meta.title, score, total: scored.length, byKind })
  }, [over, scored, score, meta, questions.length])

  if (!questions.length) return <Page title="Kiểm tra" back={meta.back}><div className="empty"><p>Phần này chưa đủ dữ liệu để tạo bài kiểm tra.</p></div></Page>
  if (over) return <Result meta={meta} done={done} score={score} scored={scored.length} again={again} />
  return (
    <Page title={meta.title} back={meta.back}>
      <div className="stack tight"><Bar v={i} of={questions.length} label="Tiến độ bài kiểm tra" /><p className="small muted">Câu {i + 1} / {questions.length} · {KIND[q!.kind]}</p></div>
      <QuestionView key={q!.id} q={q!} meta={meta} cur={cur} finish={finish} skip={skip} />
      {cur && <div className="foot stack" aria-live="polite">
        <div className={`note ${cur.g.correct ? 'good' : 'bad'}`}><p><b>{cur.g.correct ? (cur.g.score === 100 ? 'Chính xác!' : `Tốt – ${cur.g.score} điểm`) : q!.kind === 'noi' || q!.kind === 'dich' ? `${cur.g.score} điểm` : 'Chưa đúng'}</b></p>{cur.g.note && <p>{cur.g.note}</p>}<p><span className="muted">Giải thích:</span> {q!.explain}</p></div>
        <button className="btn full" autoFocus onClick={() => { setI(i + 1); scrollTo(0, 0) }}>{i === questions.length - 1 ? 'Xem kết quả' : 'Câu tiếp'}</button>
      </div>}
    </Page>
  )
}

function QuestionView({ q, meta, cur, finish, skip }: { q: Question; meta: Loaded; cur: Done | null; finish: (g: Graded, given: string) => void; skip: () => void }) {
  if (q.kind === 'sap-xep') return <Order q={q} cur={cur} finish={finish} />
  if (q.kind === 'dich') return <TranslateQ q={q} level={meta.level} cur={cur} finish={finish} />
  if (q.kind === 'noi') return (
    <div className="stack" style={{ gap: 18 }}>
      <h2>{q.prompt}</h2>
      <section className="card stack" style={{ textAlign: 'center', justifyItems: 'center' }}><p className="zh" style={{ fontSize: '1.625rem', lineHeight: 1.4 }}>{q.text}</p><Pinyin p={q.pinyin} /><p className="muted">{q.vi}</p></section>
      <SpeakPad text={q.text} pinyin={q.pinyin} onResult={(r) => finish({ score: r.total, correct: r.total >= PASS }, r.heardText ?? '')} />
      {!cur && <button className="btn quiet" onClick={skip}>Bỏ qua, tôi không nói được lúc này</button>}
    </div>
  )
  const a = q.audio && { ...q.audio, a: meta.audio.get(q.audio.text) }
  const zh = q.options.every((o) => /\p{Script=Han}/u.test(o))
  return (
    <div className="stack" style={{ gap: 18 }}>
      <h2>{q.prompt}</h2>
      {a ? <Listen u={a} /> : <section className="card stack" style={{ textAlign: 'center' }}>
        <p className={/\p{Script=Han}/u.test(q.text ?? '') ? 'zh' : ''} style={{ fontSize: '1.625rem', lineHeight: 1.45 }}>{q.text}</p>
        {q.kind === 'dien-tu' ? <p className="muted">{q.pinyin}</p> : q.pinyin && cur && <Pinyin p={q.pinyin} />}
      </section>}
      <div className="options">{q.options.map((o, k) => <button key={k} disabled={!!cur && k !== q.answer && cur.given !== o} className={`opt${zh ? ' zh' : ''}${cur ? (k === q.answer ? ' right' : cur.given === o ? ' wrong' : '') : ''}`} onClick={() => { if (!cur) { finish(gradeChoice(q, k), o); if (!q.audio && q.word) void play({ text: q.word, a: meta.audio.get(q.word) }).catch(() => {}) } }}>{o}</button>)}</div>
    </div>
  )
}
function Listen({ u }: { u: { text: string; pinyin: string; a: string | undefined } }) {
  useEffect(() => { void play(u).catch((e) => toast((e as Error).message)) }, [u.text]) // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="row" style={{ justifyContent: 'center', padding: '20px 0' }}><Say u={{ ...u }} big /><Say u={u} slow /></div>
}
function Order({ q, cur, finish }: { q: Question & { kind: 'sap-xep' }; cur: Done | null; finish: (g: Graded, given: string) => void }) {
  const [pick, setPick] = useState<number[]>([])
  return (
    <div className="stack" style={{ gap: 18 }}>
      <h2>{q.prompt}</h2><p style={{ fontSize: '1.125rem' }}>{q.vi}</p>
      <div className="slots" aria-label="Câu của bạn">{pick.map((t, k) => <button key={k} className="token" disabled={!!cur} onClick={() => setPick(pick.filter((_, x) => x !== k))}>{q.tokens[t]}</button>)}</div>
      <div className="chips">{q.tokens.map((t, k) => <button key={k} className="token" disabled={pick.includes(k) || !!cur} onClick={() => setPick([...pick, k])}>{t}</button>)}</div>
      {!cur && <button className="btn" disabled={pick.length !== q.tokens.length} onClick={() => { const t = pick.map((k) => q.tokens[k]!); finish(gradeOrder(q, t), t.join('')) }}>Kiểm tra</button>}
    </div>
  )
}
function TranslateQ({ q, level, cur, finish }: { q: Question & { kind: 'dich' }; level: LevelId; cur: Done | null; finish: (g: Graded, given: string) => void }) {
  const [t, setT] = useState('')
  const [busy, setBusy] = useState(false)
  const check = async () => {
    const offline = gradeTranslationOffline(q, t)
    const s = getSession()
    if (offline.score < 100 && s.token && s.features?.ai && navigator.onLine) {
      setBusy(true)
      try {
        const r = await api<{ score: number; correct: boolean; feedback: string; better: string }>('/api/ai/grade', { json: { source: q.source, dir: q.dir, reference: q.answer, answer: t, level: level === 'xuong' ? 'xuong' : settings().level }, timeout: 45_000 })
        return finish({ score: r.score, correct: r.correct, note: [r.feedback, r.better && `Nên nói: ${r.better}`].filter(Boolean).join(' ') }, t)
      } catch { /* dùng cách chấm ngoại tuyến */ } finally { setBusy(false) }
    }
    finish(offline, t)
  }
  return (
    <div className="stack" style={{ gap: 18 }}>
      <h2>{q.prompt}</h2>
      <section className="card stack tight"><p className={q.dir === 'zh-vi' ? 'zh' : ''} style={{ fontSize: q.dir === 'zh-vi' ? '1.5rem' : '1.1875rem' }}>{q.source}</p>{q.sourcePinyin && <Pinyin p={q.sourcePinyin} />}</section>
      <label className="field"><span>{q.dir === 'vi-zh' ? 'Câu tiếng Trung (chữ Hán)' : 'Câu tiếng Việt'}</span><textarea rows={2} lang={q.dir === 'vi-zh' ? 'zh-CN' : 'vi'} className={q.dir === 'vi-zh' ? 'zh' : ''} value={t} readOnly={!!cur} onChange={(e) => setT(e.target.value)} maxLength={300} /></label>
      {!cur && <div className="row"><button className="btn line" onClick={() => finish({ score: 0, correct: false }, '')} disabled={busy}>Chưa biết</button><button className="btn grow" disabled={!t.trim() || busy} onClick={() => void check()}>{busy ? <><span className="spin" />Đang chấm</> : 'Kiểm tra'}</button></div>}
    </div>
  )
}

function Result({ meta, done, score, scored, again }: { meta: Loaded; done: Done[]; score: number; scored: number; again: () => void }) {
  const pass = score >= PASS && scored * 2 >= done.length
  const wrong = done.filter((d) => d.g.score >= 0 && !d.g.correct)
  const kinds = [...new Set(done.map((d) => d.q.kind))].map((k) => { const x = done.filter((d) => d.q.kind === k && d.g.score >= 0); return { k, n: x.length, s: x.length ? Math.round(x.reduce((a, d) => a + d.g.score, 0) / x.length) : 0 } }).filter((x) => x.n)
  return (
    <Page title="Kết quả" back={meta.back}>
      <section className="card stack" style={{ textAlign: 'center' }}>
        <p className="score" style={{ fontSize: '3.5rem' }}>{score}</p>
        <h2>{scored * 2 < done.length ? 'Bạn đã bỏ qua quá nhiều câu nên chưa tính điểm' : pass ? (score >= 90 ? 'Xuất sắc!' : 'Đạt rồi!') : `Cần ${PASS} điểm để đạt`}</h2>
        <p className="muted">{meta.title} · đúng {done.filter((d) => d.g.correct).length} / {scored} câu{scored < done.length ? ` · bỏ qua ${done.length - scored}` : ''}</p>
      </section>
      <table><thead><tr><th>Dạng bài</th><th>Số câu</th><th>Điểm</th></tr></thead><tbody>{kinds.map((x) => <tr key={x.k}><td>{KIND[x.k]}</td><td>{x.n}</td><td>{x.s}</td></tr>)}</tbody></table>
      {wrong.length > 0 && <><h2>Câu cần xem lại</h2><ul className="stack">{wrong.map((d) => <li key={d.q.id} className="card stack tight"><p className="small muted">{KIND[d.q.kind]}</p>{d.given && <p className="row" style={{ gap: 8 }}><X size={17} color="var(--red)" aria-label="Bạn trả lời" /><span>{d.given}</span></p>}<p className="row" style={{ gap: 8, alignItems: 'flex-start' }}><Check size={17} color="var(--jade)" style={{ flex: 'none', marginTop: 4 }} aria-label="Đáp án" /><span>{d.q.explain}</span></p>{d.g.note && <p className="small muted">{d.g.note}</p>}</li>)}</ul></>}
      <div className="foot row"><button className="btn line grow" onClick={again}><RotateCcw size={18} />Làm lại</button>{pass && meta.next ? <Link className="btn grow" to={`/bai/${meta.next}`}>Bài tiếp theo</Link> : <Link className="btn grow" to={meta.back}>Xong</Link>}</div>
    </Page>
  )
}
