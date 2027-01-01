import { isPunct, plain, type Lesson, type Word } from '@cma/core'
import { BookPlus, BookText, Check, ChevronRight, ClipboardCheck, GraduationCap, MessagesSquare, Mic, PenLine, Play, Volume2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { play, stopAudio } from '../lib/audio.ts'
import { findLesson, getStrokes, getWords } from '../lib/content.ts'
import { addWord, cardOf, lessonOf, setSettings, touchLesson, useSettings, useStore } from '../lib/store.ts'
import { Loading, Page, Pinyin, Say, SaySyllable, SentenceView, sentenceSound, Tian, toast, useLoad, WordBody, wordSound } from '../ui/kit.tsx'
import { SpeakPad } from '../ui/SpeakPad.tsx'
import { WritePad } from '../ui/WritePad.tsx'

type Step = 'am' | 'tu' | 'them' | 'ngu-phap' | 'hoi-thoai' | 'viet' | 'noi'
const STEP: Record<Step, [string, typeof Mic]> = {
  am: ['Luyện âm', Volume2], tu: ['Từ vựng', BookText], them: ['Từ mới trong câu', BookPlus], 'ngu-phap': ['Ngữ pháp', GraduationCap], 'hoi-thoai': ['Hội thoại', MessagesSquare], viet: ['Viết chữ', PenLine], noi: ['Luyện nói', Mic],
}
const stepsOf = (l: Lesson): Step[] => [...(l.sounds ? ['am' as const] : []), ...(l.words.length ? ['tu' as const] : []), ...(l.extra?.length ? ['them' as const] : []), ...(l.grammar.length ? ['ngu-phap' as const] : []), ...(l.dialogue ? ['hoi-thoai' as const] : []), ...(l.words.length ? ['viet' as const, 'noi' as const] : [])]

export function LessonPage() {
  const { id = '' } = useParams()
  const [q, setQ] = useSearchParams()
  const { data, error, retry } = useLoad(async () => {
    const f = await findLesson(id)
    if (!f) throw new Error('Không tìm thấy bài học này.')
    return { ...f, words: await getWords(f.lesson.words), extra: await getWords(f.lesson.extra ?? []) }
  }, [id])
  const p = useStore(() => lessonOf(id))
  if (!data) return <Page title="Bài học" back="/hoc"><Loading error={error} retry={retry} /></Page>
  const { lesson, level, words, extra, next } = data
  const steps = stepsOf(lesson)
  const step = q.get('phan') as Step | null
  const go = (s: Step | null) => { if (step) touchLesson(id, step); setQ(s ? { phan: s } : {}, { replace: !!step && !!s }); scrollTo(0, 0) }

  if (step && steps.includes(step)) {
    const after = steps[steps.indexOf(step) + 1]
    return (
      <Page title={STEP[step][0]} back={`/bai/${id}`}>
        {step === 'am' && <Sounds l={lesson} />}
        {step === 'tu' && <Words words={words} onEnd={() => touchLesson(id, 'tu')} />}
        {step === 'them' && <><p className="muted">Những từ này có trong câu mẫu và hội thoại của bài. Xem qua trước để đọc câu nào cũng hiểu.</p><Words words={extra} onEnd={() => touchLesson(id, 'them')} /></>}
        {step === 'ngu-phap' && lesson.grammar.map((g, i) => <section key={i} className="card stack"><h2>{g.title}</h2><p>{g.body}</p>{g.ex.map((s, k) => <SentenceView key={k} s={s} />)}</section>)}
        {step === 'hoi-thoai' && <DialogueView l={lesson} />}
        {step === 'viet' && <Writing words={words} />}
        {step === 'noi' && <Speaking l={lesson} words={words} />}
        <div className="foot">{after ? <button className="btn full" onClick={() => go(after)}>Tiếp: {STEP[after][0]}</button> : <Link className="btn full" to={`/kiem-tra/bai/${id}`} onClick={() => touchLesson(id, step)}>Làm bài kiểm tra</Link>}</div>
      </Page>
    )
  }
  return (
    <Page title={`${level.name} · Bài ${level.lessons.findIndex((l) => l.id === id) + 1}`} back={`/hoc/${level.id}`}>
      <div className="stack"><h1>{lesson.title}</h1><p className="zh muted" style={{ fontSize: '1.25rem' }}>{lesson.zh}</p></div>
      <section className="card stack"><h2>Sau bài này bạn sẽ</h2><ul className="stack tight">{lesson.goals.map((g) => <li key={g} className="row" style={{ alignItems: 'flex-start' }}><Check size={19} color="var(--jade)" style={{ flex: 'none', marginTop: 3 }} /><span>{g}</span></li>)}</ul></section>
      <ol className="list">
        {steps.map((s) => { const [t, Icon] = STEP[s]; return <li key={s} className="item" style={{ padding: 0 }}><button className="item" onClick={() => go(s)}><Icon size={22} /><span className="grow"><b>{t}</b>{(s === 'tu' || s === 'them') && <span className="muted small"> · {(s === 'tu' ? words : extra).length} từ</span>}</span>{p?.steps.includes(s) ? <Check size={20} color="var(--jade)" aria-label="Đã học" /> : <ChevronRight size={20} />}</button></li> })}
        <li className="item" style={{ padding: 0 }}><Link className="item" to={`/kiem-tra/bai/${id}`}><ClipboardCheck size={22} /><span className="grow"><b>Kiểm tra</b><span className="muted small"> · cần 70 điểm{p?.best ? `, cao nhất ${p.best}` : ''}</span></span>{p?.done ? <Check size={20} color="var(--jade)" aria-label="Đã đạt" /> : <ChevronRight size={20} />}</Link></li>
      </ol>
      {p?.done && next && <Link className="btn soft full" to={`/bai/${next}`}>Sang bài tiếp theo</Link>}
      <div className="foot"><button className="btn full" onClick={() => go(steps.find((s) => !p?.steps.includes(s)) ?? steps[0]!)}>{p?.steps.length ? 'Học tiếp' : 'Bắt đầu'}</button></div>
    </Page>
  )
}

function Sounds({ l }: { l: Lesson }) {
  return <>{l.sounds!.map((s, i) => <section key={i} className="card stack"><h2>{s.label}</h2><p>{s.note}</p><div className="chips">{s.items.map((x, k) => <SaySyllable key={k} s={x} />)}</div></section>)}<p className="muted small">Chạm để nghe giọng người bản xứ. Nghe 2–3 lần rồi đọc theo thành tiếng.</p></>
}

/** Học lần lượt từng từ; mỗi từ đã xem được đưa vào sổ ôn tập. */
export function Words({ words, onEnd }: { words: Word[]; onEnd?: () => void }) {
  const [i, setI] = useState(0)
  const [list, setList] = useState(false)
  const w = words[i]
  useEffect(() => { if (w && !list) { addWord(w.h); void play(wordSound(w)).catch(() => {}) } }, [w, list])
  useEffect(() => { if (i === words.length - 1) onEnd?.() }, [i, words.length, onEnd])
  if (!w) return null
  return (
    <>
      <div className="row between"><p className="muted">{list ? `${words.length} từ` : `Từ ${i + 1} / ${words.length}`}</p><button className="btn quiet" onClick={() => { stopAudio(); setList(!list) }}>{list ? 'Học từng từ' : 'Xem danh sách'}</button></div>
      {list ? <WordList words={words} onPick={(k) => { setI(k); setList(false) }} /> : <>
        <section className="card" key={w.h}><WordBody w={w} /></section>
        <div className="row"><button className="btn line grow" disabled={i === 0} onClick={() => setI(i - 1)}>Từ trước</button><button className="btn soft grow" disabled={i === words.length - 1} onClick={() => setI(i + 1)}>Từ sau</button></div>
        {i === words.length - 1 && <p className="note good">Bạn đã xem hết {words.length} từ. Chúng đã nằm trong sổ ôn tập và sẽ được nhắc lại đúng lúc.</p>}
      </>}
    </>
  )
}
export function WordList({ words, onPick }: { words: Word[]; onPick: (i: number) => void }) {
  return <ul className="list">{words.map((w, i) => <li key={w.h} className="item"><button className="grow row" onClick={() => onPick(i)}><span className="zh" style={{ fontSize: '1.375rem', minWidth: 58 }}>{w.h}</span><span className="grow"><Pinyin p={w.p} /><br /><span className="small">{w.vi}</span></span></button><Say u={wordSound(w)} /></li>)}</ul>
}

function DialogueView({ l }: { l: Lesson }) {
  const d = l.dialogue!
  const { pinyin } = useSettings()
  const [vi, setVi] = useState(true)
  const [at, setAt] = useState<number | null>(null)
  const live = useRef(false)
  useEffect(() => () => { live.current = false; stopAudio() }, [])
  const all = async () => {
    if (live.current) { live.current = false; stopAudio(); setAt(null); return }
    live.current = true
    for (let i = 0; i < d.lines.length && live.current; i++) {
      setAt(i)
      try { await play(sentenceSound(d.lines[i]!.s)) } catch (e) { toast((e as Error).message); break }
      await new Promise((r) => setTimeout(r, 350))
    }
    live.current = false
    setAt(null)
  }
  return (
    <>
      <p className="muted">{d.scene}</p>
      <div className="chips"><button className="chip on" onClick={() => void all()}><Play size={16} />{at === null ? 'Nghe cả đoạn' : 'Dừng'}</button><button className="chip" aria-pressed={pinyin} onClick={() => setSettings({ pinyin: !pinyin })}>Pinyin</button><button className="chip" aria-pressed={vi} onClick={() => setVi(!vi)}>Tiếng Việt</button></div>
      {d.lines.map((x, i) => <section key={i} className="card" style={at === i ? { outline: '2px solid var(--jade)' } : undefined}><p className="small muted"><b>{x.who}</b></p><SentenceView s={x.s} hideVi={!vi} /></section>)}
    </>
  )
}

function Writing({ words }: { words: Word[] }) {
  const chars = [...new Set(words.flatMap((w) => [...w.h]))].filter((c) => /\p{Script=Han}/u.test(c))
  const [c, setC] = useState(chars[0]!)
  const [ok, setOk] = useState<Set<string>>(new Set())
  // Tải sẵn nét của cả bài để đổi chữ là hiện ngay.
  useEffect(() => { for (const x of chars) void getStrokes(x).catch(() => {}) }, [chars.join('')]) // eslint-disable-line react-hooks/exhaustive-deps
  const w = words.find((x) => x.h.includes(c))!
  return (
    <>
      <div className="scrollx">{chars.map((x) => <button key={x} className="chip zh" aria-pressed={x === c} onClick={() => setC(x)}>{x}{ok.has(x) && <Check size={14} />}</button>)}</div>
      <p><span className="zh">{w.h}</span> <Pinyin p={w.p} /> <span className="muted">– {w.vi}</span></p>
      <WritePad c={c} onScore={(s) => { if (s >= 60) setOk(new Set([...ok, c])) }} />
      <Link className="link small" to={`/viet/${encodeURIComponent(c)}`}>Xem bộ thủ và cấu tạo chữ {c}</Link>
    </>
  )
}

function Speaking({ l, words }: { l: Lesson; words: Word[] }) {
  const items = [
    ...words.map((w) => ({ text: w.h, pinyin: w.p, vi: w.vi, a: w.a })),
    ...[...(l.dialogue?.lines.map((x) => x.s) ?? []), ...l.grammar.flatMap((g) => g.ex)].map((s) => ({ text: plain(s), pinyin: s.p.filter((_, i) => !isPunct(s.w[i]!)).join(' '), vi: s.vi, a: undefined })),
  ].filter((x) => [...x.text].length <= 30)
  return <SpeakList items={items} />
}
export function SpeakList({ items }: { items: Array<{ text: string; pinyin: string; vi: string; a?: string | undefined }> }) {
  const [i, setI] = useState(0)
  const x = items[i]
  if (!x) return <p className="muted">Chưa có câu để luyện.</p>
  return (
    <>
      <p className="muted">{i + 1} / {items.length}</p>
      <section className="card stack" style={{ justifyItems: 'center', textAlign: 'center' }}>
        {x.text.length <= 4 ? <Tian text={x.text} size={72} /> : <p className="zh" style={{ fontSize: '1.625rem', lineHeight: 1.4 }}>{x.text}</p>}
        <Pinyin p={x.pinyin} /><p className="muted">{x.vi}</p>
        <div className="row"><Say u={x} big /><Say u={x} slow /></div>
      </section>
      <SpeakPad key={i} text={x.text} pinyin={x.pinyin} />
      <div className="row"><button className="btn line grow" disabled={i === 0} onClick={() => setI(i - 1)}>Trước</button><button className="btn soft grow" disabled={i === items.length - 1} onClick={() => setI(i + 1)}>Câu sau</button></div>
    </>
  )
}
export const learnt = (h: string) => (cardOf(h)?.reps ?? 0) > 0
