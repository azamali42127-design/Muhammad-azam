import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';
import { apiFetch } from './api';

export const GOOGLE_WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/calendar.events',
];

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of GOOGLE_WORKSPACE_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({ prompt: 'consent' });

// Keep Google OAuth access token strictly in JavaScript memory (never localStorage/sessionStorage).
let cachedAccessToken: string | null = null;
let cachedUserEmail: string | null = null;
let isSigningIn = false;

onAuthStateChanged(auth, (user: User | null) => {
  if (!user && !isSigningIn) {
    cachedAccessToken = null;
    cachedUserEmail = null;
  } else if (user) {
    cachedUserEmail = user.email ?? null;
  }
});

export interface PublicAppConfig {
  googleOAuthClientId: string;
  picovoiceConfigured: boolean;
  appVersion: string;
}

export async function fetchPublicConfig(): Promise<PublicAppConfig> {
  try {
    return await apiFetch<PublicAppConfig>('/api/config/public', { skipQuotaRetry: true });
  } catch {
    return {
      googleOAuthClientId: (firebaseConfig as { oAuthClientId?: string }).oAuthClientId || '',
      picovoiceConfigured: false,
      appVersion: '2.0.8',
    };
  }
}

export function getGoogleAccessToken(): string | null {
  return cachedAccessToken;
}

export function getGoogleUserEmail(): string | null {
  return cachedUserEmail || auth.currentUser?.email || null;
}

export function clearGoogleAccessToken(): void {
  cachedAccessToken = null;
  cachedUserEmail = null;
  void signOut(auth).catch(() => {});
}

export async function signInWithGoogleWorkspace(): Promise<string> {
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Google access token. Please allow pop-ups and try again.');
    }
    cachedAccessToken = credential.accessToken;
    cachedUserEmail = result.user.email ?? null;
    return cachedAccessToken;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Google sign-in was cancelled or blocked.';
    throw new Error(msg);
  } finally {
    isSigningIn = false;
  }
}

export function getGoogleAuthHeaders(): Record<string, string> {
  const token = getGoogleAccessToken();
  return token ? { 'X-Google-Access-Token': token } : {};
}
