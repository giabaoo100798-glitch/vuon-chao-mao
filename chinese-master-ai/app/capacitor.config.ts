import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'vn.chinesemaster.ai',
  appName: 'Chinese Master AI',
  webDir: 'dist',
  server: { androidScheme: 'https' },
  android: { backgroundColor: '#f2f5f3' },
  ios: { backgroundColor: '#f2f5f3', contentInset: 'never' },
  plugins: {
    SplashScreen: { launchAutoHide: false, backgroundColor: '#0b6a57' },
    LocalNotifications: { smallIcon: 'ic_stat_notify', iconColor: '#0b6a57' },
  },
}
export default config
