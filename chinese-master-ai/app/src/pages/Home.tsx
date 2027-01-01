import { streak, type StudyEvent } from '@cma/core'
import { ArrowRight, AudioLines, Factory, Flame, Languages, Mic, PenLine, Search } from 'lucide-react'
import { Link } from 'react-router'
import { getIndex } from '../lib/content.ts'
import { useSession } from '../lib/api.ts'
import { dueCount, nextLesson, ORDER, todayCount } from '../lib/plan.ts'
import { lessonOf, list, useSettings, useStore } from '../lib/store.ts'
import { Bar, Loading, Page, Tian, useLoad } from '../ui/kit.tsx'

function Title({ zh }: { zh: string }) {
  const t = zh.split(/[^\p{Script=Han}]/u).find((x) => x) ?? zh
  return t.length > 6 ? <p className="zh" style={{ fontSize: '1.75rem' }}>{zh}</p> : <Tian text={t} size={Math.min(66, 300 / t.length)} />
}
export function Home() {
  const s = useSettings()
  const { user, base } = useSession()
  const { data, error, retry } = useLoad(getIndex, [])
  const today = useStore(todayCount)
  const due = useStore(dueCount)
  const days = useStore(() => streak(list<StudyEvent>('event')))
  const here = data?.levels.find((l) => l.id === s.level)
  const lesson = useStore(() => (here ? nextLesson(here) : null))
  const started = useStore(() => (lesson ? (lessonOf(lesson.id)?.steps.length ?? 0) > 0 : false))
  const after = ORDER[ORDER.indexOf(s.level) + 1]
  return (
    <Page title={user ? `Chào ${user.name}` : 'Hôm nay'} right={<Link to="/tu-dien" className="icon" aria-label="Tra từ điển"><Search size={23} /></Link>}>
      <section className="card stack">
        <div className="row between">
          <p><b>{today}</b><span className="muted"> / {s.goal} lượt hôm nay</span></p>
          <Link to="/tien-do" className="row" style={{ gap: 6 }}><Flame size={19} color="var(--red)" aria-hidden="true" /><b>{days}</b><span className="muted">ngày liền</span></Link>
        </div>
        <Bar v={Math.min(today, s.goal)} of={s.goal} label="Mục tiêu hôm nay" />
      </section>

      {due > 0 && <Link to="/on-tap/the" className="card row"><div className="grow"><h2>{due} từ cần ôn</h2><p className="muted small">Ôn đúng lúc sắp quên giúp nhớ lâu nhất</p></div><span className="btn sm">Ôn ngay</span></Link>}

      {!here ? <Loading error={error} retry={retry} /> : lesson ? (
        <Link to={`/bai/${lesson.id}`} className="card stack" style={{ gap: 16 }}>
          <p className="muted small">{here.name} · Bài {here.lessons.findIndex((l) => l.id === lesson.id) + 1}</p>
          <div className="row"><Title zh={lesson.zh} /></div>
          <h2 style={{ fontSize: '1.25rem' }}>{lesson.title}</h2>
          <span className="btn full">{started ? 'Học tiếp' : 'Bắt đầu bài này'}<ArrowRight size={19} /></span>
        </Link>
      ) : (
        <section className="card stack"><h2>Bạn đã xong các bài {here.name}</h2><p className="muted">Học nốt các gói từ vựng, hoặc chuyển sang cấp tiếp theo.</p><div className="row wrap"><Link className="btn soft sm" to={`/hoc/${here.id}`}>Gói từ vựng</Link>{after && <Link className="btn sm" to={`/hoc/${after}`}>Cấp tiếp theo</Link>}</div></section>
      )}

      <Link to="/phong" className="card row"><AudioLines size={30} color="var(--red)" aria-hidden="true" /><div className="grow"><h2>Phòng nói chuyện</h2><p className="muted small">Bấm micro và nói tiếng Trung, AI đáp lại bằng giọng nói</p></div></Link>

      <h2>Luyện kỹ năng</h2>
      <nav className="tiles" aria-label="Luyện kỹ năng">
        <Link className="tile" to="/noi"><Mic size={24} />Nói và thanh điệu</Link>
        <Link className="tile" to="/viet"><PenLine size={24} />Viết chữ Hán</Link>
        <Link className="tile" to="/hoc/xuong"><Factory size={24} />Tiếng Trung công xưởng</Link>
        <Link className="tile" to="/dich"><Languages size={24} />Dịch Việt – Trung</Link>
      </nav>
      {!user && <p className="muted small">Bạn đang học ở chế độ khách, tiến độ chỉ lưu trên máy này.{base !== null && <> <Link className="link" to="/dang-nhap">Tạo tài khoản</Link> để đồng bộ và dùng Gia sư AI.</>}</p>}
    </Page>
  )
}
