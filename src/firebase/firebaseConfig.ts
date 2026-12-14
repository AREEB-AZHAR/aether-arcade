/**
 * Firebase Web SDK configuration for Aether Arcade (Cloud Firestore Leaderboards + Anonymous Auth).
 * Supports build-time VITE_FIREBASE_* environment overrides or direct values below.
 * When placeholder values remain, isFirebaseConfigured() returns false so local/offline builds
 * run cleanly with zero console errors or unhandled rejections.
 */

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId?: string;
}

const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env ?? {};

export const firebaseConfig: FirebaseWebConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY ?? '',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || 'gravipop-mobile.firebaseapp.com',
  projectId: env.VITE_FIREBASE_PROJECT_ID || 'gravipop-mobile',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || 'gravipop-mobile.firebasestorage.app',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '763464770635',
  appId: env.VITE_FIREBASE_APP_ID || '1:763464770635:web:47459956d2e62cbdc559ce',
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID || 'G-E4HXD17PTY',
};

function isValidField(val: string | undefined): boolean {
  if (!val) return false;
  const trimmed = val.trim();
  return (
    trimmed.length > 0 &&
    !trimmed.startsWith('REPLACE_') &&
    !trimmed.startsWith('YOUR_')
  );
}

export function isFirebaseConfigured(): boolean {
  return (
    isValidField(firebaseConfig.apiKey) &&
    isValidField(firebaseConfig.authDomain) &&
    isValidField(firebaseConfig.projectId) &&
    isValidField(firebaseConfig.appId)
  );
}
