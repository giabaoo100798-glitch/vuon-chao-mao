import { AudioLines, ArrowUp, Factory, GraduationCap, MessageCircle, MessagesSquare, PencilLine, Square, Trash2, Volume2, Wrench } from 'lucide-react'
import { Fragment, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { api, errorText, stream, useSession } from '../lib/api.ts'
import { play, stopAudio } from '../lib/audio.ts'
import type { Recording } from '../lib/recorder.ts'
import { transcribe, useCanHear } from '../lib/speech.ts'
import { logEvent, settings } from '../lib/store.ts'
import { syncNow } from '../lib/sync.ts'
import { Loading, Page, Sheet, toast, useLoad, useSay } from '../ui/kit.tsx'
import { MicButton } from '../ui/SpeakPad.tsx'

const MODES = {
  'hoi-dap': ['Hỏi đáp', 'Hỏi bất cứ điều gì về tiếng Trung', MessageCircle, 'Hỏi thầy về từ, câu, cách dùng…'],
  'giang-bai': ['Giảng bài', 'Dạy từng bước theo chủ đề bạn chọn', GraduationCap, 'Bạn muốn học chủ đề gì?'],
  'ngu-phap': ['Ngữ pháp', 'Công thức, ví dụ, lỗi người Việt hay gặp', Wrench, 'Ví dụ: phân biệt 了 và 过'],
  'sua-cau': ['Sửa câu', 'Gửi câu tiếng Trung, thầy sửa và giải thích', PencilLine, 'Viết câu tiếng Trung của bạn'],
  'hoi-thoai': ['Hội thoại', 'Trò chuyện bằng giọng nói theo tình huống', MessagesSquare, 'Trả lời bằng tiếng Trung'],
  'cong-xuong': ['Công xưởng', 'Nhập vai quản lý, kỹ sư người Trung', Factory, 'Trả lời bằng tiếng Trung'],
} as const
type Mode = keyof typeof MODES
const SCENES: Partial<Record<Mode, string[]>> = {
  'hoi-thoai': ['Làm quen bạn mới', 'Gọi món ở nhà hàng', 'Mua sắm và mặc cả', 'Hỏi đường', 'Đi khám bệnh', 'Nhận phòng khách sạn'],
  'cong-xuong': ['Báo cáo tiến độ với quản lý', 'Máy CNC báo lỗi giữa ca', 'Hàng bị lỗi kích thước', 'Bàn giao khuôn và đồ gá', 'Nhắc nhở an toàn lao động', 'Đi công tác thăm nhà máy ở Trung Quốc'],
  'giang-bai': ['Cách dùng lượng từ', 'Bổ ngữ kết quả', 'Câu chữ 把', 'Cách nói thời gian'],
}

/** Lý do chưa dùng được gia sư, hoặc null nếu sẵn sàng. */
export function useBlocked() {
  const { token, features, base, own } = useSession()
  if (own) return null
  if (base === null) return { text: 'Để nói chuyện với AI, bạn cần dán khoá Claude API của mình một lần. Không cần máy chủ, không cần đăng nhập. Các bài học, kiểm tra, luyện viết và ôn từ vẫn dùng được mà không cần khoá.', to: '/ai', label: 'Nhập khoá Claude API' }
  if (!features) return { text: 'Chưa kết nối được máy chủ. Các phần học khác vẫn dùng được khi không có mạng.', to: '/toi', label: 'Kiểm tra máy chủ' }
  if (!token) return { text: 'Gia sư AI cần tài khoản để nhớ trình độ và lỗi sai của bạn.', to: '/dang-nhap', label: 'Đăng nhập hoặc tạo tài khoản' }
  if (!features.ai) return { text: 'Máy chủ này chưa bật Gia sư AI. Người quản trị cần cấu hình khoá Claude API.', to: '/', label: 'Về trang chính' }
  return null
}

export function Tutor() {
  const blocked = useBlocked()
  const nav = useNavigate()
  const [mode, setMode] = useState<Mode | null>(null)
  const [scene, setScene] = useState('')
  const { data, error, retry } = useLoad(async () => (blocked ? [] : (await api<{ chats: Array<{ id: string; title: string; mode: string; updated: number }> }>('/api/ai/chats')).chats), [!!blocked])
  const open = (m: Mode, s: string) => nav(`/gia-su/moi?${new URLSearchParams({ che_do: m, ...(s ? { tinh_huong: s } : {}) })}`)
  return (
    <Page title="Gia sư AI">
      {blocked && <section className="card stack"><p>{blocked.text}</p><Link className="btn" to={blocked.to}>{blocked.label}</Link></section>}
      <Link to="/phong" className="card row"><AudioLines size={30} color="var(--red)" aria-hidden="true" /><span className="grow"><b style={{ fontSize: '1.125rem' }}>Phòng nói chuyện</b><br /><span className="small muted">Nói tiếng Trung trực tiếp với 4 nhân vật, có cả cô giáo đanh đá</span></span></Link>
      <ul className="list">{(Object.keys(MODES) as Mode[]).map((m) => { const [t, d, Icon] = MODES[m]; return <li key={m} className="item" style={{ padding: 0 }}><button className="item" disabled={!!blocked} onClick={() => (SCENES[m] ? (setScene(''), setMode(m)) : open(m, ''))}><Icon size={23} /><span className="grow"><b>{t}</b><br /><span className="small muted">{d}</span></span></button></li> })}</ul>
      <div className="row wrap"><Link className="btn soft sm" to="/dich">Dịch hai chiều</Link><Link className="btn soft sm" to="/dich?muc=hoi-thoai">Tạo hội thoại mẫu</Link></div>
      {!blocked && <><h2>Cuộc trò chuyện trước</h2>{!data ? <Loading error={error} retry={retry} /> : data.length ? <ul className="list">{data.map((c) => <li key={c.id} className="item"><Link className="grow" to={c.mode.startsWith('phong:') ? `/phong/${c.id}` : `/gia-su/${c.id}`}><b>{c.title}</b><br /><span className="small muted">{MODES[c.mode as Mode]?.[0] ?? 'Phòng nói chuyện'} · {new Date(c.updated).toLocaleDateString('vi')}</span></Link><button className="icon" aria-label={`Xoá ${c.title}`} onClick={() => { if (confirm('Xoá cuộc trò chuyện này?')) void api(`/api/ai/chats/${c.id}`, { method: 'DELETE' }).then(retry, (e) => toast(errorText(e))) }}><Trash2 size={18} /></button></li>)}</ul> : <p className="muted">Chưa có. Chọn một chế độ ở trên để bắt đầu.</p>}</>}
      <Sheet open={!!mode} onClose={() => setMode(null)} label={mode ? MODES[mode][0] : ''}>
        {mode && <div className="stack"><div className="chips">{SCENES[mode]!.map((s) => <button key={s} className="chip" style={{ whiteSpace: 'normal', textAlign: 'left' }} aria-pressed={scene === s} onClick={() => setScene(s)}>{s}</button>)}</div><label className="field"><span>Hoặc tự nhập</span><input value={scene} maxLength={200} onChange={(e) => setScene(e.target.value)} /></label><button className="btn full" disabled={!scene.trim()} onClick={() => open(mode, scene.trim())}>Bắt đầu</button></div>}
      </Sheet>
    </Page>
  )
}

const isZh = (l: string) => { const h = l.match(/\p{Script=Han}/gu)?.length ?? 0; return h >= 1 && !/[a-zà-ỹ]/iu.test(l.replace(/\*\*/g, '')) }
const clean = (l: string) => l.replace(/\*\*/g, '').replace(/^[-•\d.\s]+/, '').trim()
function Text({ text }: { text: string }) {
  const { say, busy } = useSay()
  return <>{text.split('\n').map((l, i) => {
    const body = l.split(/(\*\*[^*]+\*\*)/).map((p, k) => (p.startsWith('**') && p.endsWith('**') && p.length > 4 ? <b key={k}>{p.slice(2, -2)}</b> : <Fragment key={k}>{p}</Fragment>))
    return <Fragment key={i}>{i > 0 && '\n'}{isZh(l) ? <button className="line-zh" lang="zh-CN" aria-label={`Nghe: ${clean(l)}`} onClick={() => void say({ text: clean(l) })}><span>{body}</span>{busy === clean(l) ? <Square size={15} /> : <Volume2 size={17} />}</button> : body}</Fragment>
  })}</>
}

interface Msg { role: 'user' | 'assistant'; text: string }
type Ev = { type: 'chat'; id: string } | { type: 'text'; delta: string } | { type: 'saved'; what: 'loi' | 'tu'; items: string[] } | { type: 'done' } | { type: 'error'; message: string }
export function Chat() {
  const { id = 'moi' } = useParams()
  const [q] = useSearchParams()
  const blocked = useBlocked()
  const [mode, setMode] = useState<Mode>((q.get('che_do') as Mode) in MODES ? (q.get('che_do') as Mode) : 'hoi-dap')
  const scene = q.get('tinh_huong') ?? ''
  const [chatId, setChatId] = useState(id === 'moi' ? null : id)
  const [msgs, setMsgs] = useState<Msg[] | null>(id === 'moi' ? [] : null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const role = mode === 'hoi-thoai' || mode === 'cong-xuong'
  const [voice, setVoice] = useState(role)
  const ac = useRef<AbortController | null>(null)
  const canHear = useCanHear()
  const end = useRef<HTMLDivElement>(null)
  const began = useRef(false)

  useEffect(() => () => { ac.current?.abort(); stopAudio() }, [])
  useEffect(() => {
    if (id === 'moi' || blocked) return
    api<{ mode: Mode; messages: Msg[] }>(`/api/ai/chats/${id}`).then((c) => { setMode(c.mode); setMsgs(c.messages) }, (e) => { setMsgs([]); setErr(errorText(e)) })
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [msgs, busy])

  const send = async (t: string) => {
    const say = t.trim()
    if (!say || busy) return
    setErr(null); setText(''); setBusy(true); stopAudio()
    setMsgs((m) => [...(m ?? []), { role: 'user', text: say }, { role: 'assistant', text: '' }])
    const c = (ac.current = new AbortController())
    let full = ''
    let failed = false
    let cid = chatId
    try {
      await stream<Ev>('/api/ai/chat', { ...(chatId ? { chatId } : {}), mode, level: settings().level, scenario: scene, text: say }, (e) => {
        if (e.type === 'chat') cid = e.id
        else if (e.type === 'text') { full += e.delta; setMsgs((m) => [...m!.slice(0, -1), { role: 'assistant', text: full }]) }
        else if (e.type === 'saved') { toast(e.what === 'tu' ? `Đã thêm vào sổ ôn: ${e.items.join('、')}` : 'Thầy đã ghi nhớ lỗi này để ôn lại'); void syncNow() }
        else if (e.type === 'error') { failed = true; setErr(e.message) }
        else if (e.type === 'done') { setChatId(cid); if (cid && id === 'moi') history.replaceState(history.state, '', `/gia-su/${cid}`) }
      }, c.signal)
      if (!failed) {
        logEvent({ type: 'gia-su', ref: mode })
        const zh = full.split('\n').filter(isZh).map(clean)
        if (voice && zh.length) void play({ text: (role ? zh.slice(0, 2) : zh.slice(0, 1)).join(' ') }).catch(() => {})
      }
    } catch (e) { if (!c.signal.aborted) { failed = true; setErr(errorText(e)) } } finally {
      // Lượt bị lỗi không được lưu trên máy chủ: trả lại câu hỏi để gửi lại.
      if (failed) { setMsgs((m) => m!.slice(0, -2)); setText(say) }
      setBusy(false)
    }
  }
  // Với tình huống đã chọn, thầy mở lời trước.
  useEffect(() => { if (id === 'moi' && scene && !blocked && !began.current) { began.current = true; void send(role ? `Mình bắt đầu tình huống: ${scene}. Mời thầy nói trước.` : `Em muốn học: ${scene}`) } }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const heard = async (r: Recording) => {
    setBusy(true); setErr(null)
    if (!canHear) { setBusy(false); setErr('Muốn nói bằng micro, hãy tải bộ giọng nói ở Tôi → AI của bạn.'); return }
    try { const t = await transcribe(r); setBusy(false); if (t) { if (role) void send(t); else setText(t) } else setErr('Chưa nghe rõ. Bạn nói lại nhé.') } catch (e) { setBusy(false); setErr(errorText(e)) }
  }
  if (blocked) return <Page title="Gia sư AI" back="/gia-su"><div className="empty"><p>{blocked.text}</p><Link className="btn" to={blocked.to}>{blocked.label}</Link></div></Page>
  return (
    <Page title={scene || MODES[mode][0]} back="/gia-su" right={<button className="chip" aria-pressed={voice} onClick={() => { setVoice(!voice); stopAudio() }}><Volume2 size={16} />Đọc to</button>}>
      <div className="chat" aria-live="polite" style={{ minHeight: '62dvh', alignContent: 'end' }}>
        {!msgs ? <Loading /> : msgs.length === 0 && !busy && <p className="muted">{MODES[mode][1]}. Thầy trả lời bằng tiếng Việt; chạm vào câu tiếng Trung để nghe.</p>}
        {msgs?.map((m, i) => <div key={i} className={`msg ${m.role === 'user' ? 'me' : 'ai'}`}>{m.text ? (m.role === 'user' ? m.text : <Text text={m.text} />) : <span className="spin" aria-label="Thầy đang trả lời" />}</div>)}
        {err && <p className="note bad" role="alert">{err}</p>}
        <div ref={end} />
      </div>
      <div className="foot"><form className="composer" onSubmit={(e) => { e.preventDefault(); void send(text) }}>
        <div style={{ transform: 'scale(.66)', margin: '-13px -12px' }}><MicButton disabled={busy} max={25} onDone={(r) => void heard(r)} onError={setErr} /></div>
        <textarea rows={1} aria-label="Tin nhắn" placeholder={MODES[mode][3]} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(text) } }} />
        {busy && ac.current && !ac.current.signal.aborted ? <button type="button" className="btn" style={{ padding: 13 }} aria-label="Dừng" onClick={() => { ac.current?.abort(); setBusy(false) }}><Square size={22} /></button> : <button className="btn" style={{ padding: 13 }} aria-label="Gửi" disabled={!text.trim() || busy}><ArrowUp size={24} /></button>}
      </form></div>
    </Page>
  )
}
