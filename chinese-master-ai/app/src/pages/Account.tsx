import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import { api, errorText, setUser, useSession, type User } from '../lib/api.ts'
import { platform } from '../lib/native.ts'
import { settings } from '../lib/store.ts'
import { enter, leave } from '../lib/sync.ts'
import { Page, Sheet, toast } from '../ui/kit.tsx'

type View = 'vao' | 'moi' | 'quen' | 'ma'
type Auth = { token: string; user: User }
export function Login() {
  const nav = useNavigate()
  const { token, base } = useSession()
  const [v, setV] = useState<View>('vao')
  const [f, setF] = useState({ name: '', email: '', password: '', code: '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  if (token && !busy) return <Navigate to="/" replace />
  const bind = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) })
  const go = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null)
    try {
      if (v === 'quen') { await api('/api/auth/forgot', { json: { email: f.email } }); toast('Nếu email đã đăng ký, mã đặt lại đang được gửi tới hộp thư.'); setV('ma'); return }
      const r = v === 'vao' ? await api<Auth>('/api/auth/login', { json: { email: f.email, password: f.password, device: platform } })
        : v === 'moi' ? await api<Auth>('/api/auth/register', { json: { name: f.name, email: f.email, password: f.password, device: platform } })
        : await api<Auth>('/api/auth/reset', { json: { email: f.email, code: f.code, password: f.password } })
      await enter(r)
      toast(`Chào ${r.user.name}!`)
      nav('/', { replace: true })
    } catch (x) { setErr(errorText(x)) } finally { setBusy(false) }
  }
  const T = { vao: 'Đăng nhập', moi: 'Tạo tài khoản', quen: 'Quên mật khẩu', ma: 'Đặt lại mật khẩu' }[v]
  return (
    <Page title={T} back>
      {base === null && <p className="note">Ứng dụng chưa biết địa chỉ máy chủ. {settings().onboarded ? <Link className="link" to="/toi">Nhập địa chỉ máy chủ</Link> : 'Hãy bắt đầu học trước, rồi nhập địa chỉ trong mục Tôi.'}</p>}
      <form className="stack" onSubmit={(e) => void go(e)} style={{ gap: 16 }}>
        {v === 'moi' && <label className="field"><span>Tên của bạn</span><input required maxLength={60} autoComplete="name" {...bind('name')} /></label>}
        <label className="field"><span>Email</span><input required type="email" autoComplete="email" autoCapitalize="none" {...bind('email')} /></label>
        {v === 'ma' && <label className="field"><span>Mã 8 số trong email</span><input required inputMode="numeric" autoComplete="one-time-code" {...bind('code')} /></label>}
        {v !== 'quen' && <label className="field"><span>{v === 'ma' ? 'Mật khẩu mới' : 'Mật khẩu'}</span><input required type="password" minLength={v === 'vao' ? 1 : 8} autoComplete={v === 'vao' ? 'current-password' : 'new-password'} {...bind('password')} />{v !== 'vao' && <span className="small muted" style={{ fontWeight: 400 }}>Ít nhất 8 ký tự</span>}</label>}
        {err && <p className="note bad" role="alert">{err}</p>}
        <button className="btn full" disabled={busy || base === null}>{busy && <span className="spin" />}{v === 'quen' ? 'Gửi mã' : T}</button>
      </form>
      <div className="stack tight" style={{ justifyItems: 'center' }}>
        {v === 'vao' ? <><button className="btn quiet" onClick={() => { setV('moi'); setErr(null) }}>Chưa có tài khoản? Tạo mới</button><button className="btn quiet" onClick={() => { setV('quen'); setErr(null) }}>Quên mật khẩu</button></> : <button className="btn quiet" onClick={() => { setV('vao'); setErr(null) }}>Quay lại đăng nhập</button>}
      </div>
      <p className="small muted">Tiến độ bạn đã học ở chế độ khách sẽ được gộp vào tài khoản.</p>
    </Page>
  )
}

export function Account() {
  const { user } = useSession()
  const nav = useNavigate()
  const [name, setName] = useState(user?.name ?? '')
  const [pw, setPw] = useState({ current: '', password: '' })
  const [del, setDel] = useState<string | null>(null)
  if (!user) return <Navigate to="/toi" replace />
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); toast(ok) } catch (e) { toast(errorText(e)) } }
  const out = async () => {
    if (!(await leave())) { if (!confirm('Còn tiến độ chưa gửi được lên máy chủ. Đăng xuất bây giờ sẽ mất phần đó. Vẫn đăng xuất?')) return; await leave(true) }
    nav('/', { replace: true })
  }
  const exportAll = () => run(async () => {
    const d = await api<unknown>('/api/me/export')
    const file = new File([JSON.stringify(d, null, 2)], 'chinese-master-du-lieu.json', { type: 'application/json' })
    if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] })
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click()
  }, 'Đã xuất dữ liệu')
  return (
    <Page title="Tài khoản" back="/toi">
      <form className="card stack" onSubmit={(e) => { e.preventDefault(); void run(async () => setUser((await api<{ user: User }>('/api/me', { method: 'PATCH', json: { name } })).user), 'Đã đổi tên') }}><p className="muted">{user.email}</p><label className="field"><span>Tên</span><input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></label><button className="btn soft">Lưu tên</button></form>
      <form className="card stack" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api('/api/auth/password', { json: pw }); setPw({ current: '', password: '' }) }, 'Đã đổi mật khẩu. Các thiết bị khác đã bị đăng xuất.') }}><h2>Đổi mật khẩu</h2><label className="field"><span>Mật khẩu hiện tại</span><input type="password" required autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></label><label className="field"><span>Mật khẩu mới</span><input type="password" required minLength={8} autoComplete="new-password" value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} /></label><button className="btn soft">Đổi mật khẩu</button></form>
      <button className="btn line" onClick={() => void exportAll()}>Tải dữ liệu của tôi</button>
      <button className="btn line" onClick={() => void out()}>Đăng xuất</button>
      <button className="btn quiet" style={{ color: 'var(--red)' }} onClick={() => setDel('')}>Xoá tài khoản</button>
      <Sheet open={del !== null} onClose={() => setDel(null)} label="Xoá tài khoản?"><form className="stack" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api('/api/me/delete', { json: { password: del } }); await leave(true); nav('/', { replace: true }) }, 'Đã xoá tài khoản') }}><p>Toàn bộ tiến độ, lịch sử và trò chuyện sẽ bị xoá vĩnh viễn trên máy chủ và máy này.</p><label className="field"><span>Nhập mật khẩu để xác nhận</span><input type="password" required value={del ?? ''} onChange={(e) => setDel(e.target.value)} /></label><button className="btn red full">Xoá vĩnh viễn</button></form></Sheet>
    </Page>
  )
}
