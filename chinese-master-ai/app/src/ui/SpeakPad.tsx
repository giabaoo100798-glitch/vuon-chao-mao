import type { PronunciationReport, SyllableReport } from '@cma/core'
import { Mic, Square } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { errorText } from '../lib/api.ts'
import { buzz } from '../lib/native.ts'
import { Recorder, type Recording, toWav } from '../lib/recorder.ts'
import { assessSpeech } from '../lib/speech.ts'
import { Pinyin } from './kit.tsx'

/** Nút ghi âm: chạm để nói, tự dừng khi im lặng, hoặc chạm lần nữa để dừng. */
export function MicButton({ onDone, onError, disabled, max }: { onDone: (r: Recording) => void; onError: (m: string) => void; disabled?: boolean; max?: number }) {
  const rec = useRef<Recorder | null>(null)
  const ref = useRef<HTMLButtonElement>(null)
  const [on, setOn] = useState(false)
  useEffect(() => () => rec.current?.cancel(), [])
  const stop = () => {
    const r = rec.current
    if (!r) return
    rec.current = null
    setOn(false)
    ref.current?.style.setProperty('--lv', '0')
    onDone(r.stop())
  }
  const start = async () => {
    const r = new Recorder(max)
    rec.current = r
    r.onLevel = (v) => ref.current?.style.setProperty('--lv', String(v))
    r.onSilence = stop
    setOn(true)
    void buzz('tap')
    try { await r.start() } catch (e) { rec.current = null; setOn(false); onError(errorText(e)) }
  }
  return (
    <button ref={ref} type="button" className="mic" disabled={disabled} aria-label={on ? 'Dừng ghi âm' : 'Bắt đầu nói'} aria-pressed={on} onClick={() => (on ? stop() : void start())}>
      {on ? <Square size={26} fill="currentColor" /> : <Mic size={32} />}
    </button>
  )
}

const SHAPE: Record<number, [number, number][]> = {
  1: [[0, 0.12], [1, 0.12]], 2: [[0, 0.55], [0.35, 0.5], [1, 0.08]], 3: [[0, 0.62], [0.4, 0.95], [0.65, 0.92], [1, 0.55]], 4: [[0, 0.06], [1, 0.94]], 5: [[0.25, 0.55], [0.75, 0.62]],
}
/** Đường mẫu (nét đứt) và đường giọng người học. */
function Contour({ s, register }: { s: SyllableReport; register: number | null }) {
  const X = (x: number) => 6 + x * 68
  const Y = (y: number) => 4 + y * 32
  const want = SHAPE[s.targetTone]!.map(([x, y]) => `${X(x)},${Y(y)}`).join(' ')
  const mid = register ?? 0
  const mine = s.contour?.map((v, i, a) => `${X(i / (a.length - 1))},${Y(Math.max(0, Math.min(1, 0.5 - (v - mid) / 14)))}`).join(' ')
  return (
    <svg viewBox="0 0 80 40" role="img" aria-label={`Mẫu thanh ${s.targetTone}, giọng bạn ${s.heardTone ? `thanh ${s.heardTone}` : 'không rõ'}`}>
      <polyline points={want} fill="none" stroke="var(--muted)" strokeWidth="2" strokeDasharray="4 4" strokeLinecap="round" />
      {mine && <polyline points={mine} fill="none" stroke={`var(--t${s.targetTone})`} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  )
}

export function SpeechReport({ r }: { r: PronunciationReport & { offline: boolean } }) {
  const tips = r.syllables.flatMap((s) => s.tips.map((t) => ({ who: s.char || s.target, t })))
  return (
    <div className="stack">
      <div className="row">
        <span className="score" aria-label={`Điểm ${r.total} trên 100`}>{r.total}</span>
        <div className="grow"><p>{r.summary}</p><p className="muted small">{r.offline ? `Thanh điệu ${r.tone}. Chưa chấm âm đầu và vần vì không có máy chủ nhận dạng.` : `Âm ${r.sound} · Thanh điệu ${r.tone}`}</p></div>
      </div>
      <div className="syls">
        {r.syllables.map((s, i) => (
          <div key={i} className={`syl${s.tips.length ? ' bad' : ''}`}>
            <span className="zh" style={{ fontSize: '1.25rem' }}>{s.char}</span><Pinyin p={s.target} />
            <Contour s={s} register={r.register} />
            <span className="small muted">{s.soundScore < 75 && s.heard ? `nghe: ${s.heard}` : `${Math.round(r.offline ? s.toneScore : (s.soundScore + s.toneScore) / 2)}`}</span>
          </div>
        ))}
      </div>
      <p className="small muted">Nét đứt là đường thanh mẫu, nét liền là giọng của bạn.</p>
      {!r.offline && r.heardText && <p className="small">Máy nghe được: <span className="zh">{r.heardText}</span></p>}
      {tips.length > 0 && <ul className="stack tight">{tips.slice(0, 5).map((x, i) => <li key={i} className="note"><b className="zh">{x.who}</b>: {x.t}</li>)}</ul>}
      {r.syllables.length > 4 && <p className="small muted">Câu dài nói liền nên máy chỉ báo lỗi thanh khi khá chắc. Muốn soi kỹ thanh điệu, hãy luyện từng từ hoặc cụm 2–4 chữ.</p>}
    </div>
  )
}

/** Khối luyện nói hoàn chỉnh cho một từ hoặc câu. */
export function SpeakPad({ text, pinyin, onResult, compact }: { text: string; pinyin: string; onResult?: (r: PronunciationReport & { offline: boolean }) => void; compact?: boolean }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [r, setR] = useState<(PronunciationReport & { offline: boolean }) | null>(null)
  const [mine, setMine] = useState<string | null>(null)
  useEffect(() => { setR(null); setErr(null); setMine(null) }, [text])
  useEffect(() => () => { if (mine) URL.revokeObjectURL(mine) }, [mine])
  const done = async (rec: Recording) => {
    setErr(null)
    setBusy(true)
    setMine(URL.createObjectURL(toWav(rec)))
    try {
      const x = await assessSpeech(rec, text, pinyin)
      setR(x)
      void buzz(x.total >= 75 ? 'ok' : 'bad')
      onResult?.(x)
    } catch (e) { setErr(errorText(e)) } finally { setBusy(false) }
  }
  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'center', gap: 16 }}>
        <MicButton onDone={(x) => void done(x)} onError={setErr} disabled={busy} />
        {!r && !compact && <p className="muted small" style={{ maxWidth: 210 }}>{busy ? 'Đang chấm…' : 'Chạm micro rồi đọc. Ứng dụng tự dừng khi bạn đọc xong.'}</p>}
        {mine && !busy && <button className="btn line sm" onClick={() => void new Audio(mine).play()}>Nghe giọng tôi</button>}
      </div>
      {err && <p className="note bad" role="alert">{err}</p>}
      <div aria-live="polite">{r && <SpeechReport r={r} />}</div>
    </div>
  )
}
