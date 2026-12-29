import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';

const env = import.meta.env;
const config = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};
export const firebaseConfigured = Boolean(config.apiKey && config.authDomain && config.projectId && config.appId);
const enabled = firebaseConfigured && typeof window !== 'undefined';
export const customerAuth = enabled ? getAuth(initializeApp(config)) : null;
export const adminAuth = enabled ? getAuth(initializeApp(config, 'ottoclick-admin')) : null;

if (enabled && env.DEV && env.VITE_FIREBASE_EMULATORS === 'true') {
  connectAuthEmulator(customerAuth, 'http://127.0.0.1:9099');
  connectAuthEmulator(adminAuth, 'http://127.0.0.1:9099');
}
