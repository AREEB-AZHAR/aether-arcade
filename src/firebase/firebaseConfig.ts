/**
 * Firebase Web SDK configuration for Aether Arcade (Cloud Firestore Leaderboards + Anonymous Auth).
 * Loaded strictly from build-time VITE_FIREBASE_* environment variables (see .env.example).
 * Never hardcode API keys or project credentials in source control.
 * When unset or left as placeholders, isFirebaseConfigured() returns false so local/offline
 * builds run cleanly with zero console errors or unhandled rejections.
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
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: env.VITE_FIREBASE_PROJECT_ID ?? '',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET ?? '',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? '',
  appId: env.VITE_FIREBASE_APP_ID ?? '',
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID || undefined,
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
