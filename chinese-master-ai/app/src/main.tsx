import '@fontsource/be-vietnam-pro/vietnamese-400.css'
import '@fontsource/be-vietnam-pro/vietnamese-500.css'
import '@fontsource/be-vietnam-pro/vietnamese-600.css'
import '@fontsource/be-vietnam-pro/vietnamese-700.css'
import '@fontsource/be-vietnam-pro/latin-400.css'
import '@fontsource/be-vietnam-pro/latin-500.css'
import '@fontsource/be-vietnam-pro/latin-600.css'
import '@fontsource/be-vietnam-pro/latin-700.css'
import '@fontsource/be-vietnam-pro/latin-ext-400.css'
import '@fontsource/be-vietnam-pro/latin-ext-500.css'
import '@fontsource/be-vietnam-pro/latin-ext-600.css'
import '@fontsource/be-vietnam-pro/latin-ext-700.css'
import './styles.css'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from './App.tsx'
import { initSession } from './lib/api.ts'
import { native, scheduleReminder, setBars, setupNative } from './lib/native.ts'
import { hooks, openStore, settings, type Settings } from './lib/store.ts'
import { initSync } from './lib/sync.ts'
import { initVoice } from './lib/voice/index.ts'

const media = matchMedia('(prefers-color-scheme: dark)')
function applyTheme(s: Settings) {
  const dark = s.theme === 'dark' || (s.theme === 'auto' && media.matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  void setBars(dark)
}

async function start() {
  const root = document.getElementById('root')!
  try {
    await openStore()
  } catch {
    root.innerHTML = '<div class="empty"><h1>Không mở được bộ nhớ của máy</h1><p>Ứng dụng cần lưu tiến độ học trên máy. Hãy tắt chế độ duyệt ẩn danh hoặc giải phóng dung lượng rồi mở lại.</p></div>'
    return
  }
  // Trong ứng dụng, chạm đúp hay chụm tay làm cả trang phóng to và lệch khỏi màn hình.
  if (native) document.querySelector('meta[name=viewport]')!.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover')
  applyTheme(settings())
  hooks.settings = applyTheme
  media.addEventListener('change', () => applyTheme(settings()))
  await Promise.all([initSession(), initVoice()])
  await initSync()
  createRoot(root).render(<BrowserRouter><App /></BrowserRouter>)
  void setupNative(() => { if (location.pathname === '/') return false; history.back(); return true })
  void scheduleReminder(settings().reminder, false)
  if (!native && import.meta.env.PROD) {
    const { registerSW } = await import('virtual:pwa-register')
    registerSW({ immediate: true })
  }
}
void start()
