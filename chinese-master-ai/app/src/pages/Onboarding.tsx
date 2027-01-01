import type { LevelId } from '@cma/core'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { setSettings } from '../lib/store.ts'
import { Tian } from '../ui/kit.tsx'

const START: Array<[LevelId, string, string]> = [
  ['goc', 'Mới bắt đầu', 'Chưa biết pinyin và thanh điệu'],
  ['hsk1', 'Biết pinyin', 'Muốn học từ và câu cơ bản (HSK 1)'],
  ['hsk2', 'Đã xong HSK 1', 'Nói được vài câu đơn giản'],
  ['hsk3', 'Đã xong HSK 2', 'Giao tiếp được trong sinh hoạt'],
  ['hsk4', 'Đã xong HSK 3', 'Muốn nói và đọc trôi chảy hơn'],
  ['hsk5', 'Đã xong HSK 4', 'Hướng tới dùng trong công việc'],
]
export function Onboarding() {
  const [step, setStep] = useState(0)
  const [level, setLevel] = useState<LevelId>('goc')
  const nav = useNavigate()
  const done = (goal: number) => { setSettings({ level, goal, onboarded: true }); nav('/') }
  if (step === 0) return (
    <main className="page" style={{ minHeight: '88dvh', alignContent: 'center', gap: 22 }}>
      <Tian text="你好" size={112} />
      <div className="stack"><h1 style={{ fontSize: '1.875rem' }}>Chinese Master AI</h1><p style={{ fontSize: '1.0625rem' }}>Học tiếng Trung từ con số 0 đến thành thạo, kể cả tiếng Trung dùng trong nhà xưởng. Giải thích hoàn toàn bằng tiếng Việt.</p></div>
      <div className="stack"><button className="btn full" onClick={() => setStep(1)}>Bắt đầu học</button><button className="btn quiet full" onClick={() => nav('/dang-nhap')}>Tôi đã có tài khoản</button></div>
    </main>
  )
  if (step === 1) return (
    <main className="page" style={{ paddingTop: 24 }}>
      <h1>Bạn đang ở đâu?</h1>
      <div className="options" role="radiogroup">{START.map(([id, t, d]) => <button key={id} role="radio" aria-checked={level === id} className={`opt${level === id ? ' right' : ''}`} onClick={() => setLevel(id)}><b>{t}</b><br /><span className="muted small">{d}</span></button>)}</div>
      <p className="muted small">Bạn có thể đổi bất cứ lúc nào. Phần tiếng Trung công xưởng luôn mở.</p>
      <div className="foot"><button className="btn full" onClick={() => setStep(2)}>Tiếp tục</button></div>
    </main>
  )
  return (
    <main className="page" style={{ paddingTop: 24 }}>
      <h1>Mỗi ngày bạn học bao nhiêu?</h1>
      <p className="muted">Một lượt là một từ được ôn, một câu được nói hoặc một chữ được viết.</p>
      <div className="options">{([[15, 'Nhẹ nhàng', 'khoảng 5 phút'], [30, 'Đều đặn', 'khoảng 10 phút'], [60, 'Nghiêm túc', 'khoảng 20 phút'], [100, 'Tăng tốc', 'khoảng 35 phút']] as const).map(([n, t, d]) => <button key={n} className="opt" onClick={() => done(n)}><b>{t}</b> – {n} lượt<br /><span className="muted small">{d}</span></button>)}</div>
    </main>
  )
}
