import { Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { search, type SearchHit } from '../lib/content.ts'
import { Loading, Page, Pinyin, WordSheet } from '../ui/kit.tsx'

export function Dictionary() {
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') ?? '')
  const [hits, setHits] = useState<SearchHit[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const open = params.get('tu')
  useEffect(() => {
    let live = true
    const t = setTimeout(() => search(q).then((r) => live && setHits(r), (e: Error) => live && setErr(e.message)), 120)
    return () => { live = false; clearTimeout(t) }
  }, [q])
  const show = (h: string | null) => setParams(h ? { q, tu: h } : { q }, { replace: !h })
  return (
    <Page title="Từ điển" back>
      <label className="row" style={{ position: 'relative' }}><span className="sr">Tìm từ</span><Search size={20} style={{ position: 'absolute', left: 14, color: 'var(--muted)' }} /><input type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chữ Hán, pinyin hoặc tiếng Việt" style={{ paddingLeft: 44 }} autoCapitalize="none" autoCorrect="off" /></label>
      {err ? <Loading error={err} /> : !q.trim() ? <p className="muted">Gõ không dấu cũng được, ví dụ: <i>xuexi</i>, <i>hoc tap</i>, <i>khuon</i>.</p> : !hits ? <Loading /> : hits.length ? (
        <ul className="list">{hits.map(({ h, e }) => <li key={h} className="item" style={{ padding: 0 }}><button className="item" onClick={() => show(h)}><span className="zh" style={{ fontSize: '1.375rem', minWidth: 58 }}>{h}</span><span className="grow"><Pinyin p={e[0]} /><br /><span className="small">{e[1]}</span></span></button></li>)}</ul>
      ) : <div className="empty"><p>Không có từ nào khớp “{q}”.</p><Link className="btn soft" to="/dich">Thử dịch bằng AI</Link></div>}
      <WordSheet h={open} onClose={() => show(null)} />
    </Page>
  )
}
