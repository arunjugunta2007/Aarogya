import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { apiFetch } from '../lib/api';
import { useApp } from '../context/AppContext';
import { db as firestoreDb } from '../lib/firebase';

export const NotificationsView: React.FC = () => {
  const { auth, setUnreadCount, lastWsEvent, notify } = useApp();
  const navigate = useNavigate();
  const [items, setItems] = useState<any[]>([]);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      const res = await apiFetch('/api/notifications');
      setItems(res.notifications || []);
      setUnreadCount(res.unreadCount || 0);
    } catch (err: any) {
      notify(err?.message || 'Failed to load notifications.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (auth.provider === 'firebase' && firestoreDb && auth.user?.id) {
      const q = query(
        collection(firestoreDb, 'notifications'),
        where('recipientId', '==', auth.user.id),
        limit(50)
      );
      const unsub = onSnapshot(
        q,
        (snap) => {
          const toIso = (v: any) => (v && typeof v.toDate === 'function' ? v.toDate().toISOString() : v);
          const list = snap.docs
            .map((d) => {
              const raw = d.data();
              return { id: d.id, ...raw, createdAt: toIso(raw.createdAt) };
            })
            .sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
          setItems(list);
          setUnreadCount(list.filter((n: any) => !n.read).length);
          setLoading(false);
        },
        () => setLoading(false)
      );
      return () => unsub();
    }
    load();
  }, [auth.provider, auth.user?.id, lastWsEvent?.ts]);

  const markRead = async (id: string, link?: string) => {
    try {
      await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
      setItems((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
      setUnreadCount((c) => Math.max(0, c - 1));
      if (link) navigate(link);
    } catch {
      // ignore
    }
  };

  const markAllRead = async () => {
    await apiFetch('/api/notifications/read-all', { method: 'POST' });
    setItems((prev) => prev.map((n) => ({ ...n, read: true })));
    setUnreadCount(0);
  };

  const filtered = filter === 'all' ? items : items.filter((n) => n.type === filter);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold tracking-[-0.025em] text-[#101114]">Notifications</h1>
          <p className="text-[14px] text-[#727780]">Real-time updates on requests, approvals, prescriptions, and follow-ups.</p>
        </div>
        {items.some((n) => !n.read) && (
          <button
            onClick={markAllRead}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-white px-4 py-2 text-[13px] font-medium hover:bg-[#F6F7F9] cursor-pointer"
          >
            <CheckCheck className="w-4 h-4 text-[#2457D6]" />
            Mark all read
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {['all', 'consultation_request', 'emergency_flag', 'accepted', 'rejected', 'patient_joined', 'summary_ready', 'prescription', 'follow_up'].map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-full text-[12px] font-medium capitalize transition-colors cursor-pointer ${
              filter === f ? 'bg-[#101114] text-white' : 'bg-white border border-[#E5E7EB] text-[#727780] hover:text-[#101114]'
            }`}
          >
            {f.replace('_', ' ')}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="bg-white border border-[#E5E7EB] rounded-xl p-8 text-center text-[14px] text-[#727780]">Loading notifications...</div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-[#E5E7EB] rounded-xl p-12 text-center space-y-2">
          <Bell className="w-6 h-6 text-[#9AA0A6] mx-auto" />
          <p className="text-[15px] font-semibold text-[#101114]">No notifications yet</p>
          <p className="text-[13px] text-[#727780]">Updates appear here automatically as consultations progress.</p>
        </div>
      ) : (
        <div className="bg-white border border-[#E5E7EB] rounded-xl divide-y divide-[#E5E7EB]">
          {filtered.map((n) => (
            <button
              key={n.id}
              onClick={() => markRead(n.id, n.link)}
              className={`w-full text-left p-5 hover:bg-[#FAFAFB] transition-colors flex items-start justify-between gap-4 cursor-pointer ${
                !n.read ? 'bg-[#EAF1FF]/35' : ''
              }`}
            >
              <div className="space-y-1 min-w-0">
                <p className="text-[14px] font-semibold text-[#101114]">{n.title}</p>
                <p className="text-[13px] text-[#4B5563] leading-[1.55]">{n.body}</p>
                <p className="text-[12px] text-[#727780] tabular-nums">
                  {new Date(n.createdAt).toLocaleString('en-IN')}
                </p>
              </div>
              {!n.read && (
                <span className="text-[11px] font-semibold text-[#2457D6] shrink-0">Unread</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
