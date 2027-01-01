import { explainWrong, glossOf, gradeChoice, gradeOrder, gradeTranslationOffline, isReadable, lessonSentences, lessonSource, makeQuiz, type Gloss, type Graded, type LevelId, type Question, type QuestionKind, type QuizSource } from '@cma/core'
import { Check, RotateCcw, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { api, getSession } from '../lib/api.ts'
import { play } from '../lib/audio.ts'
import { findLesson, getIndex, getLessons, getPack, getTaught, getWords } from '../lib/content.ts'
import { buzz } from '../lib/native.ts'
import { cards, noteMistake, PASS, saveQuiz, settings } from '../lib/store.ts'
import { Bar, Loading, Page, Pinyin, Say, SentenceText, sentenceSound, SentenceView, toast, useLoad } from '../ui/kit.tsx'
import { SpeakPad } from '../ui/SpeakPad.tsx'

export const KIND: Record<QuestionKind, string> = { 'trac-nghiem': 'Trắc nghiệm', nghe: 'Nghe', 'dien-tu': 'Điền từ', 'sap-xep': 'Sắp xếp câu', dich: 'Dịch câu', noi: 'Nói' }
interface Loaded { title: string; ref: string; back: string; count: number; source: QuizSource; level: LevelId; next?: string | null; audio: Map<string, string | undefined>; find: (h: string) => Gloss | undefined; /** Từ người học đã gặp: trong bài này hoặc trong sổ ôn. */ met: Set<string> }

async function loadSource(type: string, id: string, n?: string): Promise<Loaded> {
  const audioOf = async (s: QuizSource) => new Map([...s.words, ...(await getWords([...new Set([...s.sentences.flatMap((x) => x.w), ...(s.pool ?? []).map((x) => x.h)])]))].map((w) => [w.h, w.a]))
  const met = (...more: string[][]) => new Set([...cards().map((c) => c.word), ...more.flat()])
  const { words: dict, levels } = await getIndex()
  const find = (h: string) => { const e = dict[h]; return e && { h, p: e[0], vi: e[1] } }
  if (type === 'bai') {
    const f = await findLesson(id)
    if (!f) throw new Error('Không tìm thấy bài học này.')
    const source = lessonSource(f.lesson, await getWords(f.lesson.words), await getTaught(f.level.id, id))
    return { title: f.lesson.title, ref: `bai:${id}`, back: `/bai/${id}`, count: 12, source, level: f.level.id, next: f.next, audio: await audioOf(source), find, met: met(f.lesson.words, f.lesson.extra ?? []) }
  }
  const info = levels.find((l) => l.id === id)
  if (!info) throw new Error('Không có cấp học này.')
  const taught = await getTaught(info.id)
  if (type === 'goi') {
    // Gói từ: chỉ dùng câu ví dụ mà mọi từ đều đã có trong bài học, trong gói này hoặc trong sổ ôn của người học.
    const words = await getPack(info.id, Number(n))
    const known = new Set([...taught, ...words].map((w) => w.h).concat(cards().map((c) => c.word)))
    const source = { words, sentences: words.flatMap((w) => w.ex).filter((s) => isReadable(s, known)), pool: taught, level: info.id }
    return { title: `${info.name} · Gói ${n}`, ref: `goi:${id}:${n}`, back: `/goi/${id}/${n}`, count: 14, source, level: info.id, next: null, audio: await audioOf(source), find, met: met(words.map((w) => w.h)) }
  }
  const lessons = await getLessons(info.id)
  const source = { words: await getWords([...new Set(lessons.flatMap((l) => l.words))]), sentences: lessons.flatMap(lessonSentences), pool: taught, level: info.id }
  return { title: `Tổng hợp ${info.name}`, ref: `tong:${id}`, back: `/hoc/${id}`, count: 24, source, level: info.id, next: null, audio: await audioOf(source), find, met: met() }
}

export function QuizPage() {
  const { type = '', id = '', n } = useParams()
  const [seed, setSeed] = useState(() => Date.now())
  const { data, error, retry } = useLoad(() => loadSource(type, id, n), [type, id, n])
  if (!data) return <Page title="Kiểm tra" back><Loading error={error} retry={retry} /></Page>
  return <Runner key={seed} q={data} questions={makeQuiz(data.source, data.count, seed)} again={() => setSeed(Date.now())} />
}

interface Done { q: Question; g: Graded; given: string; /** Đã được Gia sư AI chấm. */ ai?: boolean }
function Runner({ q: meta, questions: init, again }: { q: Loaded; questions: Question[]; again: () => void }) {
  const [questions] = useState(init)
  const [i, setI] = useState(0)
  const [done, setDone] = useState<Done[]>([])
  const q = questions[i]
  const cur = done.length > i ? done[i]! : null
  const saved = useRef(false)
  const why = useRef<HTMLDivElement>(null)
  useEffect(() => { if (cur) why.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [cur])
  const finish = (g: Graded, given: string, ai = false) => {
    setDone((d) => (d.length > i ? d : [...d, { q: q!, g, given, ai }]))
    void buzz(g.correct ? 'ok' : 'bad')
    if (!g.correct && q!.word && q!.kind !== 'noi') noteMistake(`tu:${q!.word}`)
  }
  /** Khi máy chỉ so chữ (không có Gia sư AI), người học được tự xác nhận bản dịch cùng nghĩa. */
  const accept = () => setDone((d) => d.map((x, k) => (k === i ? { ...x, g: { score: 80, correct: true, note: 'Bạn tự xác nhận câu của mình cùng nghĩa với câu mẫu.' } } : x)))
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
      {cur && <>
        <div ref={why} aria-live="polite" style={{ scrollMarginBottom: 110 }} className={`note ${cur.g.correct ? 'good' : 'bad'}`}><p><b>{cur.g.correct ? (cur.g.score === 100 ? 'Chính xác!' : `Tốt – ${cur.g.score} điểm`) : q!.kind === 'noi' || q!.kind === 'dich' ? `${cur.g.score} điểm` : 'Chưa đúng'}</b></p>{cur.g.note && <p>{cur.g.note}</p>}{q!.kind === 'noi' ? null : cur.g.correct ? <div className="stack why">{q!.s ? <SentenceCard q={q!} meta={meta} /> : <p><span className="muted">Giải thích:</span> {q!.explain}</p>}</div> : <Wrong d={cur} meta={meta} />}</div>
        {q!.kind === 'dich' && !cur.g.correct && !cur.ai && cur.given.trim() && <button className="btn line full" onClick={accept}>Câu của tôi cùng nghĩa, tính là đúng</button>}
        <div className="foot"><button className="btn full" onClick={() => { setI(i + 1); scrollTo(0, 0) }}>{i === questions.length - 1 ? 'Xem kết quả' : 'Câu tiếp'}</button></div>
      </>}
    </Page>
  )
}

/** Chỉ rõ sai ở đâu, sửa thế nào, kèm câu đúng để nghe và nghĩa từng từ. */
function Wrong({ d, meta }: { d: Done; meta: Loaded }) {
  const x = explainWrong(d.q, d.given, meta.find)
  return (
    <div className="stack why">
      {x.where.length > 0 && <div><h3><X size={17} color="var(--red)" />Sai ở đâu</h3>{x.where.map((t) => <p key={t}>{t}</p>)}</div>}
      <div><h3><Check size={17} color="var(--jade)" />Sửa thế nào</h3>{x.fix.map((t) => <p key={t}>{t}</p>)}</div>
      {d.q.s && <SentenceCard q={d.q} meta={meta} />}
    </div>
  )
}
const GlossList = ({ list, meta }: { list: Gloss[]; meta: Loaded }) => (
  <ul className="gloss">{list.map((g) => <li key={g.h}><Say u={{ text: g.h, pinyin: g.p, a: meta.audio.get(g.h) }} /><span><span className="zh">{g.h}</span> <Pinyin p={g.p} /> <span className="small">{g.vi}</span></span></li>)}</ul>
)
/** Câu đầy đủ: nghe cả câu, pinyin, nghĩa, rồi cách đọc và nghĩa từng từ. */
function SentenceCard({ q, meta }: { q: Question; meta: Loaded }) {
  return <div className="card stack"><SentenceView s={q.s!} actions={<Say u={sentenceSound(q.s!)} slow />} /><GlossList list={glossOf(q.s!, meta.find).filter((g) => g.vi)} meta={meta} /></div>
}
/** Từ trong câu hỏi mà người học chưa gặp ở bài nào: cho biết luôn cách đọc và nghĩa. */
function NewWords({ q, meta }: { q: Question; meta: Loaded }) {
  const list = q.s ? glossOf(q.s, meta.find).filter((g) => g.vi && g.h !== q.word && !meta.met.has(g.h)) : []
  return list.length ? <section className="note stack" aria-label="Từ bạn chưa học"><h3>Từ bạn chưa học</h3><GlossList list={list} meta={meta} /></section> : null
}

function QuestionView({ q, meta, cur, finish, skip }: { q: Question; meta: Loaded; cur: Done | null; finish: (g: Graded, given: string, ai?: boolean) => void; skip: () => void }) {
  if (q.kind === 'sap-xep') return <Order q={q} meta={meta} cur={cur} finish={finish} />
  if (q.kind === 'dich') return <TranslateQ q={q} meta={meta} cur={cur} finish={finish} />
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
  const easy = meta.level === 'goc' || meta.level === 'hsk1'
  return (
    <div className="stack" style={{ gap: 18 }}>
      <h2>{q.prompt}</h2>
      {a ? <Listen u={a} /> : <section className="card stack" style={{ textAlign: 'center' }}>
        {q.kind === 'dien-tu' ? <><div className="blank"><SentenceText s={blanked(q)} /></div><p className="muted">{q.pinyin}</p></>
          : q.s ? <SentenceView s={q.s} hideVi actions={<Say u={sentenceSound(q.s)} slow />} /> : <><p className={/\p{Script=Han}/u.test(q.text ?? '') ? 'zh' : ''} style={{ fontSize: '1.625rem', lineHeight: 1.45 }}>{q.text}</p>{q.pinyin && (easy || cur) && <Pinyin p={q.pinyin} />}</>}
      </section>}
      {!cur && <NewWords q={q} meta={meta} />}
      <div className="options">{q.options.map((o, k) => <button key={k} disabled={!!cur && k !== q.answer && cur.given !== o} className={`opt${zh ? ' zh' : ''}${cur ? (k === q.answer ? ' right' : cur.given === o ? ' wrong' : '') : ''}`} onClick={() => { if (!cur) { finish(gradeChoice(q, k), o); if (!q.audio && q.word) void play({ text: q.word, a: meta.audio.get(q.word) }).catch(() => {}) } }}>{o}{zh && (easy || cur) && <> <Pinyin p={q.from[k]!.p} /></>}{!zh && !q.s && cur && (k === q.answer || cur.given === o) && <span className="muted small"> – <span className="zh">{q.from[k]!.h}</span> {q.from[k]!.p}</span>}</button>)}</div>
    </div>
  )
}
/** Câu điền từ với chỗ trống, các từ còn lại vẫn có pinyin và chạm để tra. */
const blanked = (q: Question) => ({ w: q.s!.w.map((w) => (w === q.word ? '＿＿' : w)), p: q.s!.p.map((p, i) => (q.s!.w[i] === q.word ? '' : p)) })
function Listen({ u }: { u: { text: string; pinyin: string; a: string | undefined } }) {
  useEffect(() => { void play(u).catch((e) => toast((e as Error).message)) }, [u.text]) // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="row" style={{ justifyContent: 'center', padding: '20px 0' }}><Say u={{ ...u }} big /><Say u={u} slow /></div>
}
function Order({ q, meta, cur, finish }: { q: Question & { kind: 'sap-xep' }; meta: Loaded; cur: Done | null; finish: (g: Graded, given: string, ai?: boolean) => void }) {
  const [pick, setPick] = useState<number[]>([])
  // Người mới thấy cả pinyin trên từng thẻ.
  const face = (t: string) => { const p = (meta.level === 'goc' || meta.level === 'hsk1') && q.s?.p[q.s.w.indexOf(t)]; return <>{p && <span className="py"><Pinyin p={p} /></span>}{t}</> }
  return (
    <div className="stack" style={{ gap: 18 }}>
      <h2>{q.prompt}</h2><p style={{ fontSize: '1.125rem' }}>{q.vi}</p>
      {!cur && <NewWords q={q} meta={meta} />}
      <div className="slots" aria-label="Câu của bạn">{pick.map((t, k) => <button key={k} className="token" disabled={!!cur} onClick={() => setPick(pick.filter((_, x) => x !== k))}>{face(q.tokens[t]!)}</button>)}</div>
      <div className="chips">{q.tokens.map((t, k) => <button key={k} className="token" disabled={pick.includes(k) || !!cur} onClick={() => setPick([...pick, k])}>{face(t)}</button>)}</div>
      {!cur && <button className="btn" disabled={pick.length !== q.tokens.length} onClick={() => { const t = pick.map((k) => q.tokens[k]!); finish(gradeOrder(q, t), t.join(' ')) }}>Kiểm tra</button>}
    </div>
  )
}
function TranslateQ({ q, meta, cur, finish }: { q: Question & { kind: 'dich' }; meta: Loaded; cur: Done | null; finish: (g: Graded, given: string, ai?: boolean) => void }) {
  const [t, setT] = useState('')
  const [busy, setBusy] = useState(false)
  const { level } = meta
  const check = async () => {
    const offline = gradeTranslationOffline(q, t)
    const s = getSession()
    if (offline.score < 100 && (s.own || (s.token && s.features?.ai)) && navigator.onLine) {
      setBusy(true)
      try {
        const r = await api<{ score: number; correct: boolean; feedback: string; better: string }>('/api/ai/grade', { json: { source: q.source, dir: q.dir, reference: q.answer, answer: t, level: level === 'xuong' ? 'xuong' : settings().level }, timeout: 45_000 })
        return finish({ score: r.score, correct: r.correct, note: [r.feedback, r.better && `Nên nói: ${r.better}`].filter(Boolean).join(' ') }, t, true)
      } catch { /* dùng cách chấm ngoại tuyến */ } finally { setBusy(false) }
    }
    finish(offline, t)
  }
  return (
    <div className="stack" style={{ gap: 18 }}>
      <h2>{q.prompt}</h2>
      <section className="card stack tight">{q.dir === 'zh-vi' ? <SentenceView s={q.s!} hideVi actions={<Say u={sentenceSound(q.s!)} slow />} /> : <p style={{ fontSize: '1.1875rem' }}>{q.source}</p>}</section>
      {!cur && <NewWords q={q} meta={meta} />}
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
      {wrong.length > 0 && <><h2>Câu cần xem lại</h2><ul className="stack">{wrong.map((d) => <li key={d.q.id} className="card stack tight"><p className="small muted">{KIND[d.q.kind]}</p>{d.given && <p className="row" style={{ gap: 8 }}><X size={17} color="var(--red)" aria-label="Bạn trả lời" /><span>{d.given}</span></p>}{d.q.kind === 'noi' ? <p>{d.q.explain}</p> : <Wrong d={d} meta={meta} />}{d.g.note && <p className="small muted">{d.g.note}</p>}</li>)}</ul></>}
      <div className="foot row"><button className="btn line grow" onClick={again}><RotateCcw size={18} />Làm lại</button>{pass && meta.next ? <Link className="btn grow" to={`/bai/${meta.next}`}>Bài tiếp theo</Link> : <Link className="btn grow" to={meta.back}>Xong</Link>}</div>
    </Page>
  )
}
