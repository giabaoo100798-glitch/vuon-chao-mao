import { checkWriting, resamplePath, type Pt, type WritingReport } from '@cma/core'
import HanziWriter from 'hanzi-writer'
import { Eraser, Play, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { getStrokes, type StrokeData } from '../lib/content.ts'
import { buzz } from '../lib/native.ts'
import { logEvent, noteMistake } from '../lib/store.ts'
import { Loading, useLoad } from './kit.tsx'

const token = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim()
type Mode = 'xem' | 'tap' | 'tu-viet'

export function WritePad({ c, onScore }: { c: string; onScore?: (score: number) => void }) {
  const { data, error, retry } = useLoad(() => getStrokes(c), [c])
  const [mode, setMode] = useState<Mode>('xem')
  if (error) return <Loading error={error} retry={retry} />
  return (
    <div className="stack">
      <div className="chips" role="group" aria-label="Chế độ viết">
        {([['xem', 'Xem nét'], ['tap', 'Viết theo mẫu'], ['tu-viet', 'Tự viết']] as const).map(([k, t]) => <button key={k} className="chip" aria-pressed={mode === k} onClick={() => setMode(k)}>{t}</button>)}
      </div>
      {!data ? <div className="padwait" aria-busy="true" /> : mode === 'tu-viet' ? <FreeWrite key={c} c={c} data={data} {...(onScore ? { onScore } : {})} /> : <Guided key={c + mode} c={c} data={data} quiz={mode === 'tap'} {...(onScore ? { onScore } : {})} />}
    </div>
  )
}

const SIZE = 300
const Grid = () => (
  <g stroke="var(--grid)" strokeWidth="1.5" fill="none">
    <rect x="1" y="1" width={SIZE - 2} height={SIZE - 2} rx="4" />
    <path d={`M${SIZE / 2} 0V${SIZE}M0 ${SIZE / 2}H${SIZE}`} strokeWidth="1" strokeDasharray="5 5" />
  </g>
)

/**
 * Nhận nét vẽ bằng ngón tay, bút hoặc chuột trên toàn khung.
 * Mực được vẽ thẳng vào DOM theo từng khung hình, không qua React, để bám sát đầu ngón tay.
 * Chỉ theo một ngón: lòng bàn tay hay ngón thứ hai chạm vào không làm gãy nét.
 */
function useInk(active: boolean, onStroke: (s: Pt[]) => void) {
  const svg = useRef<SVGSVGElement>(null)
  const line = useRef<SVGPolylineElement>(null)
  const cur = useRef<{ id: number; pts: Pt[]; box: DOMRect; frame: number } | null>(null)
  const paint = () => { const c = cur.current; if (c) { c.frame = 0; line.current?.setAttribute('points', c.pts.map((p) => p.join(',')).join(' ')) } }
  const add = (e: { clientX: number; clientY: number }) => {
    const c = cur.current!
    c.pts.push([((e.clientX - c.box.left) / c.box.width) * SIZE, ((e.clientY - c.box.top) / c.box.height) * SIZE])
  }
  const end = (e: React.PointerEvent) => {
    const c = cur.current
    if (!c || c.id !== e.pointerId) return
    cancelAnimationFrame(c.frame)
    cur.current = null
    line.current?.setAttribute('points', '')
    onStroke(c.pts)
  }
  useEffect(() => () => { if (cur.current) cancelAnimationFrame(cur.current.frame) }, [])
  const on = {
    onPointerDown: (e: React.PointerEvent<SVGSVGElement>) => {
      if (!active || cur.current || e.button > 0) return
      e.currentTarget.setPointerCapture(e.pointerId)
      cur.current = { id: e.pointerId, pts: [], box: e.currentTarget.getBoundingClientRect(), frame: 0 }
      add(e)
      paint()
    },
    onPointerMove: (e: React.PointerEvent) => {
      const c = cur.current
      if (!c || c.id !== e.pointerId) return
      const all = e.nativeEvent.getCoalescedEvents?.() ?? []
      for (const x of all.length ? all : [e]) add(x)
      c.frame ||= requestAnimationFrame(paint)
    },
    onPointerUp: end, onPointerCancel: end, onLostPointerCapture: end,
  }
  return { svg, on, ink: <polyline ref={line} className="ink" /> }
}

function Guided({ c, data, quiz, onScore }: { c: string; data: StrokeData; quiz: boolean; onScore?: (s: number) => void }) {
  const w = useRef<HanziWriter | null>(null)
  const [step, setStep] = useState(quiz ? 0 : data.strokes.length)
  const [msg, setMsg] = useState<string | null>(null)
  const [run, setRun] = useState(0)
  const { svg, on, ink } = useInk(quiz && step < data.strokes.length, (pts) => {
    // hanzi-writer chỉ chấm nét; phần nhận cảm ứng của nó bỏ sót chỗ trống nên không dùng.
    const q = w.current?._quiz
    if (!q) return
    const size = Math.hypot(...[0, 1].map((k) => Math.max(...pts.map((p) => p[k]!)) - Math.min(...pts.map((p) => p[k]!))))
    if (size < 6) { setMsg('Đặt ngón tay ở đầu nét rồi kéo theo nét, đừng chỉ chạm.'); return }
    const [first, ...rest] = resamplePath(pts, 24).map(([x, y]) => ({ x, y }))
    void q.startUserStroke(first!)
    for (const p of rest) void q.continueUserStroke(p)
    void q.endUserStroke()
  })
  useEffect(() => {
    const host = svg.current!.querySelector('g.writer')! as SVGGElement
    host.replaceChildren()
    const hw = HanziWriter.create(host as unknown as HTMLElement, c, {
      width: SIZE, height: SIZE, padding: 14, showOutline: true, showCharacter: false,
      strokeColor: token('--ink'), radicalColor: token('--jade'), outlineColor: token('--line'), drawingColor: token('--ink'), highlightColor: token('--jade'),
      drawingWidth: 22, strokeAnimationSpeed: 1.1, delayBetweenStrokes: 220, showHintAfterMisses: 2, leniency: 1.2, drawingFadeDuration: 180, strokeFadeDuration: 180, charDataLoader: () => data as never,
    })
    w.current = hw
    let live = true
    if (quiz) {
      setMsg('Viết nét 1 theo mẫu mờ.')
      let wrong = 0
      void hw.quiz({
        onMistake: () => { wrong++; if (live) setMsg('Chưa đúng. Nhìn lại điểm bắt đầu và hướng của nét.') },
        onCorrectStroke: (s) => { if (live) { setStep(s.strokeNum + 1); setMsg(s.strokesRemaining ? `Đúng! Tiếp nét ${s.strokeNum + 2}.` : null) } },
        onComplete: () => {
          if (!live) return
          const score = Math.max(0, Math.round(100 * (1 - wrong / (data.strokes.length + wrong))))
          setMsg(wrong ? `Xong! Bạn sai ${wrong} lần, điểm ${score}.` : 'Hoàn hảo! Đúng hết thứ tự nét.')
          logEvent({ type: 'viet', ref: c, score })
          if (score < 60) noteMistake(`viet:${c}`)
          void buzz(score >= 75 ? 'ok' : 'bad')
          onScore?.(score)
        },
      })
    } else void hw.animateCharacter()
    return () => { live = false; hw.cancelQuiz(); void hw.pauseAnimation(); host.replaceChildren() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c, quiz, run])

  const upTo = (n: number) => {
    setStep(n)
    const hw = w.current!
    void hw.hideCharacter({ duration: 0 })
    // Vẽ lần lượt từng nét tới nét đang chọn.
    void (async () => { for (let i = 0; i < n; i++) if (i === n - 1) await hw.animateStroke(i) })()
  }
  return (
    <div className="stack">
      <svg ref={svg} {...(quiz ? on : {})} className="pad" viewBox={`0 0 ${SIZE} ${SIZE}`} data-testid="guided" style={{ touchAction: quiz ? 'none' : undefined }} role="img" aria-label={`Chữ ${c}, ${data.strokes.length} nét`}>
        <Grid />
        {!quiz && step < data.strokes.length && <g transform={`translate(14 ${SIZE - 14 - ((SIZE - 28) * 124) / 1024}) scale(${(SIZE - 28) / 1024} ${-(SIZE - 28) / 1024})`}>{data.strokes.slice(0, step - 1).map((d, i) => <path key={i} d={d} fill="var(--ink)" />)}</g>}
        <g className="writer" />
        {ink}
      </svg>
      {quiz ? (
        <div className="row between"><p aria-live="polite">{msg}</p><button className="btn soft sm" style={{ whiteSpace: 'nowrap' }} onClick={() => { setStep(0); setRun(run + 1) }}>Viết lại</button></div>
      ) : (
        <>
          <div className="row" style={{ justifyContent: 'center' }}><button className="btn soft sm" onClick={() => { setStep(data.strokes.length); setRun(run + 1) }}><Play size={17} />Xem cả chữ</button></div>
          <div className="scrollx" aria-label="Từng nét">
            {data.strokes.map((_, i) => (
              <button key={i} aria-label={`Nét ${i + 1}`} className="tian" style={{ ['--s' as string]: '58px', borderColor: step === i + 1 ? 'var(--jade)' : undefined }} onClick={() => upTo(i + 1)}>
                <svg viewBox="0 0 1024 1024" width="52" height="52"><g transform="translate(0 900) scale(1 -1)">{data.strokes.slice(0, i + 1).map((d, j) => <path key={j} d={d} fill={j === i ? 'var(--red)' : 'var(--ink)'} />)}</g></svg>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function FreeWrite({ c, data, onScore }: { c: string; data: StrokeData; onScore?: (s: number) => void }) {
  const [strokes, setStrokes] = useState<Pt[][]>([])
  const [r, setR] = useState<WritingReport | null>(null)
  const { svg, on, ink } = useInk(!r, (p) => setStrokes((x) => [...x, p]))
  const check = () => {
    const x = checkWriting(strokes, data.medians as Pt[][])
    setR(x)
    logEvent({ type: 'viet', ref: c, score: x.score })
    if (x.score < 60) noteMistake(`viet:${c}`)
    void buzz(x.score >= 75 ? 'ok' : 'bad')
    onScore?.(x.score)
  }
  const reset = () => { setStrokes([]); setR(null) }
  const bad = new Set(r?.issues.map((i) => i.stroke))
  return (
    <div className="stack">
      <p className="muted small">Viết chữ <span className="zh">{c}</span> từ trí nhớ, không có mẫu. Xong bấm Kiểm tra.</p>
      <svg ref={svg} {...on} className="pad" viewBox={`0 0 ${SIZE} ${SIZE}`} style={{ touchAction: 'none', cursor: 'crosshair' }} aria-label="Khung viết chữ" data-testid="free-write">
        <Grid />
        {r && <g transform={`translate(14 ${SIZE - 14 - ((SIZE - 28) * 124) / 1024}) scale(${(SIZE - 28) / 1024} ${-(SIZE - 28) / 1024})`}>{data.strokes.map((d, i) => <path key={i} d={d} fill="var(--jade)" opacity=".2" />)}</g>}
        {strokes.map((s, i) => <polyline key={i} points={(s.length > 1 ? s : [s[0]!, [s[0]![0] + 1, s[0]![1] + 1]]).map((p) => p!.join(',')).join(' ')} fill="none" stroke={r && bad.has(i) ? 'var(--red)' : 'var(--ink)'} strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" />)}
        {ink}
      </svg>
      <div className="row" style={{ justifyContent: 'center' }}>
        {r ? <button className="btn soft" onClick={reset}>Viết lại</button> : <>
          <button className="icon" aria-label="Xoá nét cuối" disabled={!strokes.length} onClick={() => setStrokes(strokes.slice(0, -1))}><Undo2 size={22} /></button>
          <button className="icon" aria-label="Xoá hết" disabled={!strokes.length} onClick={reset}><Eraser size={22} /></button>
          <button className="btn" disabled={!strokes.length} onClick={check}>Kiểm tra</button>
        </>}
      </div>
      {r && <div className="stack" aria-live="polite"><div className="row"><span className="score">{r.score}</span><p className="grow">{r.summary}</p></div>{r.issues.length > 0 && <ul className="stack tight">{r.issues.slice(0, 5).map((i, k) => <li key={k} className="note">{i.text}</li>)}</ul>}</div>}
    </div>
  )
}
