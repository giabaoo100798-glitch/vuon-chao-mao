import { BookOpen, Bot, Home as HomeIcon, Layers, UserRound } from 'lucide-react'
import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react'
import { NavLink, Route, Routes, useLocation } from 'react-router'
import { dueCards } from '@cma/core'
import { cards, useSettings, useStore } from './lib/store.ts'
import { Loading, Toaster } from './ui/kit.tsx'
import { Home } from './pages/Home.tsx'
import { Onboarding } from './pages/Onboarding.tsx'

const Path = lazy(() => import('./pages/Path.tsx').then((m) => ({ default: m.Path })))
const Level = lazy(() => import('./pages/Path.tsx').then((m) => ({ default: m.Level })))
const LessonPage = lazy(() => import('./pages/Lesson.tsx').then((m) => ({ default: m.LessonPage })))
const PackPage = lazy(() => import('./pages/Pack.tsx').then((m) => ({ default: m.PackPage })))
const QuizPage = lazy(() => import('./pages/Quiz.tsx').then((m) => ({ default: m.QuizPage })))
const Review = lazy(() => import('./pages/Review.tsx').then((m) => ({ default: m.Review })))
const Cards = lazy(() => import('./pages/Review.tsx').then((m) => ({ default: m.Cards })))
const Dictionary = lazy(() => import('./pages/Dictionary.tsx').then((m) => ({ default: m.Dictionary })))
const Write = lazy(() => import('./pages/Write.tsx').then((m) => ({ default: m.Write })))
const WriteChar = lazy(() => import('./pages/Write.tsx').then((m) => ({ default: m.WriteChar })))
const Radicals = lazy(() => import('./pages/Write.tsx').then((m) => ({ default: m.Radicals })))
const Speak = lazy(() => import('./pages/Speak.tsx').then((m) => ({ default: m.Speak })))
const Tutor = lazy(() => import('./pages/Tutor.tsx').then((m) => ({ default: m.Tutor })))
const Chat = lazy(() => import('./pages/Tutor.tsx').then((m) => ({ default: m.Chat })))
const Lobby = lazy(() => import('./pages/Room.tsx').then((m) => ({ default: m.Lobby })))
const Room = lazy(() => import('./pages/Room.tsx').then((m) => ({ default: m.Room })))
const Translate = lazy(() => import('./pages/Translate.tsx').then((m) => ({ default: m.Translate })))
const Progress = lazy(() => import('./pages/Progress.tsx').then((m) => ({ default: m.Progress })))
const Me = lazy(() => import('./pages/Me.tsx').then((m) => ({ default: m.Me })))
const Login = lazy(() => import('./pages/Account.tsx').then((m) => ({ default: m.Login })))
const Account = lazy(() => import('./pages/Account.tsx').then((m) => ({ default: m.Account })))
const About = lazy(() => import('./pages/About.tsx').then((m) => ({ default: m.About })))
const OwnAi = lazy(() => import('./pages/OwnAi.tsx').then((m) => ({ default: m.OwnAi })))

class Guard extends Component<{ children: ReactNode; at: string }, { err: boolean }> {
  override state = { err: false }
  static getDerivedStateFromError() { return { err: true } }
  override componentDidUpdate(p: { at: string }) { if (p.at !== this.props.at && this.state.err) this.setState({ err: false }) }
  override render() {
    return this.state.err
      ? <div className="empty"><h2>Màn hình này gặp lỗi</h2><p className="muted">Tiến độ học của bạn vẫn được giữ trên máy.</p><button className="btn" onClick={() => location.reload()}>Tải lại</button></div>
      : this.props.children
  }
}

const TABS = [
  ['/', 'Hôm nay', HomeIcon], ['/hoc', 'Lộ trình', BookOpen], ['/on-tap', 'Ôn tập', Layers], ['/gia-su', 'Gia sư AI', Bot], ['/toi', 'Tôi', UserRound],
] as const
/** Màn hình tập trung: ẩn thanh điều hướng. */
const BARE = /^\/(bai|goi|kiem-tra|on-tap\/the|gia-su\/.+|phong\/.+|dang-nhap)/

export function App() {
  const { pathname } = useLocation()
  const { onboarded } = useSettings()
  const due = useStore(() => dueCards(cards()).length)
  useEffect(() => { scrollTo(0, 0) }, [pathname])
  const bare = !onboarded || BARE.test(pathname)
  return (
    <div className={`app${bare ? ' bare' : ''}`}>
      <Guard at={pathname}>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/dang-nhap" element={<Login />} />
            {!onboarded ? <Route path="*" element={<Onboarding />} /> : <>
              <Route path="/" element={<Home />} />
              <Route path="/hoc" element={<Path />} />
              <Route path="/hoc/:level" element={<Level />} />
              <Route path="/bai/:id" element={<LessonPage />} />
              <Route path="/goi/:level/:n" element={<PackPage />} />
              <Route path="/kiem-tra/:type/:id" element={<QuizPage />} />
              <Route path="/kiem-tra/:type/:id/:n" element={<QuizPage />} />
              <Route path="/on-tap" element={<Review />} />
              <Route path="/on-tap/the" element={<Cards />} />
              <Route path="/tu-dien" element={<Dictionary />} />
              <Route path="/viet" element={<Write />} />
              <Route path="/viet/:c" element={<WriteChar />} />
              <Route path="/bo-thu" element={<Radicals />} />
              <Route path="/noi" element={<Speak />} />
              <Route path="/gia-su" element={<Tutor />} />
              <Route path="/gia-su/:id" element={<Chat />} />
              <Route path="/phong" element={<Lobby />} />
              <Route path="/phong/:id" element={<Room />} />
              <Route path="/dich" element={<Translate />} />
              <Route path="/tien-do" element={<Progress />} />
              <Route path="/toi" element={<Me />} />
              <Route path="/tai-khoan" element={<Account />} />
              <Route path="/ai" element={<OwnAi />} />
              <Route path="/gioi-thieu" element={<About />} />
              <Route path="*" element={<div className="empty"><h1>Không có trang này</h1><NavLink className="btn" to="/">Về trang chính</NavLink></div>} />
            </>}
          </Routes>
        </Suspense>
      </Guard>
      {!bare && (
        <nav className="tabs" aria-label="Điều hướng chính"><div>
          {TABS.map(([to, label, Icon]) => (
            <NavLink key={to} to={to} end={to === '/'}>
              <Icon size={23} aria-hidden="true" />{label}
              {to === '/on-tap' && due > 0 && <span className="badge" aria-label={`${due} từ đến hạn`}>{due > 99 ? '99+' : due}</span>}
            </NavLink>
          ))}
        </div></nav>
      )}
      <Toaster />
    </div>
  )
}
