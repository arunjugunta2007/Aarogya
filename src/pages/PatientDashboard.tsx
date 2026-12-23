import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Home,
  History,
  FileText,
  Pill,
  Bell,
  User,
  ArrowRight,
  CalendarClock,
  Video,
  Search,
  RefreshCw,
  CreditCard,
  Lock,
} from 'lucide-react';
import { DashboardShell, type NavItem } from '../components/DashboardShell';
import { ConsultWizard } from '../components/ConsultWizard';
import { MedicalReportsView } from '../components/MedicalReportsView';
import { PrescriptionsView } from '../components/PrescriptionsView';
import { NotificationsView } from '../components/NotificationsView';
import { SimulatedPaymentModal } from '../components/SimulatedPaymentModal';
import { StatusText, PriorityText, PaymentStatusText } from '../components/StatusText';
import { useApp } from '../context/AppContext';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { apiFetch } from '../lib/api';
import { db as firestoreDb } from '../lib/firebase';
import { getGreetingForHour, formatSlotTime12h } from '../utils/triage';
import {
  formatInrFee,
  needsConsultationPayment,
  normalizeConsultationFee,
} from '../utils/op';

export const PatientDashboard: React.FC<{ initialTab?: string }> = ({ initialTab = 'home' }) => {
  const { auth, lang, unreadCount, lastWsEvent, notify, refreshAuth, t } = useApp();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [activeKey, setActiveKey] = useState(initialTab);
  const [consultations, setConsultations] = useState<any[]>([]);
  const [followUps, setFollowUps] = useState<any[]>([]);
  const [prescriptions, setPrescriptions] = useState<any[]>([]);
  const [reports, setReports] = useState<any[]>([]);
  const [rebookTarget, setRebookTarget] = useState<any | null>(null);
  const [payTarget, setPayTarget] = useState<any | null>(null);
  const [historyFilter, setHistoryFilter] = useState('all');
  const [historyQuery, setHistoryQuery] = useState('');
  const [profileForm, setProfileForm] = useState({
    fullName: auth.patient?.fullName || auth.user?.fullName || '',
    age: auth.patient?.age || '',
    gender: auth.patient?.gender || '',
    address: auth.patient?.address || '',
    email: auth.patient?.email || '',
    emergencyContact: auth.patient?.emergencyContact || '',
  });

  const patient = auth.patient;

  const loadData = async () => {
    try {
      const [cRes, fRes, rxRes, rRes] = await Promise.all([
        apiFetch('/api/consultations'),
        apiFetch('/api/follow-ups'),
        apiFetch('/api/prescriptions'),
        apiFetch('/api/reports'),
      ]);
      setConsultations(cRes.consultations || []);
      setFollowUps(fRes.followUps || []);
      setPrescriptions(rxRes.prescriptions || []);
      setReports(rRes.reports || []);
    } catch {
      // handled cleanly by empty states
    }
  };

  useEffect(() => {
    setActiveKey(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!auth.patient && !auth.user) return;
    setProfileForm({
      fullName: auth.patient?.fullName || auth.user?.fullName || '',
      age: auth.patient?.age ?? '',
      gender: auth.patient?.gender || '',
      address: auth.patient?.address || '',
      email: auth.patient?.email || '',
      emergencyContact: auth.patient?.emergencyContact || '',
    });
  }, [auth.patient, auth.user]);

  useEffect(() => {
    if (auth.user?.role !== 'patient') return;
    if (auth.provider === 'firebase' && firestoreDb && auth.user?.id) {
      const uid = auth.user.id;
      const toIso = (v: any) => (v && typeof v.toDate === 'function' ? v.toDate().toISOString() : v);
      const mapDocs = (docs: any[]) =>
        docs
          .map((d) => {
            const raw = d.data();
            return {
              id: d.id,
              ...raw,
              createdAt: toIso(raw.createdAt),
              updatedAt: toIso(raw.updatedAt),
              issuedAt: toIso(raw.issuedAt),
            };
          })
          .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

      const unsubs = [
        onSnapshot(query(collection(firestoreDb, 'consultations'), where('ownerUid', '==', uid), limit(50)), (s) => setConsultations(mapDocs(s.docs)), () => {}),
        onSnapshot(query(collection(firestoreDb, 'followUpReminders'), where('ownerUid', '==', uid), limit(50)), (s) => setFollowUps(mapDocs(s.docs)), () => {}),
        onSnapshot(query(collection(firestoreDb, 'prescriptions'), where('ownerUid', '==', uid), limit(50)), (s) => setPrescriptions(mapDocs(s.docs)), () => {}),
        onSnapshot(query(collection(firestoreDb, 'medicalReports'), where('ownerUid', '==', uid), limit(50)), (s) => setReports(mapDocs(s.docs)), () => {}),
      ];
      return () => unsubs.forEach((fn) => fn());
    }
    loadData();
  }, [auth.user?.id, auth.provider, lastWsEvent?.ts]);

  useEffect(() => {
    const rebookId = searchParams.get('rebook');
    if (rebookId && consultations.length > 0) {
      const found = consultations.find((c) => c.id === rebookId);
      if (found) {
        setRebookTarget(found);
        setActiveKey('consult');
      }
    }
  }, [searchParams, consultations]);

  const navItems: NavItem[] = [
    { key: 'home', label: lang === 'en' ? 'Home' : 'హోమ్', icon: Home },
    { key: 'consult', label: lang === 'en' ? 'Consult a Doctor' : 'వైద్యుడిని సంప్రదించండి', icon: Video },
    { key: 'history', label: lang === 'en' ? 'Consultation History' : 'సంప్రదింపు చరిత్ర', icon: History },
    { key: 'reports', label: lang === 'en' ? 'Medical Reports' : 'వైద్య రిపోర్టులు', icon: FileText },
    { key: 'prescriptions', label: lang === 'en' ? 'Doctor Prescriptions' : 'ప్రిస్క్రిప్షన్లు', icon: Pill },
    { key: 'notifications', label: lang === 'en' ? 'Notifications' : 'నోటిఫికేషన్లు', icon: Bell, badge: unreadCount },
    { key: 'profile', label: lang === 'en' ? 'Profile' : 'ప్రొఫైల్', icon: User },
  ];

  const greeting = getGreetingForHour(new Date().getHours(), lang);
  const firstName = (auth.user?.fullName || 'Patient').split(' ')[0];
  const upcoming = consultations.filter((c) => c.status === 'accepted');
  const pending = consultations.filter((c) => c.status === 'pending');

  const filteredHistory = consultations.filter((c) => {
    const matchesStatus = historyFilter === 'all' || c.status === historyFilter;
    const matchesQ =
      !historyQuery ||
      String(c.doctorName || '').toLowerCase().includes(historyQuery.toLowerCase()) ||
      String(c.consultationCode || '').toLowerCase().includes(historyQuery.toLowerCase()) ||
      String(c.hospitalName || '').toLowerCase().includes(historyQuery.toLowerCase()) ||
      String(c.symptoms || '').toLowerCase().includes(historyQuery.toLowerCase());
    return matchesStatus && matchesQ;
  });

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          ...profileForm,
          age: profileForm.age ? Number(profileForm.age) : undefined,
        }),
      });
      await refreshAuth();
      notify('Profile updated.', 'success');
    } catch (err: any) {
      notify(err?.message || 'Failed to update profile.', 'error');
    }
  };

  return (
    <DashboardShell
      roleLabel={lang === 'en' ? 'Patient Portal' : 'రోగి పోర్టల్'}
      userIdCode={patient?.patientCode}
      navItems={navItems}
      activeKey={activeKey}
      onSelectKey={(k) => {
        setRebookTarget(null);
        setActiveKey(k);
      }}
    >
      {activeKey === 'home' && (
        <div className="space-y-8">
          <div className="bg-white border border-[#E5E7EB] rounded-2xl p-6 md:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-1.5">
              <h1 className="text-[clamp(1.6rem,2.6vw,2.2rem)] font-bold tracking-[-0.03em] text-[#101114]">
                {greeting}, {firstName}!
              </h1>
              <p className="text-[14px] text-[#727780]">
                {lang === 'en'
                  ? 'Describe symptoms in Telugu or English to connect with a licensed doctor over online video consultation.'
                  : 'లైసెన్స్ పొందిన వైద్యుడితో ఆన్‌లైన్ వీడియో సంప్రదింపు కోసం తెలుగు లేదా ఇంగ్లీష్‌లో మీ లక్షణాలను తెలియజేయండి.'}
              </p>
            </div>
            <button
              onClick={() => {
                setRebookTarget(null);
                setActiveKey('consult');
              }}
              className="inline-flex items-center justify-center gap-2 rounded-full bg-[#2457D6] text-white px-6 py-3.5 text-[14px] font-medium hover:bg-[#1E47B0] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t.hero.primaryCta} <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {/* Dynamic KPI Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Upcoming', value: upcoming.length },
              { label: 'Pending Requests', value: pending.length },
              { label: 'Prescriptions', value: prescriptions.length },
              { label: 'Follow-up Reminders', value: followUps.filter((f) => !f.completed).length },
            ].map((stat) => (
              <div key={stat.label} className="bg-white border border-[#E5E7EB] rounded-xl p-5">
                <p className="text-[12px] text-[#727780] font-medium">{stat.label}</p>
                <p className="text-[28px] font-bold text-[#101114] font-mono tabular-nums mt-1">{stat.value}</p>
              </div>
            ))}
          </div>

          {/* Follow-up Reminders */}
          {followUps.length > 0 && (
            <div className="bg-[#F1EBFF] border border-[#DDD6FE] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#5B21B6]">
                  <CalendarClock className="w-4 h-4" /> Follow-up Reminder
                </p>
                <p className="text-[14px] font-semibold text-[#101114]">
                  {followUps[0].patientName} · {followUps[0].patientCode} — Due {followUps[0].dueDate}
                </p>
                <p className="text-[13px] text-[#4B5563]">
                  Dr. {followUps[0].doctorName} recommended a follow-up consultation.
                </p>
              </div>
              <button
                onClick={() => setActiveKey('consult')}
                className="rounded-full bg-[#101114] text-white px-5 py-2.5 text-[13px] font-medium hover:bg-[#4338CA] cursor-pointer"
              >
                Consult Again
              </button>
            </div>
          )}

          {/* Upcoming & Pending */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white border border-[#E5E7EB] rounded-xl p-6 space-y-4">
              <h2 className="text-[16px] font-bold text-[#101114]">Upcoming Consultations</h2>
              {upcoming.length === 0 ? (
                <p className="text-[14px] text-[#727780] py-6">
                  No confirmed consultations yet. Click <strong>Consult a Doctor</strong> to submit a request.
                </p>
              ) : (
                <div className="divide-y divide-[#E5E7EB]">
                  {upcoming.map((c) => {
                    const fee = normalizeConsultationFee(c.consultationFee ?? 0);
                    const locked = needsConsultationPayment(c);
                    return (
                      <div key={c.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-[14px] font-semibold text-[#101114] truncate">{c.doctorName}</p>
                          <p className="text-[12px] text-[#727780] font-mono tabular-nums">
                            {c.slotDate} · {formatSlotTime12h(c.slotTime)}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 text-[12px]">
                            <span className="font-semibold text-[#101114]">Fee: {formatInrFee(fee)}</span>
                            <PaymentStatusText status={c.paymentStatus} fee={fee} isSimulated={c.isSimulatedPayment} />
                          </div>
                        </div>
                        {locked ? (
                          <button
                            onClick={() => setPayTarget(c)}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#101114] text-white px-4 py-2 text-[12px] font-semibold hover:bg-[#2457D6] whitespace-nowrap cursor-pointer"
                          >
                            <CreditCard className="w-3.5 h-3.5" /> Pay ₹{fee} to Join Consultation
                          </button>
                        ) : (
                          <button
                            onClick={() => navigate(`/consultation/${c.id}`)}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#2457D6] text-white px-4 py-2 text-[12px] font-medium hover:bg-[#1E47B0] whitespace-nowrap cursor-pointer"
                          >
                            <Video className="w-3.5 h-3.5" /> Join Video Consultation
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="bg-white border border-[#E5E7EB] rounded-xl p-6 space-y-4">
              <h2 className="text-[16px] font-bold text-[#101114]">Pending Requests</h2>
              {pending.length === 0 ? (
                <p className="text-[14px] text-[#727780] py-6">No pending consultation requests right now.</p>
              ) : (
                <div className="divide-y divide-[#E5E7EB]">
                  {pending.map((c) => {
                    const fee = normalizeConsultationFee(c.consultationFee ?? 0);
                    return (
                      <div key={c.id} className="py-3.5 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[14px] font-semibold text-[#101114]">{c.doctorName}</p>
                          <PriorityText priority={c.priority} />
                        </div>
                        <p className="text-[12px] text-[#727780] font-mono tabular-nums">
                          {c.consultationCode} · {c.slotDate} at {formatSlotTime12h(c.slotTime)}
                        </p>
                        <p className="text-[12px] text-[#4B5563]">
                          Consultation Fee: <strong className="text-[#101114]">{formatInrFee(fee)}</strong>
                          {fee > 0 ? ' (Payable after doctor accepts)' : ' (No payment required)'}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-[#E5E7EB] rounded-xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[16px] font-bold text-[#101114]">Recent Medical Reports</h2>
                <button onClick={() => setActiveKey('reports')} className="text-[13px] text-[#2457D6] font-medium cursor-pointer">
                  View all
                </button>
              </div>
              {reports.length === 0 ? (
                <p className="text-[14px] text-[#727780] py-4">No uploaded reports yet.</p>
              ) : (
                <div className="divide-y divide-[#E5E7EB]">
                  {reports.slice(0, 3).map((r) => (
                    <div key={r.id} className="py-2.5 flex items-center justify-between text-[13px]">
                      <span className="font-medium text-[#101114] truncate">{r.name}</span>
                      <span className="text-[#727780] shrink-0">{r.category}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-[#E5E7EB] rounded-xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[16px] font-bold text-[#101114]">Recent Prescriptions</h2>
                <button onClick={() => setActiveKey('prescriptions')} className="text-[13px] text-[#2457D6] font-medium cursor-pointer">
                  View all
                </button>
              </div>
              {prescriptions.length === 0 ? (
                <p className="text-[14px] text-[#727780] py-4">No prescriptions issued yet.</p>
              ) : (
                <div className="divide-y divide-[#E5E7EB]">
                  {prescriptions.slice(0, 3).map((rx) => (
                    <div key={rx.id} className="py-2.5 flex items-center justify-between text-[13px]">
                      <span className="font-medium text-[#101114]">{rx.doctorName}</span>
                      <span className="text-[#727780] font-mono tabular-nums">{rx.prescriptionCode}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {activeKey === 'consult' && patient && (
        <ConsultWizard
          patient={patient}
          rebookConsultation={rebookTarget}
          onSubmitted={() => {
            setRebookTarget(null);
            loadData();
            setActiveKey('history');
          }}
          onCancel={() => {
            setRebookTarget(null);
            setActiveKey('home');
          }}
        />
      )}

      {activeKey === 'history' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-[24px] font-bold tracking-[-0.025em] text-[#101114]">Consultation History</h1>
              <p className="text-[14px] text-[#727780]">Track every online video consultation request, fee status, and approved summary.</p>
            </div>
            <button
              onClick={() => {
                setRebookTarget(null);
                setActiveKey('consult');
              }}
              className="rounded-full bg-[#101114] text-white px-5 py-2.5 text-[13px] font-medium hover:bg-[#2457D6] cursor-pointer"
            >
              New Consultation
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-[#9AA0A6] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={historyQuery}
                onChange={(e) => setHistoryQuery(e.target.value)}
                placeholder="Search doctor, ID, or symptoms..."
                className="w-full rounded-lg border border-[#E5E7EB] bg-white pl-10 pr-4 py-2 text-[14px]"
              />
            </div>
            <select
              value={historyFilter}
              onChange={(e) => setHistoryFilter(e.target.value)}
              className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-[14px]"
            >
              <option value="all">All Statuses</option>
              <option value="pending">Pending</option>
              <option value="accepted">Accepted</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
              <option value="rejected">Rejected</option>
              <option value="follow_up_required">Follow-up Required</option>
            </select>
          </div>

          {filteredHistory.length === 0 ? (
            <div className="bg-white border border-[#E5E7EB] rounded-xl p-12 text-center space-y-2">
              <History className="w-6 h-6 text-[#9AA0A6] mx-auto" />
              <p className="text-[15px] font-semibold text-[#101114]">No consultations yet</p>
              <p className="text-[13px] text-[#727780]">Submit your first consultation request to connect with a doctor.</p>
            </div>
          ) : (
            <div className="bg-white border border-[#E5E7EB] rounded-xl divide-y divide-[#E5E7EB]">
              {filteredHistory.map((c) => {
                const fee = normalizeConsultationFee(c.consultationFee ?? 0);
                const locked = needsConsultationPayment(c);
                return (
                  <div key={c.id} className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="text-[12px] font-mono text-[#727780] tabular-nums">{c.consultationCode}</span>
                        <StatusText status={c.status} />
                        <PriorityText priority={c.priority} />
                        <PaymentStatusText status={c.paymentStatus} fee={fee} isSimulated={c.isSimulatedPayment} />
                      </div>
                      <p className="text-[15px] font-bold text-[#101114]">
                        {c.doctorName} <span className="font-normal text-[#727780]">· {c.hospitalName || c.doctorSpecialization}</span>
                      </p>
                      <p className="text-[13px] text-[#4B5563] line-clamp-2">{c.symptoms}</p>
                      <p className="text-[12px] text-[#727780] font-mono tabular-nums">
                        {c.slotDate} at {formatSlotTime12h(c.slotTime)} · Consultation Fee: {formatInrFee(fee)}
                      </p>
                      {c.status === 'rejected' && (
                        <p className="text-[12px] text-[#4B5563]">Request declined — no payment collected.</p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {c.status === 'accepted' && locked && (
                        <>
                          <button
                            onClick={() => setPayTarget(c)}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#101114] text-white px-4 py-2 text-[13px] font-semibold hover:bg-[#2457D6] cursor-pointer"
                          >
                            <CreditCard className="w-3.5 h-3.5" /> Pay ₹{fee} to Join Consultation
                          </button>
                          <span className="inline-flex items-center gap-1 text-[12px] text-[#727780]">
                            <Lock className="w-3.5 h-3.5" /> Video locked until paid
                          </span>
                        </>
                      )}
                      {c.status === 'accepted' && !locked && (
                        <button
                          onClick={() => navigate(`/consultation/${c.id}`)}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#2457D6] text-white px-4 py-2 text-[13px] font-medium hover:bg-[#1E47B0] cursor-pointer"
                        >
                          <Video className="w-3.5 h-3.5" /> {t.common.joinCall}
                        </button>
                      )}
                      {c.status === 'rejected' && (
                        <button
                          onClick={() => {
                            setRebookTarget(c);
                            setActiveKey('consult');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#101114] text-white px-4 py-2 text-[13px] font-medium hover:bg-[#2457D6] cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> {t.common.rebook}
                        </button>
                      )}
                      {(c.status === 'completed' || c.status === 'follow_up_required') && (
                        <button
                          onClick={() => navigate(`/consultation/${c.id}`)}
                          className="rounded-full border border-[#E5E7EB] px-4 py-2 text-[13px] font-medium hover:bg-[#F6F7F9] cursor-pointer"
                        >
                          {t.common.viewDetails}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeKey === 'reports' && <MedicalReportsView patientId={patient?.id} canUpload />}
      {activeKey === 'prescriptions' && <PrescriptionsView patientId={patient?.id} />}
      {activeKey === 'notifications' && <NotificationsView />}

      {activeKey === 'profile' && (
        <form onSubmit={handleSaveProfile} className="bg-white border border-[#E5E7EB] rounded-2xl p-6 md:p-8 max-w-2xl space-y-5">
          <div>
            <h1 className="text-[22px] font-bold text-[#101114]">Patient Profile</h1>
            <p className="text-[13px] text-[#727780] font-mono tabular-nums">Patient ID: {patient?.patientCode}</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[13px] font-medium mb-1">Full Name</label>
              <input
                value={profileForm.fullName}
                onChange={(e) => setProfileForm({ ...profileForm, fullName: e.target.value })}
                className="w-full rounded-lg border border-[#D1D5DB] px-3.5 py-2.5 text-[14px]"
              />
            </div>
            <div>
              <label className="block text-[13px] font-medium mb-1">Mobile Number</label>
              <input disabled value={auth.user?.mobile || ''} className="w-full rounded-lg border border-[#E5E7EB] bg-[#F6F7F9] px-3.5 py-2.5 text-[14px] font-mono" />
            </div>
            <div>
              <label className="block text-[13px] font-medium mb-1">Age</label>
              <input
                type="number"
                value={profileForm.age}
                onChange={(e) => setProfileForm({ ...profileForm, age: e.target.value })}
                className="w-full rounded-lg border border-[#D1D5DB] px-3.5 py-2.5 text-[14px]"
              />
            </div>
            <div>
              <label className="block text-[13px] font-medium mb-1">Gender</label>
              <select
                value={profileForm.gender}
                onChange={(e) => setProfileForm({ ...profileForm, gender: e.target.value })}
                className="w-full rounded-lg border border-[#D1D5DB] px-3.5 py-2.5 text-[14px]"
              >
                <option value="">Select</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[13px] font-medium mb-1">Email Address</label>
              <input
                type="email"
                value={profileForm.email}
                onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                className="w-full rounded-lg border border-[#D1D5DB] px-3.5 py-2.5 text-[14px]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[13px] font-medium mb-1">Village / Address</label>
              <input
                value={profileForm.address}
                onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                className="w-full rounded-lg border border-[#D1D5DB] px-3.5 py-2.5 text-[14px]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[13px] font-medium mb-1">Emergency Contact</label>
              <input
                value={profileForm.emergencyContact}
                onChange={(e) => setProfileForm({ ...profileForm, emergencyContact: e.target.value })}
                className="w-full rounded-lg border border-[#D1D5DB] px-3.5 py-2.5 text-[14px]"
              />
            </div>
          </div>
          <button type="submit" className="rounded-full bg-[#101114] text-white px-6 py-2.5 text-[14px] font-medium hover:bg-[#2457D6] cursor-pointer">
            Save Profile
          </button>
        </form>
      )}

      {payTarget && (
        <SimulatedPaymentModal
          consultation={payTarget}
          onClose={() => setPayTarget(null)}
          onComplete={(result) => {
            setPayTarget(null);
            loadData();
            if (result.outcome === 'success') {
              notify(`Simulated payment recorded for ${payTarget.doctorName}. Video consultation unlocked!`, 'success');
            } else {
              notify('Simulated payment failed. You can retry anytime before joining.', 'warning');
            }
          }}
        />
      )}
    </DashboardShell>
  );
};
