import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.aetherarcade.platform',
  appName: 'Aether Arcade',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#080a14',
    allowMixedContent: false,
  },
};

export default config;
