import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, inMemoryPersistence, setPersistence } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';

// This config is public by design. The security rules in firestore.rules,
// not this key, are what protect student data.
const live = {
  apiKey: 'AIzaSyAPu4HVPJrFYtom7_ezCBTF4-bjKUHYfzw',
  authDomain: 'microville-5f51d.firebaseapp.com',
  projectId: 'microville-5f51d',
  storageBucket: 'microville-5f51d.firebasestorage.app',
  messagingSenderId: '147011287845',
  appId: '1:147011287845:web:3d42069abad5ac9804b8cc',
};
// Tests run against a local copy of Firebase, never the real one.
const emulated = import.meta.env?.MODE === 'emulator' || Boolean(globalThis.process?.env?.FIRESTORE_EMULATOR_HOST);
export const config = emulated ? { apiKey: 'demo', projectId: 'demo-microville' } : live;

export function connectAuth(app) {
  const auth = getAuth(app);
  if (emulated) connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  return auth;
}

const app = initializeApp(config);
export const auth = connectAuth(app);
export const db = getFirestore(app);
if (emulated) connectFirestoreEmulator(db, '127.0.0.1', 8080);

// A second, throwaway sign-in, so the instructor can create a student's new
// password without being signed out.
export async function withSecondAuth(work) {
  const second = initializeApp(config, 'second-' + Date.now());
  try {
    const a = connectAuth(second);
    await setPersistence(a, inMemoryPersistence);
    return await work(a);
  } finally {
    await deleteApp(second);
  }
}
