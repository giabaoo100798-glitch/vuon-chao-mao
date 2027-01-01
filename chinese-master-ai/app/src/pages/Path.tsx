import type { LevelId } from '@cma/core'
import { Check, ChevronRight, ClipboardCheck } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { getIndex } from '../lib/content.ts'
import { levelDone } from '../lib/plan.ts'
import { lessonOf, setSettings, useSettings, useStore } from '../lib/store.ts'
import { Bar, Loading, Page, useLoad } from '../ui/kit.tsx'

export function Path() {
  const { data, error, retry } = useLoad(getIndex, [])
  const { level } = useSettings()
  const done = useStore(() => data?.levels.map(levelDone))
  return (
    <Page title="Lộ trình">
      {!data ? <Loading error={error} retry={retry} /> : data.levels.map((l, i) => (
        <Link key={l.id} to={`/hoc/${l.id}`} className="card stack">
          <div className="row between"><h2>{l.name}</h2>{l.id === level && <span className="tag ok">Đang học</span>}</div>
          <p className="muted">{l.desc}</p>
          <Bar v={done![i]!.done} of={done![i]!.total} label={`Tiến độ ${l.name}`} />
          <p className="small muted">{l.lessons.length} bài{l.packs > 0 && ` · ${l.packs} gói từ`} · {l.wordCount.toLocaleString('vi')} từ</p>
        </Link>
      ))}
    </Page>
  )
}

export function Level() {
  const { level: id } = useParams()
  const { data, error, retry } = useLoad(getIndex, [])
  const { level: cur } = useSettings()
  const [all, setAll] = useState(false)
  const l = data?.levels.find((x) => x.id === id)
  useStore(() => 0)
  if (!l) return <Page title="Lộ trình" back="/hoc"><Loading error={data ? 'Không có cấp học này.' : error} retry={retry} /></Page>
  const packs = Array.from({ length: l.packs }, (_, i) => ({ n: i + 1, p: lessonOf(`goi:${l.id}:${i + 1}`) }))
  const firstOpen = Math.max(0, packs.findIndex((x) => !x.p?.done))
  const shown = all ? packs : packs.slice(Math.max(0, firstOpen - 2), firstOpen + 6)
  return (
    <Page title={l.name} back="/hoc">
      <p className="muted">{l.desc}</p>
      {l.id !== cur && l.id !== 'xuong' && <button className="btn soft sm" style={{ justifySelf: 'start' }} onClick={() => setSettings({ level: l.id as LevelId })}>Chọn làm cấp đang học</button>}
      <ol className="list">
        {l.lessons.map((x, i) => {
          const p = lessonOf(x.id)
          return (
            <li key={x.id} className="item" style={{ padding: 0 }}>
              <Link to={`/bai/${x.id}`} className="item">
                <span className={`tag${p?.done ? ' ok' : ''}`} style={{ minWidth: 34, textAlign: 'center' }}>{p?.done ? <Check size={15} style={{ verticalAlign: -3 }} aria-label="Đã đạt" /> : i + 1}</span>
                <span className="grow"><b>{x.title}</b><br /><span className="muted small"><span className="zh">{x.zh}</span> · {x.count} từ{p?.best ? ` · cao nhất ${p.best}` : ''}</span></span>
                <ChevronRight size={20} />
              </Link>
            </li>
          )
        })}
      </ol>
      <Link to={`/kiem-tra/tong/${l.id}`} className="card row"><ClipboardCheck size={24} color="var(--jade)" /><div className="grow"><h3>Kiểm tra tổng hợp</h3><p className="small muted">24 câu đủ các dạng, lấy ngẫu nhiên trong cấp</p></div><ChevronRight size={20} /></Link>
      {l.packs > 0 && <>
        <h2>Gói từ vựng bổ sung</h2>
        <p className="muted small">Các từ {l.name} chưa xuất hiện trong bài học, mỗi gói tối đa 20 từ.</p>
        <ul className="list">{shown.map(({ n, p }) => <li key={n} className="item" style={{ padding: 0 }}><Link className="item" to={`/goi/${l.id}/${n}`}><span className={`tag${p?.done ? ' ok' : ''}`}>{n}</span><span className="grow">Gói {n}{p?.best ? <span className="muted small"> · cao nhất {p.best}</span> : ''}</span>{p?.done && <Check size={18} color="var(--jade)" aria-label="Đã đạt" />}<ChevronRight size={20} /></Link></li>)}</ul>
        {packs.length > shown.length && <button className="btn quiet" onClick={() => setAll(true)}>Xem cả {packs.length} gói</button>}
      </>}
    </Page>
  )
}
