import { CircleCheck, KeyRound, Mic } from 'lucide-react'
import { useState } from 'react'
import { errorText, setOwnKey, useSession } from '../lib/api.ts'
import { native } from '../lib/native.ts'
import { installVoice, pauseVoice, removeVoice, useVoiceKit } from '../lib/voice/index.ts'
import { Page, toast, useLoad } from '../ui/kit.tsx'

/** Dùng AI một mình, không máy chủ: khoá Claude API của người học và bộ giọng nói tải về máy. */
export function OwnAi() {
  return <Page title="AI của bạn" back="/toi"><Key /><Voice /></Page>
}

const mb = (n: number) => Math.round(n / 1e6).toLocaleString('vi')

function Key() {
  const { own } = useSession()
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const { data } = useLoad(async () => (own ? (await import('../lib/own-ai.ts')).usage() : null), [own])
  const save = async () => {
    const k = key.trim()
    setErr(null)
    if (!/^sk-ant-[\w-]{20,}$/.test(k)) return setErr('Khoá phải bắt đầu bằng sk-ant- và được chép đủ cả dòng. Hãy chép lại.')
    setBusy(true)
    try {
      await (await import('../lib/own-ai.ts')).testKey(k)
      await setOwnKey(k)
      setKey('')
      toast('Đã nối với Claude')
    } catch (e) { setErr(errorText(e)) } finally { setBusy(false) }
  }
  if (own) return (
    <section className="card stack">
      <div className="row"><CircleCheck size={26} color="var(--jade)" aria-hidden="true" /><div className="grow"><h2>Đã có khoá Claude API</h2><p className="small muted">{data ? `Tháng này: ${data.calls} lượt, ${data.usd < 0.01 ? 'dưới 0,01' : `khoảng ${data.usd.toLocaleString('vi', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`} USD` : 'Gia sư AI, phòng nói chuyện và dịch đã sẵn sàng'}</p></div></div>
      <p className="small muted">Số tiền chỉ là ước tính. Số đúng nằm ở trang Usage của platform.claude.com.</p>
      <button className="btn line sm" onClick={() => { if (confirm('Xoá khoá khỏi máy này?')) void setOwnKey(null).then(() => toast('Đã xoá khoá khỏi máy')) }}>Xoá khoá</button>
    </section>
  )
  return (
    <section className="card stack">
      <div className="row"><KeyRound size={26} color="var(--jade)" aria-hidden="true" /><div className="grow"><h2>Khoá Claude API</h2><p className="small muted">Để gia sư, phòng nói chuyện và phần dịch hoạt động</p></div></div>
      <ol className="steps stack tight">
        <li>Mở <a className="link" href="https://platform.claude.com" target="_blank" rel="noreferrer">platform.claude.com</a> và tạo tài khoản. Gói Claude Pro trên claude.ai không dùng thay được.</li>
        <li>Vào <b>Billing</b>, nạp mức nhỏ nhất và tắt <b>Auto reload</b> để không bị tự trừ thêm tiền.</li>
        <li>Vào <b>API keys</b>, bấm <b>Create key</b>, rồi chép dòng bắt đầu bằng <b>sk-ant-</b>.</li>
        <li>Dán vào ô dưới đây.</li>
      </ol>
      <label className="field"><span>Khoá của bạn</span><input type="password" autoComplete="off" autoCapitalize="none" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-…" /></label>
      {err && <p className="note bad" role="alert">{err}</p>}
      <button className="btn full" disabled={busy || !key.trim()} onClick={() => void save()}>{busy ? <><span className="spin" />Đang thử khoá</> : 'Lưu và thử'}</button>
      <p className="small muted">{native ? 'Khoá được mã hoá và cất trong kho khoá của điện thoại' : 'Khoá được lưu trong trình duyệt này, nên chỉ nhập trên máy của riêng bạn'}. Ứng dụng chỉ gửi khoá tới Claude. Đừng gửi khoá này cho người khác.</p>
    </section>
  )
}

function Voice() {
  const k = useVoiceKit()
  const full = !!k.ear && k.mouth
  const part = !!k.ear !== k.mouth
  return (
    <section className="card stack">
      <div className="row">{full && !k.job ? <CircleCheck size={26} color="var(--jade)" aria-hidden="true" /> : <Mic size={26} color="var(--jade)" aria-hidden="true" />}<div className="grow"><h2>{full && !k.job ? 'Đã có bộ giọng nói' : 'Bộ giọng nói'}</h2><p className="small muted">{full && !k.job ? `Nghe và đọc tiếng Trung ngay trên máy${k.ear === 'nghe-ky' ? '' : ', bản gọn cho máy này'}` : 'Để nói bằng micro, nghe AI trả lời và chấm đủ phụ âm, vần'}</p></div></div>
      {k.job ? <>
        <div className="bar" role="progressbar" aria-label="Đang tải bộ giọng nói" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((k.job.got / k.job.total) * 100)}><i style={{ width: `${(k.job.got / k.job.total) * 100}%` }} /></div>
        <div className="row between"><span className="small" aria-live="off">{mb(k.job.got)} / {mb(k.job.total)} MB</span><button className="btn quiet" onClick={pauseVoice}>Tạm dừng</button></div>
        <p className="small muted">Giữ ứng dụng mở cho tới khi tải xong.</p>
      </> : full ? <button className="btn line sm" onClick={() => { if (confirm('Xoá bộ giọng nói để lấy lại dung lượng?')) void removeVoice() }}>Xoá khỏi máy</button> : <>
        <p className="small">Tải một lần, từ 160 đến 320 MB tuỳ sức máy. Nên dùng Wi-Fi.</p>
        <button className="btn full" onClick={() => void installVoice()}>{part || k.error ? 'Tải tiếp' : 'Tải về'}</button>
      </>}
      {k.error && <p className="note bad" role="alert">{k.error}</p>}
      <p className="small muted">Giọng nói của bạn được xử lý ngay trên máy, không gửi đi đâu.</p>
    </section>
  )
}
