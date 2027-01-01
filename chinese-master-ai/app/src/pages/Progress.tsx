import { dayKey, describeError, isMature, streak, type Mistake, type QuizResult, type StudyEvent } from '@cma/core'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { getIndex } from '../lib/content.ts'
import { levelDone } from '../lib/plan.ts'
import { cards, list, settings, useStore } from '../lib/store.ts'
import { Bar, Page, useLoad } from '../ui/kit.tsx'
import { KIND } from './Quiz.tsx'

const EVENT: Record<StudyEvent['type'], string> = { 'hoc-tu': 'Học từ mới', 'on-tap': 'Ôn từ', 'bai-hoc': 'Hoàn thành bài', 'kiem-tra': 'Kiểm tra', noi: 'Luyện nói', viet: 'Viết chữ', 'gia-su': 'Trò chuyện với gia sư' }

/** Cột theo ngày; chạm hoặc rê để xem số chính xác. */
function Days({ data, goal }: { data: Array<{ key: string; n: number }>; goal: number }) {
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(340)
  const [hot, setHot] = useState<number | null>(null)
  useEffect(() => { const o = new ResizeObserver((e) => setW(e[0]!.contentRect.width)); o.observe(box.current!); return () => o.disconnect() }, [])
  const H = 150
  const top = 16
  const base = H - 22
  const max = Math.max(goal * 1.15, ...data.map((d) => d.n), 1)
  const step = w / data.length
  const bw = Math.min(24, step - 4)
  const y = (v: number) => base - ((base - top) * v) / max
  const label = (k: string) => `${Number(k.slice(8))}/${Number(k.slice(5, 7))}`
  return (
    <div className="chart" ref={box}>
      <svg height={H} viewBox={`0 0 ${w} ${H}`} role="img" aria-label={`Số lượt học ${data.length} ngày gần đây, xem bảng bên dưới để biết chi tiết`} onPointerLeave={() => setHot(null)}>
        <line x1="0" x2={w} y1={base} y2={base} stroke="var(--line)" />
        <line x1="0" x2={w} y1={y(goal)} y2={y(goal)} stroke="var(--muted)" strokeDasharray="3 4" strokeWidth="1" />
        <text x="0" y={y(goal) - 5}>Mục tiêu {goal}</text>
        {data.map((d, i) => {
          const x = i * step + (step - bw) / 2
          const h = Math.max(0, base - y(d.n))
          const r = Math.min(4, h)
          return <g key={d.key} onPointerEnter={() => setHot(i)} onPointerDown={() => setHot(i)}>
            <rect x={i * step} y="0" width={step} height={H} fill="transparent" />
            {h > 0 && <path d={`M${x} ${base}V${base - h + r}q0 ${-r} ${r} ${-r}H${x + bw - r}q${r} 0 ${r} ${r}V${base}Z`} fill="var(--jade)" opacity={hot === null || hot === i ? 1 : 0.45} />}
            {(i % Math.ceil(data.length / 7) === (data.length - 1) % Math.ceil(data.length / 7)) && <text x={i * step + step / 2} y={H - 5} textAnchor="middle">{label(d.key)}</text>}
          </g>
        })}
      </svg>
      {hot !== null && <div className="tip" style={{ left: Math.min(w - 44, Math.max(44, hot * step + step / 2)), top: y(data[hot]!.n) }}>{label(data[hot]!.key)}: {data[hot]!.n} lượt</div>}
    </div>
  )
}

export function Progress() {
  const events = useStore(() => list<StudyEvent>('event'))
  const all = useStore(cards)
  const quizzes = useStore(() => list<QuizResult>('quiz')).sort((a, b) => b.at - a.at)
  const mistakes = useStore(() => list<Mistake>('mistake')).sort((a, b) => b.count - a.count)
  const { data } = useLoad(getIndex, [])
  const [range, setRange] = useState(14)
  const per = new Map<string, number>()
  for (const e of events) { const k = dayKey(e.at); per.set(k, (per.get(k) ?? 0) + 1) }
  const days = Array.from({ length: range }, (_, i) => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() - (range - 1 - i)); const key = dayKey(d.getTime()); return { key, n: per.get(key) ?? 0 } })
  const kinds = new Map<string, { n: number; s: number }>()
  for (const q of quizzes.slice(0, 30)) for (const [k, v] of Object.entries(q.byKind)) { const x = kinds.get(k) ?? { n: 0, s: 0 }; x.n += v.n; x.s += v.score * v.n; kinds.set(k, x) }
  const recent = [...events].sort((a, b) => b.at - a.at)
  const history = new Map<string, Map<StudyEvent['type'], number>>()
  for (const e of recent) { const k = dayKey(e.at); if (!history.has(k)) { if (history.size >= 14) break; history.set(k, new Map()) } const m = history.get(k)!; m.set(e.type, (m.get(e.type) ?? 0) + 1) }
  const avg = quizzes.length ? Math.round(quizzes.slice(0, 20).reduce((a, q) => a + q.score, 0) / Math.min(20, quizzes.length)) : null
  return (
    <Page title="Tiến độ" back="/toi">
      <section className="card figs"><div className="fig"><b>{all.filter((c) => c.reps > 0).length}</b><span>từ đã học</span></div><div className="fig"><b>{all.filter(isMature).length}</b><span>từ thuộc lâu</span></div><div className="fig"><b>{streak(events)}</b><span>ngày liền</span></div><div className="fig"><b>{avg ?? '–'}</b><span>điểm trung bình</span></div></section>
      <section className="card stack">
        <div className="row between"><h2>Lượt học</h2><div className="chips" style={{ flexWrap: 'nowrap' }}>{[14, 30].map((n) => <button key={n} className="chip" aria-pressed={range === n} onClick={() => setRange(n)}>{n} ngày</button>)}</div></div>
        <Days data={days} goal={settings().goal} />
        <details><summary className="small muted">Xem dạng bảng</summary><table><thead><tr><th>Ngày</th><th>Lượt</th></tr></thead><tbody>{[...days].reverse().filter((d) => d.n).map((d) => <tr key={d.key}><td>{d.key.split('-').reverse().join('/')}</td><td>{d.n}</td></tr>)}</tbody></table></details>
      </section>
      {kinds.size > 0 && <section className="card stack"><h2>Điểm theo dạng bài</h2><p className="small muted">{Math.min(30, quizzes.length)} bài kiểm tra gần nhất</p>{[...kinds].map(([k, v]) => <div key={k} className="stack tight"><div className="row between small"><span>{KIND[k as keyof typeof KIND]}</span><b>{Math.round(v.s / v.n)}</b></div><Bar v={Math.round(v.s / v.n)} of={100} label={`Điểm ${KIND[k as keyof typeof KIND]}`} /></div>)}</section>}
      {data && <section className="card stack"><h2>Theo cấp</h2>{data.levels.map((l) => { const d = levelDone(l); return <Link key={l.id} to={`/hoc/${l.id}`} className="stack tight"><div className="row between small"><span>{l.name}</span><span className="muted">{d.done} / {d.total}</span></div><Bar v={d.done} of={d.total} label={l.name} /></Link> })}</section>}
      <section className="card stack"><h2>Lỗi hay gặp</h2>{mistakes.length ? <ul className="stack tight">{mistakes.slice(0, 12).map((m) => <li key={m.code} className="row between"><span>{describeError(m.code)}{m.note && <span className="muted small"> · {m.note}</span>}</span><span className="tag warn">{m.count} lần</span></li>)}</ul> : <p className="muted">Chưa ghi nhận lỗi nào.</p>}</section>
      {quizzes.length > 0 && <section className="card stack"><h2>Bài kiểm tra</h2><table><thead><tr><th>Bài</th><th>Ngày</th><th>Điểm</th></tr></thead><tbody>{quizzes.slice(0, 20).map((q) => <tr key={q.at}><td>{q.title}</td><td>{new Date(q.at).toLocaleDateString('vi', { day: 'numeric', month: 'numeric' })}</td><td><b>{q.score}</b></td></tr>)}</tbody></table></section>}
      <section className="card stack"><h2>Lịch sử học</h2>{history.size ? <ul className="stack">{[...history].map(([k, m]) => <li key={k}><b>{k.split('-').reverse().join('/')}</b><p className="small muted">{[...m].map(([t, n]) => `${EVENT[t]} ${n}`).join(' · ')}</p></li>)}</ul> : <p className="muted">Học bài đầu tiên để bắt đầu lịch sử.</p>}</section>
    </Page>
  )
}
