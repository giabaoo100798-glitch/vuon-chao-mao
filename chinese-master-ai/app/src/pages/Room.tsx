import { isPunct, PERSONAS, type Fix, type Persona, type PronunciationReport, type RoomTurn, type Spoken } from '@cma/core'
import { ArrowUp, Headphones, Keyboard, Languages, Lightbulb, Mic, Square, Trash2, Volume2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { api, errorText, stream, useSession } from '../lib/api.ts'
import { playSpeech, stopAudio, unlockAudio } from '../lib/audio.ts'
import { buzz } from '../lib/native.ts'
import { Recorder, type Recording, toWav } from '../lib/recorder.ts'
import { assessSpeech, LiveText, transcribe, useCanHear } from '../lib/speech.ts'
import { logEvent, settings } from '../lib/store.ts'
import { syncNow } from '../lib/sync.ts'
import { useVoiceKit, warmVoice } from '../lib/voice/index.ts'
import { Loading, Page, SentenceText, Sheet, toast, useLoad, useSay } from '../ui/kit.tsx'
import { SpeechReport } from '../ui/SpeakPad.tsx'
import { useBlocked } from './Tutor.tsx'

const TOPICS: Record<Persona, string[]> = {
  'dong-da': ['Vì sao học mãi chưa giỏi', 'Hôm nay làm gì', 'Kế hoạch học tuần này', 'Món ăn yêu thích'],
  'diu-dang': ['Giới thiệu bản thân', 'Gia đình', 'Một ngày của tôi', 'Thời tiết hôm nay'],
  'ban-than': ['Ăn gì cuối tuần', 'Phim và nhạc', 'Đi du lịch Trung Quốc', 'Chuyện đi làm'],
  'quan-ly': ['Báo cáo tiến độ', 'Hàng bị lỗi kích thước', 'Máy CNC báo lỗi', 'Bàn giao khuôn và đồ gá', 'Xin nghỉ phép', 'Chuẩn bị đi công tác Trung Quốc'],
}
const IDS = Object.keys(PERSONAS) as Persona[]
const Face = ({ p, size = 52 }: { p: Persona; size?: number }) => <span className={`face f-${p}`} style={{ width: size, height: size, fontSize: size * 0.5 }} aria-hidden="true">{PERSONAS[p].zh[0]}</span>

export function Lobby() {
  const blocked = useBlocked()
  const nav = useNavigate()
  const [who, setWho] = useState<Persona | null>(null)
  const [topic, setTopic] = useState('')
  const { data, retry } = useLoad(async () => (blocked ? [] : (await api<{ chats: Array<{ id: string; title: string; mode: string; updated: number }> }>('/api/ai/chats')).chats.filter((c) => c.mode.startsWith('phong:'))), [!!blocked])
  const enter = () => {
    if (!who) return
    unlockAudio()
    nav(`/phong/moi?${new URLSearchParams({ ai: who, ...(topic.trim() ? { chuyen: topic.trim() } : {}) })}`)
  }
  return (
    <Page title="Phòng nói chuyện" back="/gia-su">
      <p className="muted">Chọn người bạn muốn nói chuyện. Bạn nói tiếng Trung, họ đáp lại bằng giọng nói. Bí từ thì bấm gợi ý.</p>
      {blocked && <section className="card stack"><p>{blocked.text}</p><Link className="btn" to={blocked.to}>{blocked.label}</Link></section>}
      <ul className="list">{IDS.map((p) => <li key={p} className="item" style={{ padding: 0 }}><button className="item" disabled={!!blocked} onClick={() => { setTopic(''); setWho(p) }}><Face p={p} /><span className="grow"><b>{PERSONAS[p].name}</b> <span className="zh muted">{PERSONAS[p].zh}</span><br /><span className="small muted">{PERSONAS[p].desc}</span></span></button></li>)}</ul>
      {!!data?.length && <><h2>Nói chuyện tiếp</h2><ul className="list">{data.slice(0, 10).map((c) => <li key={c.id} className="item"><Link className="grow" to={`/phong/${c.id}`} onClick={unlockAudio}><b>{c.title}</b><br /><span className="small muted">{new Date(c.updated).toLocaleDateString('vi')}</span></Link><button className="icon" aria-label={`Xoá ${c.title}`} onClick={() => { if (confirm('Xoá cuộc nói chuyện này?')) void api(`/api/ai/chats/${c.id}`, { method: 'DELETE' }).then(retry, (e) => toast(errorText(e))) }}><Trash2 size={18} /></button></li>)}</ul></>}
      <Sheet open={!!who} onClose={() => setWho(null)} label={who ? PERSONAS[who].name : ''}>
        {who && <div className="stack">
          <p className="muted">Muốn nói về chuyện gì? Bỏ trống cũng được.</p>
          <div className="chips">{TOPICS[who].map((t) => <button key={t} className="chip" aria-pressed={topic === t} onClick={() => setTopic(topic === t ? '' : t)}>{t}</button>)}</div>
          <label className="field"><span>Hoặc tự nhập</span><input value={topic} maxLength={200} onChange={(e) => setTopic(e.target.value)} /></label>
          <button className="btn full" onClick={enter}>Vào phòng</button>
        </div>}
      </Sheet>
    </Page>
  )
}

type Ev = { type: 'chat'; id: string } | { type: 'heard'; s: Spoken } | { type: 'say'; s: Spoken } | { type: 'turn'; s: Spoken; fix: Fix | null; hints: Spoken[] } | { type: 'done' } | { type: 'error'; message: string }
type Turn = RoomTurn & { rec?: Recording | undefined }
type Phase = 'nghi' | 'nghe' | 'doan' | 'dap' | 'noi'
const raw = (s: Spoken) => s.w.join('')
const bare = (text: string): Spoken => ({ w: [text], p: [''], vi: '' })
const BARS = 27

export function Room() {
  const { id = 'moi' } = useParams()
  const [q] = useSearchParams()
  const blocked = useBlocked()
  const kit = useVoiceKit()
  const [who, setWho] = useState<Persona>(() => { const p = q.get('ai') as Persona; return IDS.includes(p) ? p : 'diu-dang' })
  const topic = q.get('chuyen') ?? ''
  const chat = useRef<string | null>(id === 'moi' ? null : id)
  const [turns, setTurns] = useState<Turn[] | null>(id === 'moi' ? [] : null)
  const [phase, setPhase] = useState<Phase>('nghi')
  const [err, setErr] = useState<{ text: string; again?: () => void } | null>(null)
  const [live, setLive] = useState('')
  const [vi, setVi] = useState(() => ['goc', 'hsk1', 'hsk2'].includes(settings().level))
  const [free, setFree] = useState(false)
  const [typing, setTyping] = useState(false)
  const [text, setText] = useState('')
  const [hints, setHints] = useState(false)
  const [judge, setJudge] = useState<Turn | null>(null)
  const rec = useRef<Recorder | null>(null)
  const live$ = useRef<LiveText | null>(null)
  const ac = useRef<AbortController | null>(null)
  const alive = useRef(true)
  /** Lượt trước đã nhận trọn chưa: có thể ngắt lời khi phần sửa lỗi còn đang tới. */
  const settled = useRef<Promise<void>>(Promise.resolve())
  const began = useRef(false)
  const freeNow = useRef(free)
  freeNow.current = free
  const wave = useRef<HTMLDivElement>(null)
  const { say, busy } = useSay()
  const canHear = useCanHear()

  useEffect(() => { alive.current = true; return () => { alive.current = false; rec.current?.cancel(); live$.current?.stop(); ac.current?.abort(); stopAudio() } }, [])
  useEffect(() => { scrollTo(0, document.documentElement.scrollHeight) }, [turns, phase, hints, typing, vi])

  const level = (v: number) => {
    const bars = wave.current?.children
    if (!bars) return
    // Sóng lan từ giữa ra hai bên.
    const mid = (BARS - 1) / 2
    for (let i = 0; i < BARS; i++) {
      const b = bars[i] as HTMLElement
      const near = 1 - Math.abs(i - mid) / (mid + 2)
      b.style.height = `${4 + 32 * Math.min(1, v * 1.4) * near * (0.55 + 0.45 * Math.sin(performance.now() / 90 + i * 1.7) ** 2)}px`
    }
  }

  const listen = async () => {
    if (rec.current || !alive.current) return
    setErr(null); setLive(''); setHints(false); setTyping(false)
    stopAudio()
    const r = new Recorder(25)
    const t = new LiveText((x) => { if (rec.current === r) setLive(x) })
    rec.current = r
    let last = 0
    r.onLevel = (v) => { const now = performance.now(); if (now - last > 50) { last = now; level(v) } }
    r.onAudio = (x, rate) => t.push(x, rate)
    r.onSilence = () => void finish()
    live$.current = t
    setPhase('nghe')
    void buzz('tap')
    try { await r.start() } catch (e) { t.stop(); rec.current = null; setPhase('nghi'); setErr({ text: errorText(e) }) }
  }
  const finish = async () => {
    const r = rec.current
    if (!r) return
    rec.current = null
    const early = live$.current?.final()
    const sound = r.stop()
    setPhase('doan')
    try {
      const t = (await early) ?? (await transcribe(sound))
      await settled.current
      if (!alive.current) return
      setLive('')
      if (t) await latest.current(t, sound)
      else { setPhase('nghi'); setErr({ text: 'Chưa nghe thấy tiếng Trung. Bạn nói lại, gần micro hơn một chút nhé.' }) }
    } catch (e) { if (alive.current) { setLive(''); setPhase('nghi'); setErr({ text: errorText(e) }) } }
  }

  const send = async (t: string, sound?: Recording) => {
    setErr(null); setHints(false); setText(''); setPhase('dap'); stopAudio()
    const before = turns ?? []
    const mine: Turn[] = t ? [{ role: 'user', s: bare(t), rec: sound }] : []
    let bot: Turn | null = null
    const show = () => { if (alive.current) setTurns([...before, ...mine, ...(bot ? [bot] : [])]) }
    show()
    const c = (ac.current = new AbortController())
    let release = () => {}
    settled.current = new Promise((r) => { release = r })
    let fail: string | null = null
    let ok = false
    let voice: Promise<boolean> | null = null
    const speak = (s: Spoken) => { if (!voice && alive.current) { setPhase('noi'); voice = playSpeech(raw(s), PERSONAS[who].voice).catch((e) => { if (alive.current) setErr({ text: errorText(e) }); return false }) } }
    let cid = chat.current
    try {
      await stream<Ev>('/api/ai/chat', { ...(cid ? { chatId: cid } : {}), mode: `phong:${who}`, level: settings().level, scenario: topic, text: t }, (e) => {
        if (e.type === 'chat') cid = e.id
        else if (e.type === 'heard') { mine[0] = { ...mine[0]!, s: e.s }; show() }
        else if (e.type === 'say') { bot = { role: 'assistant', s: e.s, hints: [] }; show(); speak(e.s) }
        else if (e.type === 'turn') {
          if (e.fix && mine[0]) { mine[0] = { ...mine[0], fix: e.fix } as Turn; void syncNow() }
          bot = { role: 'assistant', s: e.s, hints: e.hints }
          show(); speak(e.s)
        } else if (e.type === 'error') fail = e.message
        else if (e.type === 'done') ok = true
      }, c.signal)
      if (!ok && !fail) fail = 'Mất kết nối giữa chừng. Bạn gửi lại nhé.'
    } catch (e) { if (c.signal.aborted) return; fail = errorText(e) }
    if (ok) chat.current = cid
    release()
    if (!alive.current) return
    if (fail) {
      // Lượt lỗi không được lưu trên máy chủ nên bỏ khỏi màn hình và cho gửi lại.
      stopAudio()
      setTurns(before)
      setPhase('nghi')
      setErr({ text: fail, again: () => void send(t, sound) })
      return
    }
    if (cid && id === 'moi') history.replaceState(history.state, '', `/phong/${cid}`)
    if (t) logEvent({ type: 'gia-su', ref: `phong:${who}` })
    const heardAll = await voice
    if (!alive.current || rec.current) return
    setPhase('nghi')
    if (heardAll && freeNow.current && canHear) void listen()
  }
  // send đọc `turns` của lần dựng hình hiện tại; finish gọi từ bộ ghi âm cần bản mới nhất.
  const latest = useRef(send)
  latest.current = send

  useEffect(() => {
    if (blocked || began.current) return
    began.current = true
    warmVoice()
    if (id === 'moi') { void latest.current(''); return }
    api<{ mode: string; turns?: RoomTurn[] }>(`/api/ai/chats/${id}`).then((c) => { setWho(c.mode.slice(6) as Persona); setTurns(c.turns ?? []) }, (e) => { setTurns([]); setErr({ text: errorText(e) }) })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const p = PERSONAS[who]
  if (blocked) return <Page title="Phòng nói chuyện" back="/phong"><div className="empty"><p>{blocked.text}</p><Link className="btn" to={blocked.to}>{blocked.label}</Link></div></Page>
  const tip = turns?.at(-1)?.role === 'assistant' ? (turns.at(-1) as Extract<RoomTurn, { role: 'assistant' }>).hints : []
  const waiting = phase === 'doan' || phase === 'dap'
  const tap = () => {
    if (phase === 'nghe') void finish()
    else if (phase === 'noi') { stopAudio(); void listen() }
    else if (phase === 'nghi') void listen()
  }
  const status = { nghi: turns?.length ? 'Chạm để nói' : '', nghe: live ? 'Chạm khi nói xong' : 'Đang nghe, bạn nói đi', doan: 'Đang nghe lại câu của bạn', dap: `${p.name} đang nghĩ`, noi: 'Chạm để ngắt lời và nói' }[phase]
  return (
    <Page title={p.name} back="/phong" right={<><button className="icon" aria-label="Hiện nghĩa tiếng Việt" aria-pressed={vi} onClick={() => setVi(!vi)}><Languages size={22} /></button>{canHear && <button className="icon" aria-label="Rảnh tay: tự mở micro sau khi nghe xong" aria-pressed={free} onClick={() => { setFree(!free); toast(free ? 'Đã tắt rảnh tay' : 'Rảnh tay: micro tự mở sau mỗi câu trả lời') }}><Headphones size={22} /></button>}</>}>
      <div className="chat room" aria-live="polite">
        {topic && <p className="small muted" style={{ textAlign: 'center' }}>{topic}</p>}
        {!canHear && <p className="note small">{kit.job ? 'Đang tải bộ giọng nói. Trong lúc chờ, bạn gõ chữ nhé.' : <>Muốn nói bằng micro và nghe trả lời, <Link className="link" to="/ai">tải bộ giọng nói</Link> về máy một lần.</>}</p>}
        {!turns && <Loading />}
        {turns?.map((t, i) => t.role === 'assistant'
          ? <div key={i} className="turn">
              <Face p={who} size={36} />
              <div className="msg ai">
                <SentenceText s={t.s} />
                {vi && t.s.vi && <p className="small muted">{t.s.vi}</p>}
                <div className="acts">
                  <button aria-label={`Nghe: ${raw(t.s)}`} disabled={phase === 'nghe'} onClick={() => { if (busy === raw(t.s)) stopAudio(); else void say({ text: raw(t.s), v: p.voice }) }}>{busy === raw(t.s) ? <Square size={18} /> : <Volume2 size={19} />}</button>
                  <button className="text" aria-label="Nghe chậm" disabled={phase === 'nghe'} onClick={() => void say({ text: raw(t.s), v: p.voice }, true)}>Chậm</button>
                  {!vi && t.s.vi && <Meaning vi={t.s.vi} />}
                </div>
              </div>
            </div>
          : <div key={i} className="turn me">
              <div className="msg me soft">
                <SentenceText s={t.s} />
                {t.rec && canJudge(t.s) && <div className="acts"><button className="text" onClick={() => { stopAudio(); setJudge(t) }}>Chấm phát âm</button></div>}
              </div>
              {t.fix && <div className="fix"><div className="row between"><span className="small muted">Nên nói</span><button className="icon" style={{ height: 32, marginRight: -10 }} aria-label={`Nghe: ${raw(t.fix.s)}`} onClick={() => void say({ text: raw(t.fix!.s), v: p.voice })}><Volume2 size={19} /></button></div><SentenceText s={t.fix.s} />{t.fix.why && <p className="small">{t.fix.why}</p>}</div>}
            </div>)}
        {phase === 'dap' && <div className="turn"><Face p={who} size={36} /><div className="msg ai dots" role="status" aria-label={status}><i /><i /><i /></div></div>}
        {err && <div className="note bad row" role="alert"><p className="grow">{err.text}</p>{err.again && <button className="btn sm" onClick={err.again}>Gửi lại</button>}</div>}
      </div>
      <div className="foot stack">
        {hints && tip.length > 0 && <ul className="list">{tip.map((h, i) => <li key={i} className="item"><div className="grow"><SentenceText s={h} /><p className="small muted">{h.vi}</p></div><button className="icon" aria-label={`Nghe: ${raw(h)}`} onClick={() => void say({ text: raw(h), v: p.voice })}><Volume2 size={20} /></button></li>)}</ul>}
        {typing || !canHear
          ? <form className="composer" onSubmit={(e) => { e.preventDefault(); if (text.trim() && !waiting) void send(text.trim()) }}>
              {canHear && <button type="button" className="icon" style={{ height: 50 }} aria-label="Chuyển sang nói" onClick={() => setTyping(false)}><Mic size={23} /></button>}
              <textarea rows={1} autoFocus={typing} aria-label="Tin nhắn" placeholder="Gõ tiếng Trung, hoặc tiếng Việt khi bí" value={text} maxLength={300} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (text.trim() && !waiting) void send(text.trim()) } }} />
              <button className="btn" style={{ padding: 13 }} aria-label="Gửi" disabled={!text.trim() || waiting}><ArrowUp size={24} /></button>
            </form>
          : <>
              {(phase === 'nghe' || phase === 'doan') && <p className="livetext zh" lang="zh-CN" aria-live="off">{live}</p>}
              <div className="microw">
                <button className="icon" aria-label="Gợi ý câu trả lời" aria-pressed={hints} disabled={!tip.length || phase === 'nghe'} onClick={() => setHints(!hints)}><Lightbulb size={24} /></button>
                <button className={`talk${phase === 'nghe' ? ' on' : ''}`} disabled={waiting || !turns} aria-label={phase === 'nghe' ? 'Dừng ghi âm' : 'Bắt đầu nói'} onClick={tap}>
                  {phase === 'nghe' ? <div ref={wave} className="wave" aria-hidden="true">{Array.from({ length: BARS }, (_, i) => <i key={i} />)}</div> : <Mic size={32} />}
                </button>
                <button className="icon" aria-label="Gõ chữ" disabled={phase === 'nghe'} onClick={() => setTyping(true)}><Keyboard size={24} /></button>
              </div>
              <p className="small muted" style={{ textAlign: 'center', minHeight: 21 }}>{status}</p>
            </>}
      </div>
      <Sheet open={!!judge} onClose={() => setJudge(null)} label="Phát âm câu vừa nói">{judge?.rec && <Judge key={raw(judge.s)} s={judge.s} rec={judge.rec} />}</Sheet>
    </Page>
  )
}

function Meaning({ vi }: { vi: string }) {
  const [on, setOn] = useState(false)
  return on ? <span className="small muted grow">{vi}</span> : <button aria-label="Xem nghĩa" onClick={() => setOn(true)}><Languages size={19} /></button>
}

const spoken = (s: Spoken) => ({ text: s.w.filter((w) => !isPunct(w)).join(''), pinyin: s.p.filter(Boolean).join(' ') })
const canJudge = (s: Spoken) => { const t = spoken(s).text; return /^\p{Script=Han}{1,30}$/u.test(t) && s.p.some(Boolean) }
function Judge({ s, rec }: { s: Spoken; rec: Recording }) {
  const [r, setR] = useState<(PronunciationReport & { offline: boolean }) | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [url] = useState(() => URL.createObjectURL(toWav(rec)))
  useEffect(() => {
    const { text, pinyin } = spoken(s)
    assessSpeech(rec, text, pinyin).then(setR, (e) => setErr(errorText(e)))
    return () => URL.revokeObjectURL(url)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="stack"><button className="btn line sm" onClick={() => void new Audio(url).play()}>Nghe giọng tôi</button>{r ? <SpeechReport r={r} /> : <Loading error={err} />}<p className="small muted">Máy chấm theo câu nó nghe được, nên chủ yếu để xem thanh điệu. Nếu máy nghe sai hẳn câu, hãy nói lại.</p></div>
}
