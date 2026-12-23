import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { apiFetch, getStoredToken, setStoredToken, buildWsUrl } from '../lib/api';
import {
  auth as firebaseAuth,
  db as firestoreDb,
  handleFirestoreError,
  OperationType,
  signOutFirebase,
  testFirestoreConnection,
} from '../lib/firebase';
import { fetchFirebaseProfileBundle, sweepDueFirestoreFollowUps } from '../lib/firestoreApi';
import { translations, type Lang } from '../i18n/translations';

export type UserRole = 'patient' | 'health_worker' | 'doctor';

export interface AuthState {
  user: any | null;
  patient: any | null;
  healthWorker: any | null;
  doctor: any | null;
  token: string | null;
  provider?: 'firebase' | 'otp' | null;
}

interface ToastMessage {
  id: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  text: string;
}

interface AppContextValue {
  lang: Lang;
  setLang: (l: Lang) => void;
  toggleLang: () => void;
  t: (typeof translations)['en'] | (typeof translations)['te'];
  auth: AuthState;
  authLoading: boolean;
  setAuthSession: (data: {
    token: string;
    user: any;
    patient: any;
    healthWorker: any;
    doctor: any;
    provider?: 'firebase' | 'otp';
  }) => void;
  refreshAuth: () => Promise<void>;
  logout: () => Promise<void>;
  unreadCount: number;
  setUnreadCount: React.Dispatch<React.SetStateAction<number>>;
  lastWsEvent: { event: string; data: any; ts: number } | null;
  sendWsMessage: (msg: Record<string, unknown>) => void;
  notify: (text: string, tone?: ToastMessage['tone']) => void;
  isOffline: boolean;
  lowBandwidth: boolean;
  setLowBandwidth: (val: boolean) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Lang>(() => {
    try {
      const saved = localStorage.getItem('aarogya_lang');
      return saved === 'te' ? 'te' : 'en';
    } catch {
      return 'en';
    }
  });

  const [auth, setAuth] = useState<AuthState>({
    user: null,
    patient: null,
    healthWorker: null,
    doctor: null,
    token: getStoredToken(),
    provider: null,
  });
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [unreadCount, setUnreadCount] = useState(0);
  const [lastWsEvent, setLastWsEvent] = useState<{ event: string; data: any; ts: number } | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [isOffline, setIsOffline] = useState<boolean>(!navigator.onLine);
  const [lowBandwidth, setLowBandwidth] = useState<boolean>(false);
  const wsRef = useRef<WebSocket | null>(null);
  const prevNotifCountRef = useRef<number | null>(null);

  const notify = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    document.documentElement.lang = l;
    try {
      localStorage.setItem('aarogya_lang', l);
    } catch {
      // ignore
    }
  }, []);

  const toggleLang = useCallback(() => {
    setLang(lang === 'en' ? 'te' : 'en');
  }, [lang, setLang]);

  const setAuthSession = useCallback(
    (data: {
      token: string;
      user: any;
      patient: any;
      healthWorker: any;
      doctor: any;
      provider?: 'firebase' | 'otp';
    }) => {
      if (data.provider !== 'firebase') {
        setStoredToken(data.token);
      }
      setAuth({
        token: data.token,
        user: data.user,
        patient: data.patient,
        healthWorker: data.healthWorker,
        doctor: data.doctor,
        provider: data.provider || 'otp',
      });
    },
    []
  );

  const refreshAuth = useCallback(async () => {
    // 1. Prefer active Firebase Auth session (all data calls synced to Cloud Firestore)
    if (firebaseAuth?.currentUser) {
      try {
        const bundle = await fetchFirebaseProfileBundle();
        const idToken = await firebaseAuth.currentUser.getIdToken();
        if (bundle.user) {
          setAuth({
            token: idToken,
            user: bundle.user,
            patient: bundle.patient,
            healthWorker: bundle.healthWorker,
            doctor: bundle.doctor,
            provider: 'firebase',
          });
          setAuthLoading(false);
          return;
        }
      } catch {
        // Fall through cleanly if profile not yet created
      }
      setAuthLoading(false);
      return;
    }

    // 2. Fallback to existing Express OTP session token if present
    const token = getStoredToken();
    if (!token) {
      setAuth({ user: null, patient: null, healthWorker: null, doctor: null, token: null, provider: null });
      setAuthLoading(false);
      return;
    }
    try {
      const res = await apiFetch('/api/auth/me');
      setAuth({
        token: res.token || token,
        user: res.user,
        patient: res.patient,
        healthWorker: res.healthWorker,
        doctor: res.doctor,
        provider: 'otp',
      });
    } catch {
      setStoredToken(null);
      setAuth({ user: null, patient: null, healthWorker: null, doctor: null, token: null, provider: null });
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      if (firebaseAuth?.currentUser) {
        await signOutFirebase();
      }
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network failure on logout
    }
    setStoredToken(null);
    prevNotifCountRef.current = null;
    setAuth({ user: null, patient: null, healthWorker: null, doctor: null, token: null, provider: null });
    setUnreadCount(0);
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
  }, []);

  const sendWsMessage = useCallback((msg: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // Run Firestore connection validation once on boot
  useEffect(() => {
    testFirestoreConnection();
  }, []);

  // Auth Readiness Gate: listen to Firebase onAuthStateChanged first
  useEffect(() => {
    if (!firebaseAuth) {
      refreshAuth();
      return;
    }
    const unsub = onAuthStateChanged(firebaseAuth, async (fbUser) => {
      if (fbUser) {
        try {
          const bundle = await fetchFirebaseProfileBundle();
          const idToken = await fbUser.getIdToken();
          if (bundle.user) {
            setAuth({
              token: idToken,
              user: bundle.user,
              patient: bundle.patient,
              healthWorker: bundle.healthWorker,
              doctor: bundle.doctor,
              provider: 'firebase',
            });
          }
        } catch {
          // User may be mid-registration on AuthPage
        } finally {
          setAuthLoading(false);
        }
      } else {
        await refreshAuth();
      }
    });
    return () => unsub();
  }, [refreshAuth]);

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Real-time Firestore notification listener (bounded with limit(50))
  const firebaseUid = auth.provider === 'firebase' ? auth.user?.id : null;
  useEffect(() => {
    if (!firestoreDb || !firebaseUid) return;
    const path = 'notifications';
    const liveQuery = query(
      collection(firestoreDb, path),
      where('recipientId', '==', firebaseUid),
      limit(50)
    );
    const unsubscribe = onSnapshot(
      liveQuery,
      (snapshot) => {
        const unread = snapshot.docs.filter((d) => !d.data().read).length;
        setUnreadCount(unread);
        if (prevNotifCountRef.current !== null && unread > prevNotifCountRef.current) {
          const sorted = snapshot.docs
            .map((d) => d.data())
            .sort((a: any, b: any) => {
              const aMs = typeof a.createdAt?.toMillis === 'function' ? a.createdAt.toMillis() : Date.parse(a.createdAt || '') || 0;
              const bMs = typeof b.createdAt?.toMillis === 'function' ? b.createdAt.toMillis() : Date.parse(b.createdAt || '') || 0;
              return bMs - aMs;
            });
          const latest = sorted[0];
          notify(latest?.title || 'New notification', 'info');
          setLastWsEvent({ event: 'notification:new', data: latest, ts: Date.now() });
        }
        prevNotifCountRef.current = unread;
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
    return unsubscribe;
  }, [firebaseUid, notify]);

  // Starter Tier in-app follow-up reminder sweep (runs on login & every 5 min while open)
  const firebaseRole = auth.provider === 'firebase' ? (auth.user?.role as UserRole | undefined) : undefined;
  useEffect(() => {
    if (!firebaseUid || !firebaseRole) return;
    sweepDueFirestoreFollowUps(firebaseUid, firebaseRole).catch(() => {});
    const timer = window.setInterval(() => {
      sweepDueFirestoreFollowUps(firebaseUid, firebaseRole).catch(() => {});
    }, 5 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [firebaseUid, firebaseRole]);

  // WebSocket signaling (WebRTC video rooms + OTP live notifications)
  useEffect(() => {
    if (!auth.user || !auth.token) return;
    let closedByCleanup = false;
    let reconnectTimer: number | undefined;

    if (auth.provider !== 'firebase') {
      apiFetch('/api/notifications')
        .then((res) => setUnreadCount(res.unreadCount || 0))
        .catch(() => {});
    }

    const connect = () => {
      if (closedByCleanup) return;
      try {
        const ws = new WebSocket(buildWsUrl());
        wsRef.current = ws;
        ws.onopen = () => {
          ws.send(JSON.stringify({ event: 'auth', token: auth.token }));
        };
        ws.onmessage = (evt) => {
          try {
            const parsed = JSON.parse(evt.data);
            setLastWsEvent({ event: parsed.event, data: parsed.data, ts: Date.now() });
            if (parsed.event === 'notification:new' && auth.provider !== 'firebase') {
              setUnreadCount((c) => c + 1);
              notify(parsed.data?.title || 'New notification', 'info');
            }
          } catch {
            // ignore
          }
        };
        ws.onclose = () => {
          if (!closedByCleanup) {
            reconnectTimer = window.setTimeout(connect, 3500);
          }
        };
      } catch {
        // ignore ws errors
      }
    };

    connect();

    return () => {
      closedByCleanup = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [auth.user?.id, auth.token, auth.provider, notify]);

  return (
    <AppContext.Provider
      value={{
        lang,
        setLang,
        toggleLang,
        t: translations[lang],
        auth,
        authLoading,
        setAuthSession,
        refreshAuth,
        logout,
        unreadCount,
        setUnreadCount,
        lastWsEvent,
        sendWsMessage,
        notify,
        isOffline,
        lowBandwidth,
        setLowBandwidth,
      }}
    >
      {isOffline && (
        <div className="fixed top-0 left-0 right-0 z-50 bg-[#D97706] text-white text-center text-xs font-medium py-1.5 px-4">
          {translations[lang].common.offlineWarning}
        </div>
      )}
      {children}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm pointer-events-none">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto rounded-xl border px-4 py-3 text-sm font-medium shadow-sm transition-all ${
              toast.tone === 'error'
                ? 'bg-red-50 border-red-200 text-red-900'
                : toast.tone === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : toast.tone === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-white border-[#E5E7EB] text-[#101114]'
            }`}
          >
            {toast.text}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
