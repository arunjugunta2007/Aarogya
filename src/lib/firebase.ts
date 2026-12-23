import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  linkWithPopup,
  signInAnonymously,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

let appInitialized = false;
let initError: string | null = null;
let firebaseApp = getApps()[0] ?? null;

try {
  if (!firebaseApp) {
    firebaseApp = initializeApp(firebaseConfig);
  }
  appInitialized = true;
} catch (err) {
  initError = err instanceof Error ? err.message : 'Firebase initialization failed';
}

export const db = firebaseApp
  ? getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId)
  : null;
export const auth = firebaseApp ? getAuth(firebaseApp) : null;
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;
export const FIRESTORE_CONSOLE_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data`;

export const isFirebaseReady = () => appInitialized && !!db;
export const getFirebaseInitError = () => initError;
export const isAnonymousFirebaseUser = () => Boolean(auth?.currentUser?.isAnonymous);

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const user = auth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: user?.uid ?? null,
      email: user?.email ?? null,
      emailVerified: user?.emailVerified ?? null,
      isAnonymous: user?.isAnonymous ?? null,
      tenantId: user?.tenantId ?? null,
      providerInfo:
        user?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<{ ok: boolean; message: string }> {
  if (!db) {
    return { ok: false, message: initError || 'Firestore not initialized' };
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true, message: 'Connected to Firestore' };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('client is offline')) {
      console.error('Please check your Firebase configuration.');
      return { ok: false, message: 'Firestore client appears offline. Check network or Firebase configuration.' };
    }
    return { ok: true, message: 'Firestore reachable' };
  }
}

export async function signInWithGoogle(): Promise<FirebaseUser> {
  if (!auth) throw new Error('Firebase Auth is not initialized.');
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

/**
 * Starts an isolated Firebase Anonymous Auth session for hackathon Demo OTP testing.
 * Returns null if Anonymous Authentication is not yet enabled in Firebase Console.
 */
export async function signInAnonymouslyDemo(): Promise<{
  user: FirebaseUser | null;
  enabled: boolean;
  reason?: string;
}> {
  if (!auth) return { user: null, enabled: false, reason: 'Firebase Auth is not initialized.' };
  try {
    const result = await signInAnonymously(auth);
    return { user: result.user, enabled: true };
  } catch (err: any) {
    const code = String(err?.code || '');
    if (
      code.includes('admin-restricted-operation') ||
      code.includes('operation-not-allowed')
    ) {
      return {
        user: null,
        enabled: false,
        reason:
          'Anonymous sign-in is disabled in Firebase Console. Enable Authentication → Sign-in method → Anonymous for Demo OTP Firestore sync, or use Continue with Google.',
      };
    }
    return { user: null, enabled: false, reason: err?.message || 'Anonymous sign-in failed.' };
  }
}

/**
 * Upgrades an active anonymous demo session into a persistent Google-linked account
 * while keeping the exact same Firebase UID and all associated Firestore records.
 */
export async function linkAnonymousWithGoogle(): Promise<FirebaseUser> {
  if (!auth?.currentUser) throw new Error('No active session to link.');
  if (!auth.currentUser.isAnonymous) return auth.currentUser;
  const result = await linkWithPopup(auth.currentUser, googleProvider);
  // Refresh token so updated email_verified & provider claims take effect immediately
  await result.user.getIdToken(true);
  return result.user;
}

export async function signOutFirebase(): Promise<void> {
  if (!auth) return;
  await signOut(auth);
}

export async function getFirebaseIdToken(): Promise<string | null> {
  if (!auth?.currentUser) return null;
  try {
    return await auth.currentUser.getIdToken();
  } catch {
    return null;
  }
}
