import { Capacitor } from '@capacitor/core'

/** Lớp mỏng quanh tính năng của điện thoại; trên web có phương án thay thế. */
export const native = Capacitor.isNativePlatform()
export const platform = Capacitor.getPlatform()

/** Mã đăng nhập: Keychain / Android Keystore trên điện thoại. */
export async function saveSecret(key: string, value: string | null): Promise<void> {
  if (native) {
    const { SecureStorage } = await import('@aparajita/capacitor-secure-storage')
    if (value === null) await SecureStorage.remove(key)
    else await SecureStorage.set(key, value)
  } else if (value === null) localStorage.removeItem(`cma.${key}`)
  else localStorage.setItem(`cma.${key}`, value)
}
export async function loadSecret(key: string): Promise<string | null> {
  if (!native) return localStorage.getItem(`cma.${key}`)
  const { SecureStorage } = await import('@aparajita/capacitor-secure-storage')
  const v = await SecureStorage.get(key)
  return typeof v === 'string' ? v : null
}

export async function buzz(kind: 'ok' | 'bad' | 'tap'): Promise<void> {
  if (!native) return
  const { Haptics, ImpactStyle, NotificationType } = await import('@capacitor/haptics')
  await (kind === 'tap' ? Haptics.impact({ style: ImpactStyle.Light }) : Haptics.notification({ type: kind === 'ok' ? NotificationType.Success : NotificationType.Error })).catch(() => {})
}

/** Đặt thông báo nhắc học hằng ngày. Trả về false nếu người dùng không cấp quyền. */
export async function scheduleReminder(time: string | null, ask = true): Promise<boolean> {
  if (!native) return false
  const { LocalNotifications } = await import('@capacitor/local-notifications')
  await LocalNotifications.cancel({ notifications: [{ id: 1 }] })
  if (!time) return true
  let p = await LocalNotifications.checkPermissions()
  if (p.display !== 'granted' && ask) p = await LocalNotifications.requestPermissions()
  if (p.display !== 'granted') return false
  const [hour, minute] = time.split(':').map(Number) as [number, number]
  await LocalNotifications.schedule({
    notifications: [{ id: 1, title: 'Đến giờ học tiếng Trung', body: 'Ôn vài từ hôm nay để giữ chuỗi ngày học nhé. 加油!', schedule: { on: { hour, minute }, repeats: true, allowWhileIdle: true } }],
  })
  return true
}

export async function setupNative(onBack: () => boolean): Promise<void> {
  if (!native) return
  const { App } = await import('@capacitor/app')
  await App.addListener('backButton', () => { if (!onBack()) void App.exitApp() })
  const { SplashScreen } = await import('@capacitor/splash-screen')
  await SplashScreen.hide()
}
export async function setBars(dark: boolean): Promise<void> {
  if (!native) return
  const { StatusBar, Style } = await import('@capacitor/status-bar')
  await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {})
}
