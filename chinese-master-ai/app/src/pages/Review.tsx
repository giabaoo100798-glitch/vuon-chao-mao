import { dueCards, isMature, newCard, previewIntervals, type ReviewGrade, type SrsCard, type Word } from '@cma/core'
import { Plus, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { play } from '../lib/audio.ts'
import { getIndex, getLevelWords, getWords } from '../lib/content.ts'
import { addWord, cardOf, cards, gradeWord, remove, settings, useStore } from '../lib/store.ts'
import { Bar, Loading, Page, Pinyin, Say, SentenceView, Sheet, Tian, toast, useLoad, WordSheet, wordSound } from '../ui/kit.tsx'

const MAX = 40
export function Review() {
  const all = useStore(cards)
  const due = dueCards(all)
  const [open, setOpen] = useState<string | null>(null)
  const [filter, setFilter] = useState<'tat' | 'kho' | 'thuoc'>('tat')
  const [n, setN] = useState(40)
  const { data: idx } = useLoad(getIndex, [])
  const list = [...all].filter((c) => (filter === 'kho' ? c.lapses >= 2 : filter === 'thuoc' ? isMature(c) : true)).sort((a, b) => a.due - b.due)
  const suggest = async () => {
    const { words } = await getLevelWords(settings().level)
    const fresh = words.filter((w) => !cardOf(w.h)).slice(0, 10)
    fresh.forEach((w) => addWord(w.h))
    toast(fresh.length ? `Đã thêm ${fresh.length} từ mới` : 'Bạn đã thêm hết từ của cấp này')
  }
  return (
    <Page title="Ôn tập" right={<Link to="/tu-dien" className="icon" aria-label="Tra từ điển"><Search size={23} /></Link>}>
      <section className="card stack">
        <div className="figs"><div className="fig"><b>{due.length}</b><span>đến hạn</span></div><div className="fig"><b>{all.filter((c) => c.reps > 0).length}</b><span>đã học</span></div><div className="fig"><b>{all.filter(isMature).length}</b><span>thuộc lâu</span></div></div>
        {due.length > 0 ? <Link className="btn full" to="/on-tap/the">Ôn {Math.min(due.length, MAX)} từ</Link> : <p className="muted">{all.length ? 'Hôm nay đã ôn xong. Học thêm từ mới nhé.' : 'Sổ còn trống. Từ trong các bài đã học sẽ tự vào đây.'}</p>}
        <button className="btn soft full" onClick={() => void suggest()}><Plus size={19} />Thêm 10 từ mới</button>
      </section>
      {all.length > 0 && <>
        <div className="chips">{([['tat', 'Tất cả'], ['kho', 'Hay quên'], ['thuoc', 'Thuộc lâu']] as const).map(([k, t]) => <button key={k} className="chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>{t}</button>)}</div>
        <ul className="list">{list.slice(0, n).map((c) => { const e = idx?.words[c.word]; return <li key={c.word} className="item"><button className="grow row" onClick={() => setOpen(c.word)}><span className="zh" style={{ fontSize: '1.3rem', minWidth: 56 }}>{c.word}</span><span className="grow small">{e && <><Pinyin p={e[0]} /><br />{e[1]}</>}</span><span className="small muted">{when(c)}</span></button></li> })}{!list.length && <li className="item muted">Chưa có từ nào ở nhóm này.</li>}</ul>
        {list.length > n && <button className="btn quiet" onClick={() => setN(n + 100)}>Xem thêm</button>}
      </>}
      <WordSheet h={open} onClose={() => setOpen(null)} />
    </Page>
  )
}
const when = (c: SrsCard) => { const d = c.due - Date.now(); return d <= 0 ? 'đến hạn' : d < 86400e3 ? 'hôm nay' : `${Math.ceil(d / 86400e3)} ngày` }

export function Cards() {
  const [queue, setQueue] = useState(() => dueCards(cards()).slice(0, MAX).map((c) => c.word))
  const [total] = useState(queue.length)
  const [n, setN] = useState(0)
  const [shown, setShown] = useState(false)
  const [forgot, setForgot] = useState(0)
  const [menu, setMenu] = useState(false)
  const { data, error, retry } = useLoad(async () => new Map((await getWords(queue)).map((w) => [w.h, w])), [])
  const h = queue[0]
  const w = h ? data?.get(h) : undefined
  const card = h ? cardOf(h) : undefined
  const gaps = useMemo(() => (h ? previewIntervals(card ?? newCard(h)) : null), [h, card])
  // Nửa số thẻ hỏi chiều Việt → Trung để luyện nhớ chủ động.
  const reverse = !!card && card.reps > 1 && (card.reps + h!.codePointAt(0)!) % 2 === 1
  useEffect(() => { if (w && (shown || !reverse)) void play(wordSound(w)).catch(() => {}) }, [w, shown, reverse])
  useEffect(() => { if (data && h && !data.has(h)) setQueue((q) => q.slice(1)) }, [data, h])
  if (!data) return <Page title="Ôn từ" back="/on-tap"><Loading error={error} retry={retry} /></Page>
  if (!h || !w) return (
    <Page title="Ôn từ" back="/on-tap"><div className="empty"><Tian text="很好" size={84} /><h2>{total ? `Xong ${total} từ!` : 'Không có từ nào đến hạn'}</h2>{total > 0 && <p className="muted">Nhớ ngay {total - forgot} từ, cần học lại {forgot} từ.</p>}<Link className="btn" to="/">Về trang chính</Link><RestDue /></div></Page>
  )
  const grade = (g: ReviewGrade) => {
    const c = gradeWord(h, g)
    const first = !queue.slice(1).includes(h)
    if (g === 1) setForgot(forgot + 1)
    setShown(false)
    // Từ quên hoặc còn trong bước học ngắn sẽ quay lại trong phiên này.
    const again = first && c.due - Date.now() < 15 * 60e3
    setQueue((q) => { const r = q.slice(1); if (again) r.splice(Math.min(r.length, g === 1 ? 4 : 9), 0, h); return r })
    if (!again) setN(n + 1)
  }
  return (
    <Page title={`Còn ${queue.length} từ`} back="/on-tap" right={<button className="btn quiet" onClick={() => setMenu(true)}>Bỏ từ này</button>}>
      <Bar v={n} of={total} label="Tiến độ ôn tập" />
      <CardFace w={w} shown={shown} reverse={reverse} />
      <div className="foot">
        {!shown ? <button className="btn full" onClick={() => setShown(true)}>Hiện đáp án</button>
          : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 8 }}>{([[1, 'Quên', 'red'], [2, 'Khó', 'line'], [3, 'Nhớ', ''], [4, 'Dễ', 'soft']] as const).map(([g, t, c]) => <button key={g} className={`btn ${c}`} style={{ flexDirection: 'column', gap: 0, padding: '8px 4px' }} onClick={() => grade(g)}>{t}<span style={{ fontSize: '.75rem', fontWeight: 500 }}>{gaps![g]}</span></button>)}</div>}
      </div>
      <Sheet open={menu} onClose={() => setMenu(false)} label={`Bỏ ${h} khỏi sổ?`}><div className="stack"><p>Từ này sẽ không được nhắc ôn nữa. Bạn có thể thêm lại từ Từ điển.</p><button className="btn red full" onClick={() => { remove('card', h); setMenu(false); setShown(false); setQueue(queue.filter((x) => x !== h)); setN(n + 1) }}>Bỏ khỏi sổ ôn tập</button></div></Sheet>
    </Page>
  )
}
function RestDue() { const d = useStore(() => dueCards(cards()).length); return d > 0 ? <button className="btn soft" onClick={() => location.reload()}>Ôn tiếp {Math.min(d, MAX)} từ</button> : null }
function CardFace({ w, shown, reverse }: { w: Word; shown: boolean; reverse: boolean }) {
  return (
    <section className="card stack" style={{ minHeight: 320, alignContent: 'center', justifyItems: 'center', textAlign: 'center', gap: 16 }} aria-live="polite">
      {reverse && !shown ? <><p className="muted small">Nói to từ tiếng Trung có nghĩa</p><p style={{ fontSize: '1.5rem', fontWeight: 600 }}>{w.vi}</p></> : <><Tian text={w.h} size={w.h.length > 3 ? 62 : 92} /><Say u={wordSound(w)} big /></>}
      {shown && <><span style={{ fontSize: '1.3rem' }}><Pinyin p={w.p} /></span><p style={{ fontSize: '1.125rem', fontWeight: 600 }}>{w.vi}</p>{w.hv && <p className="muted small">Hán Việt: {w.hv}</p>}<div style={{ textAlign: 'left', width: '100%' }} className="stack">{w.ex[0] && <SentenceView s={w.ex[0]} hit={w.h} />}<p className="small muted">{w.mem}</p></div></>}
    </section>
  )
}
