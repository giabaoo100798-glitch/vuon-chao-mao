import type { LevelId } from '@cma/core'
import { ChartNoAxesColumn, ChevronRight, CircleHelp, CloudOff, RefreshCw, Sparkles, UserRound } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { errorText, setBase, useSession } from '../lib/api.ts'
import { native, scheduleReminder } from '../lib/native.ts'
import { setSettings, useSettings } from '../lib/store.ts'
import { syncNow, useSync } from '../lib/sync.ts'
import { useVoiceKit } from '../lib/voice/index.ts'
import { Page, toast } from '../ui/kit.tsx'

export function Me() {
  const s = useSettings()
  const ses = useSession()
  const sync = useSync()
  const kit = useVoiceKit()
  return (
    <Page title="Tôi">
      {ses.user ? (
        <section className="card stack"><Link to="/tai-khoan" className="row"><UserRound size={26} /><div className="grow"><h2>{ses.user.name}</h2><p className="small muted">{ses.user.email}</p></div><ChevronRight size={20} /></Link>
          <div className="row between small"><span className="muted">{sync.running ? 'Đang đồng bộ…' : sync.error ?? (sync.last ? `Đồng bộ lúc ${new Date(sync.last).toLocaleString('vi', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'numeric' })}` : 'Chưa đồng bộ')}</span><button className="btn quiet" disabled={sync.running} onClick={() => void syncNow()}><RefreshCw size={16} />Đồng bộ</button></div></section>
      ) : <section className="card stack"><div className="row"><CloudOff size={24} color="var(--muted)" /><div className="grow"><h2>Chế độ khách</h2><p className="small muted">Tiến độ chỉ lưu trên máy này</p></div></div>{ses.base === null ? <p className="small">Không cần đăng nhập vẫn học được mọi bài. Muốn dùng AI, hãy mở mục AI của bạn.</p> : <Link className="btn full" to="/dang-nhap">Đăng nhập hoặc tạo tài khoản</Link>}</section>}
      <nav className="list"><Link className="item" to="/ai"><Sparkles size={22} /><span className="grow">AI của bạn<br /><span className="small muted">{ses.own ? 'Đã có khoá' : 'Chưa có khoá'} · {kit.job ? 'đang tải bộ giọng nói' : kit.ear && kit.mouth ? 'đã có bộ giọng nói' : 'chưa có bộ giọng nói'}</span></span><ChevronRight size={20} /></Link><Link className="item" to="/tien-do"><ChartNoAxesColumn size={22} /><span className="grow">Tiến độ và lịch sử</span><ChevronRight size={20} /></Link><Link className="item" to="/gioi-thieu"><CircleHelp size={22} /><span className="grow">Giới thiệu, quyền riêng tư, nguồn dữ liệu</span><ChevronRight size={20} /></Link></nav>

      <h2>Học tập</h2>
      <section className="list">
        <label className="item"><span className="grow">Cấp đang học</span><select style={{ width: 'auto' }} value={s.level} onChange={(e) => setSettings({ level: e.target.value as LevelId })}>{[['goc', 'Mất gốc'], ['hsk1', 'HSK 1'], ['hsk2', 'HSK 2'], ['hsk3', 'HSK 3'], ['hsk4', 'HSK 4'], ['hsk5', 'HSK 5'], ['hsk6', 'HSK 6'], ['xuong', 'Công xưởng']].map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        <label className="item"><span className="grow">Mục tiêu mỗi ngày</span><select style={{ width: 'auto' }} value={s.goal} onChange={(e) => setSettings({ goal: Number(e.target.value) })}>{[15, 30, 60, 100].map((n) => <option key={n} value={n}>{n} lượt</option>)}</select></label>
        <label className="item"><span className="grow">Hiện pinyin trên câu</span><input type="checkbox" role="switch" className="switch" checked={s.pinyin} onChange={(e) => setSettings({ pinyin: e.target.checked })} /></label>
        <label className="item"><span className="grow">Giọng đọc câu<br /><span className="small muted">Từ đơn dùng giọng người thật</span></span><select style={{ width: 'auto' }} value={s.voice} onChange={(e) => setSettings({ voice: e.target.value as 'nu' | 'nam' })}><option value="nu">Nữ</option><option value="nam">Nam</option></select></label>
      </section>
      <Reminder time={s.reminder} />
      <h2>Ứng dụng</h2>
      <section className="list"><label className="item"><span className="grow">Giao diện</span><select style={{ width: 'auto' }} value={s.theme} onChange={(e) => setSettings({ theme: e.target.value as 'auto' })}><option value="auto">Theo máy</option><option value="light">Sáng</option><option value="dark">Tối</option></select></label></section>
      <Server />
    </Page>
  )
}

function Reminder({ time }: { time: string | null }) {
  const set = async (t: string | null) => {
    if (!(await scheduleReminder(t))) return toast('Hãy cho phép Chinese Master AI gửi thông báo trong cài đặt điện thoại.')
    setSettings({ reminder: t })
    if (t) toast(`Sẽ nhắc bạn lúc ${t} mỗi ngày`)
  }
  const calendar = () => {
    const [h, m] = (time ?? '20:00').split(':')
    const d = new Date()
    const day = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Chinese Master AI//VI', 'BEGIN:VEVENT', `UID:nhac-hoc-${Date.now()}@chinese-master-ai`, `DTSTAMP:${day}T000000Z`, `DTSTART:${day}T${h}${m}00`, 'DURATION:PT15M', 'RRULE:FREQ=DAILY', 'SUMMARY:Học tiếng Trung', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Học tiếng Trung', 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }))
    a.download = 'nhac-hoc-tieng-trung.ics'
    a.click()
  }
  return (
    <section className="list">
      {native ? <>
        <label className="item"><span className="grow">Nhắc học hằng ngày</span><input type="checkbox" role="switch" className="switch" checked={!!time} onChange={(e) => void set(e.target.checked ? '20:00' : null)} /></label>
        {time && <label className="item"><span className="grow">Giờ nhắc</span><input type="time" style={{ width: 'auto' }} value={time} onChange={(e) => e.target.value && void set(e.target.value)} /></label>}
      </> : <>
        <label className="item"><span className="grow">Giờ nhắc học</span><input type="time" style={{ width: 'auto' }} value={time ?? '20:00'} onChange={(e) => e.target.value && setSettings({ reminder: e.target.value })} /></label>
        <div className="item"><span className="grow small muted">Bản web không tự gửi thông báo được khi đã đóng. Hãy thêm lời nhắc lặp lại vào lịch của máy.</span><button className="btn soft sm" onClick={calendar}>Thêm vào lịch</button></div>
      </>}
    </section>
  )
}

function Server() {
  const { base, features } = useSession()
  const [url, setUrl] = useState(base ?? '')
  const [busy, setBusy] = useState(false)
  const save = async () => { setBusy(true); try { toast((await setBase(url)) ? 'Đã kết nối máy chủ' : 'Chưa kết nối được máy chủ này') } catch (e) { toast(errorText(e)) } finally { setBusy(false) } }
  const yes = (b: boolean | undefined) => (b ? 'có' : 'chưa bật')
  return (
    <details className="card"><summary><b>Máy chủ</b> <span className="muted small">(không bắt buộc)</span> <span className="muted small">{features ? '· đã kết nối' : '· chưa kết nối'}</span></summary>
      <div className="stack" style={{ marginTop: 12 }}>
        <label className="field"><span>Địa chỉ</span><input type="url" inputMode="url" autoCapitalize="none" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://tieng-trung.example.com" /></label>
        {base === null && <p className="small muted">Chỉ cần khi nhiều người cùng dùng hoặc muốn đồng bộ nhiều máy. Dùng một mình thì cứ để trống.</p>}
        <button className="btn soft sm" disabled={busy} onClick={() => void save()}>Lưu và kiểm tra</button>
        {features && <p className="small muted">Gia sư AI: {yes(features.ai)} · Nhận dạng giọng nói: {yes(features.asr)} · Giọng đọc câu: {yes(features.tts)} · Email: {yes(features.mail)}</p>}
      </div>
    </details>
  )
}
