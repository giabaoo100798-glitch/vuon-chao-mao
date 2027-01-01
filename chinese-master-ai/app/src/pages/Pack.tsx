import type { LevelId } from '@cma/core'
import { Link, useParams } from 'react-router'
import { getIndex, getPack } from '../lib/content.ts'
import { touchLesson } from '../lib/store.ts'
import { Loading, Page, useLoad } from '../ui/kit.tsx'
import { Words } from './Lesson.tsx'

export function PackPage() {
  const { level = '', n = '1' } = useParams()
  const { data, error, retry } = useLoad(async () => {
    const info = (await getIndex()).levels.find((l) => l.id === level)
    const words = info ? await getPack(level as LevelId, Number(n)) : []
    if (!words.length) throw new Error('Không có gói từ này.')
    return { info: info!, words }
  }, [level, n])
  if (!data) return <Page title="Gói từ vựng" back={`/hoc/${level}`}><Loading error={error} retry={retry} /></Page>
  return (
    <Page title={`${data.info.name} · Gói ${n}`} back={`/hoc/${level}`}>
      <Words words={data.words} onEnd={() => touchLesson(`goi:${level}:${n}`, 'tu')} />
      <div className="foot"><Link className="btn full" to={`/kiem-tra/goi/${level}/${n}`}>Kiểm tra gói này</Link></div>
    </Page>
  )
}
