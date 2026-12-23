import { getApp, getApps, initializeApp } from 'firebase/app';
import type { FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signOut, updateProfile } from 'firebase/auth';
import type { Auth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';
import type { Functions } from 'firebase/functions';

export const IS_MOCK_DATA_MODE =
  (import.meta.env.VITE_USE_MOCK_DATA ?? import.meta.env.VITE_USE_MOCK ?? 'true') !== 'false';

export const USE_FIREBASE_EMULATORS =
  import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true';

/**
 * Set VITE_USE_CLOUD_FUNCTIONS=true only when Blaze Cloud Functions are deployed
 * (or running in local Functions Emulator). When false (free Spark plan), account
 * provisioning, approvals, notifications, and audit logs use Spark-compatible
 * Firebase Auth + atomic Firestore transactions validated by firestore.rules.
 */
export const USE_CLOUD_FUNCTIONS =
  import.meta.env.VITE_USE_CLOUD_FUNCTIONS === 'true';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};

const FUNCTIONS_REGION =
  (import.meta.env.VITE_FIREBASE_FUNCTIONS_REGION as string | undefined) || 'us-central1';

function isPlaceholder(value: string | undefined): boolean {
  if (!value) return true;
  return (
    value.startsWith('your-') ||
    value.includes('your-project-id') ||
    value.trim().length === 0
  );
}

export function isFirebaseConfigured(): boolean {
  if (USE_FIREBASE_EMULATORS && !isPlaceholder(firebaseConfig.projectId)) {
    return true;
  }
  return (
    !isPlaceholder(firebaseConfig.apiKey) &&
    !isPlaceholder(firebaseConfig.authDomain) &&
    !isPlaceholder(firebaseConfig.projectId) &&
    !isPlaceholder(firebaseConfig.appId)
  );
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;
let cachedFunctions: Functions | null = null;
let emulatorsConnected = false;
let secondaryAuthEmulatorConnected = false;

export function getFirebaseApp(): FirebaseApp {
  if (!isFirebaseConfigured()) {
    throw new Error(
      'Firebase configuration is missing or still uses placeholder values. Set VITE_FIREBASE_* values in frontend/.env or set VITE_USE_MOCK_DATA=true for local mock mode.'
    );
  }
  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  }
  return cachedApp;
}

export function getFirebaseAuth(): Auth {
  if (!cachedAuth) {
    cachedAuth = getAuth(getFirebaseApp());
    if (USE_FIREBASE_EMULATORS && !emulatorsConnected) {
      connectAuthEmulator(cachedAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
    }
  }
  return cachedAuth;
}

export function getFirebaseDb(): Firestore {
  if (!cachedDb) {
    cachedDb = getFirestore(getFirebaseApp());
    if (USE_FIREBASE_EMULATORS && !emulatorsConnected) {
      connectFirestoreEmulator(cachedDb, '127.0.0.1', 8080);
    }
  }
  return cachedDb;
}

export function getFirebaseFunctions(): Functions {
  if (!cachedFunctions) {
    cachedFunctions = getFunctions(getFirebaseApp(), FUNCTIONS_REGION);
    if (USE_FIREBASE_EMULATORS && !emulatorsConnected) {
      connectFunctionsEmulator(cachedFunctions, '127.0.0.1', 5001);
      emulatorsConnected = true;
    }
  }
  return cachedFunctions;
}

export function ensureEmulatorsInitialized(): void {
  if (!USE_FIREBASE_EMULATORS || emulatorsConnected) return;
  getFirebaseAuth();
  getFirebaseDb();
  getFirebaseFunctions();
  emulatorsConnected = true;
}

/**
 * Provisions a new Email/Password Firebase Auth user via a secondary named Firebase App
 * so the currently signed-in administrator session is never replaced.
 */
export async function provisionFirebaseAuthAccount(
  email: string,
  password: string,
  displayName: string
): Promise<string> {
  if (!isFirebaseConfigured()) {
    throw new Error('Firebase configuration is missing.');
  }
  const secondaryApp =
    getApps().find((app) => app.name === 'pulsetrack-provisioning') ??
    initializeApp(firebaseConfig, 'pulsetrack-provisioning');
  const secondaryAuth = getAuth(secondaryApp);
  if (USE_FIREBASE_EMULATORS && !secondaryAuthEmulatorConnected) {
    connectAuthEmulator(secondaryAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
    secondaryAuthEmulatorConnected = true;
  }

  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email.trim(), password);
    if (displayName.trim()) {
      await updateProfile(cred.user, { displayName: displayName.trim() });
    }
    return cred.user.uid;
  } finally {
    await signOut(secondaryAuth).catch(() => {});
  }
}
