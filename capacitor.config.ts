import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'io.voxarc.vaak',
  appName: 'Vaak',
  webDir: 'dist',
  ios: {
    contentInset: 'automatic',
    backgroundColor: '#14110e',
    scheme: 'App',
  },
}

export default config
