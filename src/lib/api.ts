import { auth, getFirebaseIdToken } from './firebase';
import { dispatchFirestoreApi, uploadReportToFirestore } from './firestoreApi';

const TOKEN_KEY = 'aarogya_auth_token';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export async function getActiveAuthToken(): Promise<string | null> {
  if (auth?.currentUser) {
    const idToken = await getFirebaseIdToken();
    if (idToken) return idToken;
  }
  return getStoredToken();
}

export async function apiFetch<T = any>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  // Route all data API calls directly to Cloud Firestore when signed in via Firebase Auth
  if (auth?.currentUser) {
    // Handle medical report uploads directly in Firestore chunks protected by Firestore rules
    if (url.startsWith('/api/reports/upload') && (options.method || 'GET').toUpperCase() === 'POST') {
      const payload = typeof options.body === 'string' ? JSON.parse(options.body) : {};
      const report = await uploadReportToFirestore(payload);
      return { ok: true, report } as T;
    }

    const handled = await dispatchFirestoreApi<T>(url, options);
    if (handled !== null) {
      return handled;
    }
  }

  // Server-side endpoints (Gemini AI, OTP binary storage fallback, and OTP auth)
  const token = await getActiveAuthToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text || 'Unexpected server response.' };
  }

  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`) as Error & {
      status?: number;
      data?: any;
    };
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data as T;
}

export function buildWsUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}
