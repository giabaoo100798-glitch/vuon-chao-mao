import { parsePinyin, isPunct, plain, type Sentence, type Word } from '@cma/core'
import { ArrowLeft, Check, Pause, Plus, Volume2, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { errorText } from '../lib/api.ts'
import { play, playSyllable, stopAudio, type Utterance } from '../lib/audio.ts'
import { getWords } from '../lib/content.ts'
import { addWord, cardOf, useSettings, useStore } from '../lib/store.ts'

// ───── Thông báo ngắn ─────
let show: (m: string) => void = () => {}
export const toast = (m: string) => show(m)
export function Toaster() {
  const [m, setM] = useState<{ t: string; k: number } | null>(null)
  show = (t) => setM({ t, k: Date.now() })
  useEffect(() => { if (!m) return; const t = setTimeout(() => setM(null), 3800); return () => clearTimeout(t) }, [m])
  return <div role="status" aria-live="polite">{m && <div className="toast">{m.t}</div>}</div>
}

/** Tải dữ liệu bất đồng bộ kèm trạng thái lỗi và nút thử lại. */
export function useLoad<T>(fn: () => Promise<T>, deps: readonly unknown[]): { data: T | undefined; error: string | null; retry: () => void } {
  const [n, setN] = useState(0)
  const key = [...deps, n]
  const [s, set] = useState<{ key: readonly unknown[]; data: T | undefined; error: string | null }>({ key, data: undefined, error: null })
  // Khi tham số đổi, lần dựng hình đầu tiên vẫn còn kết quả cũ: coi như chưa có để không lẫn dữ liệu.
  const fresh = s.key.length === key.length && s.key.every((x, i) => Object.is(x, key[i]))
  useEffect(() => {
    let live = true
    fn().then((data) => live && set({ key, data, error: null }), (e) => live && set({ key, data: undefined, error: errorText(e) }))
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, key)
  return { data: fresh ? s.data : undefined, error: fresh ? s.error : null, retry: () => setN(n + 1) }
}
export function Loading({ error, retry }: { error?: string | null; retry?: () => void }) {
  if (error) return <div className="empty"><p>{error}</p>{retry && <button className="btn soft" onClick={retry}>Thử lại</button>}</div>
  return <div className="empty muted" aria-busy="true"><span className="spin" /><span className="sr">Đang tải</span></div>
}

// ───── Khung trang ─────
export function Page({ title, back, right, children }: { title: string; back?: boolean | string; right?: ReactNode; children: ReactNode }) {
  const nav = useNavigate()
  useEffect(() => { document.title = `${title} – Chinese Master AI` }, [title])
  useEffect(() => () => stopAudio(), [])
  return (
    <>
      <header className="top">
        {back && <button className="icon" aria-label="Quay lại" onClick={() => (typeof back === 'string' ? nav(back) : history.length > 1 ? nav(-1) : nav('/'))}><ArrowLeft size={24} /></button>}
        <h1>{title}</h1>
        {right}
      </header>
      <main className="page">{children}</main>
    </>
  )
}
export function Sheet({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (open) d?.showModal()
    return () => d?.close()
  }, [open])
  if (!open) return null
  return (
    <dialog ref={ref} className="sheet" aria-label={label} onCancel={(e) => { e.preventDefault(); onClose() }} onClick={(e) => { if (e.target === ref.current) onClose() }}>
      <div><div className="row between"><h2>{label}</h2><button className="icon" aria-label="Đóng" onClick={onClose}><X size={22} /></button></div>{children}</div>
    </dialog>
  )
}

export const Bar = ({ v, of, second = 0, label }: { v: number; of: number; second?: number; label: string }) => (
  <div className="bar" role="progressbar" aria-label={label} aria-valuenow={Math.round((100 * v) / Math.max(1, of))} aria-valuemin={0} aria-valuemax={100}>
    {v > 0 && <i style={{ width: `${(100 * v) / Math.max(1, of)}%` }} />}
    {second > 0 && <i className="b" style={{ width: `${(100 * second) / Math.max(1, of)}%` }} />}
  </div>
)

// ───── Chữ và âm ─────
/** Pinyin tô màu theo thanh: 1 xanh dương, 2 lục, 3 tím, 4 đỏ. */
export function Pinyin({ p }: { p: string }) {
  if (!p) return null
  return <span className="py" lang="zh-Latn">{p.split(/\s+/).map((s, i) => <span key={i}>{i > 0 && ' '}<i className={`t${parsePinyin(s)[0]?.tone ?? 5}`}>{s}</i></span>)}</span>
}
export const Tian = ({ text, size = 88 }: { text: string; size?: number }) => (
  <span className="tians zh" lang="zh-CN" aria-label={text}>{[...text].map((c, i, a) => <span key={i} className="tian" style={{ ['--s' as string]: `min(${size}px, (100vw - 136px) / ${a.length})` }}><span aria-hidden="true">{c}</span></span>)}</span>
)

const told = new Set<string>()
export function useSay() {
  const [busy, setBusy] = useState<string | null>(null)
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  const say = useCallback(async (u: Utterance, slow = false) => {
    const k = u.text + (slow ? '~' : '')
    setBusy(k)
    try {
      const src = await play(u, { slow })
      if (src === 'ghep' && !told.has(src)) { told.add(src); toast('Đang ghép từng âm tiết vì máy chưa có giọng đọc từ này.') }
    } catch (e) { toast(errorText(e)) } finally { if (live.current) setBusy((b) => (b === k ? null : b)) }
  }, [])
  return { busy, say }
}
export function Say({ u, big, slow }: { u: Utterance; big?: boolean; slow?: boolean }) {
  const { busy, say } = useSay()
  const on = busy !== null
  return (
    <button type="button" className={`say${big ? ' big' : ''}${on ? ' busy' : ''}`} aria-label={on ? 'Dừng' : `${slow ? 'Nghe chậm' : 'Nghe'}: ${u.text}`} onClick={(e) => { e.stopPropagation(); if (on) stopAudio(); else void say(u, slow) }}>
      {on ? <Pause size={big ? 24 : 18} /> : slow ? 'Chậm' : <Volume2 size={big ? 26 : 19} />}
    </button>
  )
}
export const SaySyllable = ({ s }: { s: string }) => (
  <button className="chip" onClick={() => void playSyllable(s).catch((e) => toast(errorText(e)))}><Volume2 size={16} /><Pinyin p={s} /></button>
)
export const wordSound = (w: Word): Utterance => ({ text: w.h, pinyin: w.p, a: w.a })
export const sentenceSound = (s: Sentence): Utterance => ({ text: plain(s), pinyin: s.p.filter(Boolean).join(' ') })

/** Chữ Hán có pinyin phía trên; chạm vào từ để tra nghĩa. */
export function SentenceText({ s, hit, hidePinyin }: { s: Pick<Sentence, 'w' | 'p'>; hit?: string | undefined; hidePinyin?: boolean | undefined }) {
  const { pinyin } = useSettings()
  const [word, setWord] = useState<string | null>(null)
  const py = pinyin && !hidePinyin && s.p.some(Boolean)
  return <>
    <div className="sent" lang={s.p.some(Boolean) ? 'zh-CN' : undefined}>
      {s.w.map((w, i) => {
        // Dấu câu đi liền với từ trước để không rơi xuống đầu dòng.
        if (i > 0 && isPunct(w)) return null
        let tail = ''
        for (let k = i + 1; k < s.w.length && isPunct(s.w[k]!); k++) tail += s.w[k]!
        const inner = <>{py && <span className="py">{s.p[i] ? <Pinyin p={s.p[i]!} /> : ' '}</span>}<span className={`zh${w === hit ? ' hit' : ''}`}>{w}</span></>
        return <span key={i} className="bit">{s.p[i] && !isPunct(w) ? <button type="button" onClick={() => setWord(w)}>{inner}</button> : <span>{inner}</span>}{tail && <span className="zh">{tail}</span>}</span>
      })}
    </div>
    <WordSheet h={word} onClose={() => setWord(null)} />
  </>
}
export function SentenceView({ s, hit, hidePinyin, hideVi, actions }: { s: Sentence; hit?: string; hidePinyin?: boolean; hideVi?: boolean; actions?: ReactNode }) {
  return (
    <div className="row" style={{ alignItems: 'flex-start' }}>
      <div className="grow stack tight">
        <SentenceText s={s} hit={hit} hidePinyin={hidePinyin} />
        {!hideVi && <p className="muted">{s.vi}</p>}
      </div>
      <div className="row" style={{ gap: 6 }}><Say u={sentenceSound(s)} />{actions}</div>
    </div>
  )
}

export function SaveWord({ h }: { h: string }) {
  const saved = useStore(() => !!cardOf(h))
  return saved
    ? <span className="tag ok"><Check size={13} style={{ verticalAlign: -2 }} /> Trong sổ ôn tập</span>
    : <button className="btn soft sm" onClick={() => { addWord(h); toast(`Đã thêm ${h} vào sổ ôn tập`) }}><Plus size={17} />Lưu để ôn</button>
}

export function WordBody({ w, link = true }: { w: Word; link?: boolean }) {
  const nav = useNavigate()
  const chars = [...new Set([...w.h].filter((c) => /\p{Script=Han}/u.test(c)))]
  return (
    <div className="stack">
      {/* Chữ một hàng, pinyin một hàng riêng bên dưới: từ dài mấy cũng không bị ép cột. */}
      <div className="row between"><Tian text={w.h} size={w.h.length > 3 ? 54 : w.h.length > 2 ? 68 : 76} /><Say u={wordSound(w)} big /></div>
      <div className="row between">
        <div className="grow">
          <p style={{ fontSize: '1.375rem', lineHeight: 1.4 }}><Pinyin p={w.p} /></p>
          <p style={{ fontSize: '1.125rem', fontWeight: 600 }}>{w.vi}</p>
          {w.hv && <p className="muted small">Hán Việt: {w.hv}</p>}
        </div>
        <span style={{ width: 56, flex: 'none', display: 'grid', placeItems: 'center' }}><Say u={wordSound(w)} slow /></span>
      </div>
      <div className="card flat"><h3>Cách nhớ</h3><p>{w.mem}</p></div>
      {w.ex.length > 0 && <div className="stack"><h3>Ví dụ</h3>{w.ex.map((s, i) => <SentenceView key={i} s={s} hit={w.h} />)}</div>}
      <div className="row wrap">
        <SaveWord h={w.h} />
        {link && chars.map((c) => <button key={c} className="btn line sm" onClick={() => nav(`/viet/${encodeURIComponent(c)}`)}>Viết <span className="zh">{c}</span></button>)}
      </div>
    </div>
  )
}
export function WordSheet({ h, onClose }: { h: string | null; onClose: () => void }) {
  const { data, error } = useLoad(async () => (h ? { h, w: (await getWords([h]))[0] ?? null, parts: await getWords([...h]) } : null), [h])
  return (
    <Sheet open={!!h} onClose={onClose} label={h ?? ''}>
      {!data ? <Loading error={error} /> : data.w ? <WordBody w={data.w} />
        : data.parts.length ? <div className="stack"><p className="muted">Cụm này không có mục riêng trong từ điển. Nghĩa từng chữ:</p>{data.parts.map((w) => <div key={w.h} className="row"><Tian text={w.h} size={48} /><div className="grow"><Pinyin p={w.p} /><p>{w.vi}</p></div><Say u={wordSound(w)} /></div>)}</div>
        : <p className="muted">Từ này chưa có trong từ điển của ứng dụng. Bạn có thể hỏi Gia sư AI.</p>}
    </Sheet>
  )
}
