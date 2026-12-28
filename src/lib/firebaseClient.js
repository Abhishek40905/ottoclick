import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { connectStorageEmulator, getStorage } from 'firebase/storage';

const env = import.meta.env;
const config = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  appId: env.VITE_FIREBASE_APP_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
};

export const firebaseConfigured = Boolean(config.apiKey && config.authDomain && config.projectId && config.appId);
const app = firebaseConfigured && typeof window !== 'undefined' ? initializeApp(config) : null;
const adminApp = app && initializeApp(config, 'ottoclick-admin');

export const customerAuth = app ? getAuth(app) : null;
export const adminAuth = adminApp ? getAuth(adminApp) : null;
export const publicDb = app ? getFirestore(app) : null;
export const adminDb = adminApp ? getFirestore(adminApp) : null;
export const adminStorage = adminApp ? getStorage(adminApp) : null;

if (app && env.DEV && env.VITE_FIREBASE_EMULATORS === 'true') {
  connectAuthEmulator(customerAuth, 'http://127.0.0.1:9099');
  connectAuthEmulator(adminAuth, 'http://127.0.0.1:9099');
  connectFirestoreEmulator(publicDb, '127.0.0.1', 8080);
  connectFirestoreEmulator(adminDb, '127.0.0.1', 8080);
  connectStorageEmulator(adminStorage, '127.0.0.1', 9199);
}
