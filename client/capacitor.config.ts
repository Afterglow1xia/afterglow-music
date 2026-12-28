import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.feimao.music',
  appName: 'Afterglow',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
