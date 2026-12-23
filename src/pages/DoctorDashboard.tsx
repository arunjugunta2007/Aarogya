import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Home,
  Inbox,
  Calendar,
  History,
  FileText,
  Pill,
  Clock,
  CalendarClock,
  Bell,
  User,
  Video,
  Check,
  X,
  Plus,
  Trash2,
  Download,
  IndianRupee,
} from 'lucide-react';
import { DashboardShell, type NavItem } from '../components/DashboardShell';
import { MedicalReportsView } from '../components/MedicalReportsView';
import { PrescriptionsView } from '../components/PrescriptionsView';
import { NotificationsView } from '../components/NotificationsView';
import { StatusText, PriorityText, PaymentStatusText } from '../components/StatusText';
import { useApp } from '../context/AppContext';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { apiFetch } from '../lib/api';
import { db as firestoreDb } from '../lib/firebase';
import { downloadPrescriptionPdf } from '../lib/pdf';
import { formatSlotTime12h, sortConsultationQueue } from '../utils/triage';
import {
  formatInrFee,
  getTodayIST,
  needsConsultationPayment,
  normalizeConsultationFee,
  parseValidConsultationFee,
  resolveDoctorFee,
} from '../utils/op';

export const DoctorDashboard: React.FC = () => {
  const { auth, unreadCount, lastWsEvent, notify, refreshAuth } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [activeKey, setActiveKey] = useState(location.pathname === '/doctor/requests' ? 'requests' : 'home');
  const [consultations, setConsultations] = useState<any[]>([]);
  const [bulkDate, setBulkDate] = useState(() => getTodayIST());
  const [bulkStart, setBulkStart] = useState('09:00');
  const [bulkEnd, setBulkEnd] = useState('17:00');
  const [bulkBreakStart, setBulkBreakStart] = useState('13:00');
  const [bulkBreakEnd, setBulkBreakEnd] = useState('14:00');
  const [bulkMax, setBulkMax] = useState(25);
  const [followUps, setFollowUps] = useState<any[]>([]);
  const [slots, setSlots] = useState<any[]>([]);
  const [priorityOverrides, setPriorityOverrides] = useState<Record<string, string>>({});
  const [availableToggle, setAvailableToggle] = useState<boolean>(Boolean(auth.doctor?.available ?? true));
  const [newSlotDate, setNewSlotDate] = useState(() => getTodayIST());
  const [newSlotTime, setNewSlotTime] = useState('10:30');
  const [durationMin, setDurationMin] = useState(15);

  const currentStoredFee = resolveDoctorFee(auth.doctor);
  const [feeInput, setFeeInput] = useState<string>(String(currentStoredFee));
  const [savingFee, setSavingFee] = useState(false);

  const [docProfileForm, setDocProfileForm] = useState({
    hospitalName: auth.doctor?.hospitalName || '',
    city: auth.doctor?.city || '',
    district: auth.doctor?.district || '',
    state: auth.doctor?.state || 'Andhra Pradesh',
  });

  // Digital Prescription editor
  const [rxConsultId, setRxConsultId] = useState('');
  const [rxMeds, setRxMeds] = useState([
    { name: '', dosage: '500mg', frequency: 'Twice daily', duration: '5 days', timing: 'After food', instructions: '' },
  ]);
  const [rxSuggestions, setRxSuggestions] = useState('');
  const [rxLifestyle, setRxLifestyle] = useState('');
  const [rxTests, setRxTests] = useState('');
  const [followUpRequired, setFollowUpRequired] = useState(false);
  const [followUpDays, setFollowUpDays] = useState(3);

  const doc = auth.doctor;

  const loadData = async () => {
    try {
      const [cRes, fRes, aRes] = await Promise.all([
        apiFetch('/api/consultations'),
        apiFetch('/api/follow-ups'),
        apiFetch('/api/doctor/availability'),
      ]);
      setConsultations(cRes.consultations || []);
      setFollowUps(fRes.followUps || []);
      setSlots(aRes.slots || []);
      setAvailableToggle(Boolean(aRes.available));
      if (aRes.availability?.slotDurationMin) {
        setDurationMin(aRes.availability.slotDurationMin);
      }
    } catch {
      // handled cleanly
    }
  };

  useEffect(() => {
    if (!auth.doctor) return;
    setFeeInput(String(resolveDoctorFee(auth.doctor)));
    setDocProfileForm({
      hospitalName: auth.doctor.hospitalName || '',
      city: auth.doctor.city || '',
      district: auth.doctor.district || '',
      state: auth.doctor.state || 'Andhra Pradesh',
    });
  }, [auth.doctor]);

  useEffect(() => {
    if (location.pathname === '/doctor/requests') {
      setActiveKey('requests');
    }
  }, [location.pathname]);

  useEffect(() => {
    if (auth.user?.role !== 'doctor') return;
    if (auth.provider === 'firebase' && firestoreDb && auth.user?.id) {
      const uid = auth.user.id;
      const toIso = (v: any) => (v && typeof v.toDate === 'function' ? v.toDate().toISOString() : v);
      const unsubs = [
        onSnapshot(
          query(collection(firestoreDb, 'consultations'), where('doctorId', '==', uid), limit(50)),
          (s) => {
            const list = s.docs.map((d) => {
              const raw = d.data();
              return { id: d.id, ...raw, createdAt: toIso(raw.createdAt), updatedAt: toIso(raw.updatedAt) };
            });
            setConsultations(sortConsultationQueue(list as any));
          },
          () => {}
        ),
        onSnapshot(
          query(collection(firestoreDb, 'followUpReminders'), where('doctorId', '==', uid), limit(50)),
          (s) => {
            const list = s.docs
              .map((d) => {
                const raw = d.data();
                return { id: d.id, ...raw, createdAt: toIso(raw.createdAt), updatedAt: toIso(raw.updatedAt) };
              })
              .sort((a: any, b: any) => String(a.dueDate || '').localeCompare(String(b.dueDate || '')));
            setFollowUps(list);
          },
          () => {}
        ),
        onSnapshot(
          query(collection(firestoreDb, 'appointmentSlots'), where('doctorId', '==', uid), limit(100)),
          (s) => {
            const list = s.docs
              .map((d) => {
                const raw = d.data();
                return { id: d.id, ...raw, createdAt: toIso(raw.createdAt), updatedAt: toIso(raw.updatedAt) };
              })
              .sort((a: any, b: any) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
            setSlots(list);
          },
          () => {}
        ),
      ];
      loadData();
      return () => unsubs.forEach((fn) => fn());
    }
    loadData();
  }, [auth.user?.id, auth.provider, lastWsEvent?.ts]);

  const pendingQueue = consultations.filter((c) => c.status === 'pending');
  const todayStr = getTodayIST();
  const todayAppts = consultations.filter((c) => c.status === 'accepted' && c.slotDate === todayStr);
  const acceptedAll = consultations.filter((c) => c.status === 'accepted');
  const priorityCases = pendingQueue.filter((c) => c.priority === 'emergency' || c.priority === 'high');
  const completedAll = consultations.filter((c) => c.status === 'completed' || c.status === 'follow_up_required');
  const awaitingPaymentCount = acceptedAll.filter((c) => needsConsultationPayment(c)).length;

  const navItems: NavItem[] = [
    { key: 'home', label: 'Home', icon: Home },
    { key: 'requests', label: 'Consultation Requests', icon: Inbox, badge: pendingQueue.length },
    { key: 'today', label: "Today's Appointments", icon: Calendar, badge: todayAppts.length },
    { key: 'history', label: 'Consultation History', icon: History },
    { key: 'reports', label: 'Patient Medical Reports', icon: FileText },
    { key: 'prescriptions', label: 'Prescriptions', icon: Pill },
    { key: 'availability', label: 'Availability & Slots', icon: Clock },
    { key: 'followups', label: 'Follow-ups', icon: CalendarClock },
    { key: 'notifications', label: 'Notifications', icon: Bell, badge: unreadCount },
    { key: 'profile', label: 'Profile Settings', icon: User },
  ];

  const handleBulkGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ createdCount: number }>('/api/doctor/slots/generate', {
        method: 'POST',
        body: JSON.stringify({
          date: bulkDate,
          startTime: bulkStart,
          endTime: bulkEnd,
          breakStart: bulkBreakStart,
          breakEnd: bulkBreakEnd,
          durationMin,
          maxSlots: Number(bulkMax) || 25,
        }),
      });
      notify(`Generated ${res.createdCount} video consultation slots for ${bulkDate}.`, 'success');
      loadData();
    } catch (err: any) {
      notify(err?.message || 'Could not generate slots.', 'error');
    }
  };

  const handleSaveConsultationFee = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseValidConsultationFee(feeInput);
    if (!parsed.ok) {
      notify(parsed.error, 'error');
      return;
    }
    setSavingFee(true);
    try {
      await apiFetch('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ consultationFee: parsed.value }),
      });
      await refreshAuth();
      notify(
        `Consultation Fee (OP Fee) updated to ${formatInrFee(parsed.value)}. Existing confirmed bookings retain their original agreed fee.`,
        'success'
      );
    } catch (err: any) {
      notify(err?.message || 'Could not save consultation fee.', 'error');
    } finally {
      setSavingFee(false);
    }
  };

  const handleSaveDoctorProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify(docProfileForm),
      });
      await refreshAuth();
      notify('Doctor profile settings saved.', 'success');
    } catch (err: any) {
      notify(err?.message || 'Could not save profile.', 'error');
    }
  };

  const handleDecision = async (id: string, decision: 'accept' | 'reject', priorityOverride?: string) => {
    try {
      const target = consultations.find((c) => c.id === id);
      const fee = normalizeConsultationFee(target?.consultationFee ?? currentStoredFee);
      await apiFetch(`/api/consultations/${id}/decision`, {
        method: 'PATCH',
        body: JSON.stringify({
          decision,
          priorityOverride,
          reason: decision === 'reject' ? 'Doctor unavailable for this requested slot.' : undefined,
        }),
      });
      notify(
        decision === 'accept'
          ? fee > 0
            ? `Consultation accepted. Patient notified to pay ₹${fee} to unlock the video room.`
            : 'Free consultation accepted & video room unlocked immediately.'
          : 'Consultation declined. No payment collected.',
        'success'
      );
      loadData();
    } catch (err: any) {
      notify(err?.message || 'Action failed.', 'error');
    }
  };

  const handleToggleAvailable = async () => {
    const next = !availableToggle;
    try {
      await apiFetch('/api/doctor/availability', {
        method: 'PUT',
        body: JSON.stringify({ available: next, slotDurationMin: durationMin }),
      });
      setAvailableToggle(next);
      refreshAuth().catch(() => {});
      notify(next ? 'You are now marked Available.' : 'You are now marked Unavailable.', 'info');
    } catch (err: any) {
      notify(err?.message || 'Update failed.', 'error');
    }
  };

  const handleAddSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/doctor/slots', {
        method: 'POST',
        body: JSON.stringify({ date: newSlotDate, time: newSlotTime, durationMin }),
      });
      notify('Appointment slot added.', 'success');
      loadData();
    } catch (err: any) {
      notify(err?.message || 'Could not add slot.', 'error');
    }
  };

  const handleRemoveSlot = async (slotId: string) => {
    try {
      await apiFetch(`/api/doctor/slots/${slotId}`, { method: 'DELETE' });
      setSlots((prev) => prev.filter((s) => s.id !== slotId));
      notify('Unbooked slot removed.', 'info');
    } catch (err: any) {
      notify(err?.message || 'Could not remove slot.', 'error');
    }
  };

  const handleSavePrescription = async (approve: boolean) => {
    if (!rxConsultId) {
      notify('Select a consultation first.', 'error');
      return;
    }
    const validMeds = rxMeds.filter((m) => m.name.trim());
    if (validMeds.length === 0) {
      notify('Add at least one medicine row.', 'error');
      return;
    }
    try {
      const res = await apiFetch('/api/prescriptions', {
        method: 'POST',
        body: JSON.stringify({
          consultationId: rxConsultId,
          medications: validMeds,
          suggestions: rxSuggestions,
          lifestyle: rxLifestyle,
          recommendedTests: rxTests,
          followUpRequired,
          followUpDays: followUpRequired ? Number(followUpDays) : undefined,
          approve,
        }),
      });
      notify(
        approve
          ? 'Prescription approved, sent to patient, and follow-up scheduled.'
          : 'Prescription draft saved.',
        'success'
      );
      if (approve && res.prescription) {
        downloadPrescriptionPdf(res.prescription);
      }
      loadData();
    } catch (err: any) {
      notify(err?.message || 'Could not save prescription.', 'error');
    }
  };

  return (
    <DashboardShell
      roleLabel="Doctor Portal"
      userIdCode={doc?.registrationNumber}
      navItems={navItems}
      activeKey={activeKey}
      onSelectKey={setActiveKey}
    >
      {activeKey === 'home' && (
        <div className="space-y-8">
          <div className="bg-white border border-[#E5E7EB] rounded-2xl p-6 md:p-8 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-[26px] font-bold tracking-[-0.03em] text-[#101114]">
                {auth.user?.fullName}
              </h1>
              <p className="text-[14px] text-[#727780] mt-0.5">
                {doc?.specialization} · {doc?.qualifications} · Consultation Fee (OP Fee):{' '}
                <strong className="text-[#101114]">{formatInrFee(currentStoredFee)}</strong> · Verification:{' '}
                <strong className={doc?.verificationStatus === 'verified' ? 'text-[#15803D]' : 'text-[#D97706]'}>
                  {doc?.verificationStatus === 'verified' ? 'Verified' : 'Pending Council Review'}
                </strong>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                onClick={() => setActiveKey('profile')}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#D1D5DB] bg-white px-4 py-2.5 text-[13px] font-medium text-[#101114] hover:border-[#2457D6] cursor-pointer"
              >
                <IndianRupee className="w-3.5 h-3.5" /> Edit Fee ({formatInrFee(currentStoredFee)})
              </button>
              <button
                onClick={handleToggleAvailable}
                className={`rounded-full px-5 py-2.5 text-[13px] font-medium border transition-colors cursor-pointer ${
                  availableToggle
                    ? 'bg-[#E3F5EF] border-[#A7F3D0] text-[#065F46]'
                    : 'bg-[#F3F4F6] border-[#D1D5DB] text-[#4B5563]'
                }`}
              >
                {availableToggle ? 'Status: Available' : 'Status: Unavailable'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            {[
              { label: 'Pending Requests', value: pendingQueue.length },
              { label: 'Priority Cases', value: priorityCases.length },
              { label: 'Accepted Calls', value: acceptedAll.length },
              { label: 'Awaiting Payment', value: awaitingPaymentCount },
              { label: 'Completed', value: completedAll.length },
            ].map((s) => (
              <div key={s.label} className="bg-white border border-[#E5E7EB] rounded-xl p-5">
                <p className="text-[12px] text-[#727780] font-medium">{s.label}</p>
                <p className="text-[26px] font-bold font-mono tabular-nums text-[#101114] mt-1">{s.value}</p>
              </div>
            ))}
          </div>

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[18px] font-bold text-[#101114]">Priority Triage Queue</h2>
              <button onClick={() => setActiveKey('requests')} className="text-[13px] text-[#2457D6] font-medium cursor-pointer">
                View all
              </button>
            </div>
            {pendingQueue.length === 0 ? (
              <div className="bg-white border border-[#E5E7EB] rounded-xl p-10 text-center text-[14px] text-[#727780]">
                No pending consultation requests right now.
              </div>
            ) : (
              <div className="space-y-3">
                {pendingQueue.slice(0, 4).map((c) => {
                  const fee = normalizeConsultationFee(c.consultationFee ?? 0);
                  return (
                    <div
                      key={c.id}
                      className={`bg-white border rounded-xl p-5 space-y-3 ${
                        c.priority === 'emergency' ? 'border-[#DC2626]' : 'border-[#E5E7EB]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <PriorityText priority={c.priority} />
                          <span className="text-[12px] font-mono text-[#727780]">{c.patientCode}</span>
                          <span className="text-[12px] font-medium text-[#4B5563]">
                            {c.workerId ? 'ASHA-Assisted' : 'Direct Patient'}
                          </span>
                          <span className="text-[12px] font-semibold text-[#101114]">
                            Agreed Fee: {formatInrFee(fee)}
                          </span>
                        </div>
                        <span className="text-[12px] font-mono tabular-nums text-[#727780]">
                          {c.slotDate} at {formatSlotTime12h(c.slotTime)}
                        </span>
                      </div>
                      <div>
                        <p className="text-[16px] font-bold text-[#101114]">{c.patientName}</p>
                        <p className="text-[14px] text-[#4B5563] mt-0.5">{c.symptomSummary || c.symptoms}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          onClick={() => handleDecision(c.id, 'accept')}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#15803D] text-white px-4 py-2 text-[13px] font-medium hover:bg-green-800 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" /> Accept
                        </button>
                        <button
                          onClick={() => handleDecision(c.id, 'reject')}
                          className="inline-flex items-center gap-1.5 rounded-full border border-red-200 text-[#DC2626] px-4 py-2 text-[13px] font-medium hover:bg-red-50 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" /> Reject
                        </button>
                        <button
                          onClick={() => navigate(`/consultation/${c.id}`)}
                          className="rounded-full border border-[#E5E7EB] px-4 py-2 text-[13px] font-medium hover:bg-[#F6F7F9] cursor-pointer"
                        >
                          View Details
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {activeKey === 'requests' && (
        <div className="space-y-6">
          <div>
            <h1 className="text-[24px] font-bold text-[#101114]">Consultation Requests (Priority Queue)</h1>
            <p className="text-[14px] text-[#727780]">
              Emergency flags surface at the top. Each request locks the consultation fee agreed at booking time.
            </p>
          </div>
          {pendingQueue.length === 0 ? (
            <div className="bg-white border border-[#E5E7EB] rounded-xl p-12 text-center text-[#727780]">
              Queue is clear — no pending requests.
            </div>
          ) : (
            <div className="space-y-4">
              {pendingQueue.map((c) => {
                const fee = normalizeConsultationFee(c.consultationFee ?? 0);
                return (
                  <div
                    key={c.id}
                    className={`bg-white border rounded-xl p-5 space-y-3 ${
                      c.priority === 'emergency' ? 'border-[#DC2626]' : 'border-[#E5E7EB]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-3">
                        <PriorityText priority={c.priority} />
                        <span className="text-[12px] font-mono text-[#727780]">{c.patientCode}</span>
                        <span className="text-[12px] text-[#4B5563]">
                          {c.workerId ? 'ASHA-Assisted' : 'Direct Patient'} · {c.attachedReportIds?.length || 0} reports attached
                        </span>
                        <span className="text-[12px] font-semibold text-[#101114]">
                          Fee: {formatInrFee(fee)}
                        </span>
                      </div>
                      <select
                        aria-label="Override priority"
                        value={priorityOverrides[c.id] || c.priority}
                        onChange={(e) =>
                          setPriorityOverrides((prev) => ({ ...prev, [c.id]: e.target.value }))
                        }
                        className="text-[12px] border border-[#E5E7EB] rounded-md px-2 py-1"
                      >
                        <option value="emergency">Emergency Flag</option>
                        <option value="high">High Priority</option>
                        <option value="moderate">Moderate</option>
                        <option value="routine">Routine</option>
                        <option value="unclassified">Unclassified</option>
                      </select>
                    </div>
                    <p className="text-[16px] font-bold text-[#101114]">
                      {c.patientName} {c.patientAge ? `(${c.patientAge}y)` : ''}
                    </p>
                    <p className="text-[13px] font-mono tabular-nums text-[#727780]">
                      Requested Slot: {c.slotDate} at {formatSlotTime12h(c.slotTime)}
                    </p>
                    <p className="text-[14px] text-[#4B5563]">{c.symptoms}</p>
                    {c.symptomSummary && (
                      <p className="text-[13px] text-[#2457D6] bg-[#EAF1FF]/50 rounded-lg p-3">
                        Intake Summary: {c.symptomSummary}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        onClick={() => handleDecision(c.id, 'accept', priorityOverrides[c.id])}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#15803D] text-white px-4 py-2 text-[13px] font-medium cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" /> {fee > 0 ? `Accept (₹${fee} Due)` : 'Accept & Create Room'}
                      </button>
                      <button
                        onClick={() => handleDecision(c.id, 'reject')}
                        className="inline-flex items-center gap-1.5 rounded-full border border-red-200 text-[#DC2626] px-4 py-2 text-[13px] font-medium cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" /> Reject
                      </button>
                      <button
                        onClick={() => navigate(`/consultation/${c.id}`)}
                        className="rounded-full border border-[#E5E7EB] px-4 py-2 text-[13px] font-medium cursor-pointer"
                      >
                        Review Details
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {(activeKey === 'today' || activeKey === 'history') && (
        <div className="space-y-6">
          <h1 className="text-[24px] font-bold text-[#101114]">
            {activeKey === 'today' ? "Accepted & Today's Appointments" : 'Consultation History'}
          </h1>
          {(activeKey === 'today' ? acceptedAll : consultations).length === 0 ? (
            <div className="bg-white border border-[#E5E7EB] rounded-xl p-12 text-center text-[#727780]">
              No appointments found.
            </div>
          ) : (
            <div className="bg-white border border-[#E5E7EB] rounded-xl divide-y divide-[#E5E7EB]">
              {(activeKey === 'today' ? acceptedAll : consultations).map((c) => {
                const fee = normalizeConsultationFee(c.consultationFee ?? 0);
                const awaitingPay = needsConsultationPayment(c);
                return (
                  <div key={c.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="text-[12px] font-mono text-[#727780]">{c.consultationCode}</span>
                        <StatusText status={c.status} />
                        <PriorityText priority={c.priority} />
                        <PaymentStatusText status={c.paymentStatus} fee={fee} isSimulated={c.isSimulatedPayment} />
                      </div>
                      <p className="text-[15px] font-bold text-[#101114]">
                        {c.patientName} ({c.patientCode})
                      </p>
                      <p className="text-[13px] text-[#727780] font-mono tabular-nums">
                        {c.slotDate} at {formatSlotTime12h(c.slotTime)} · Fee: {formatInrFee(fee)}
                      </p>
                      {awaitingPay && (
                        <p className="text-[12px] text-[#92400E] font-medium">
                          Waiting for patient payment (₹{fee}) before video room unlocks.
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => navigate(`/consultation/${c.id}`)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#2457D6] text-white px-4 py-2 text-[13px] font-medium cursor-pointer"
                      >
                        <Video className="w-3.5 h-3.5" /> {c.status === 'accepted' ? (awaitingPay ? 'View Room Status' : 'Start Consultation') : 'Open Record'}
                      </button>
                      <button
                        onClick={() => {
                          setRxConsultId(c.id);
                          setActiveKey('prescriptions');
                        }}
                        className="rounded-full border border-[#E5E7EB] px-4 py-2 text-[13px] font-medium cursor-pointer"
                      >
                        Write Rx
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeKey === 'reports' && <MedicalReportsView canUpload={false} />}

      {activeKey === 'prescriptions' && (
        <div className="space-y-8">
          <div className="bg-white border border-[#E5E7EB] rounded-2xl p-6 space-y-5">
            <h2 className="text-[20px] font-bold text-[#101114]">Digital Prescription Editor</h2>
            <div>
              <label className="block text-[13px] font-medium mb-1">Select Consultation</label>
              <select
                value={rxConsultId}
                onChange={(e) => setRxConsultId(e.target.value)}
                className="w-full rounded-lg border border-[#D1D5DB] px-3.5 py-2.5 text-[14px]"
              >
                <option value="">Choose patient consultation...</option>
                {consultations.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.consultationCode} · {c.patientName} ({c.patientCode}) — {c.slotDate}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold text-[#101114]">Medications</span>
                <button
                  type="button"
                  onClick={() =>
                    setRxMeds((prev) => [
                      ...prev,
                      { name: '', dosage: '', frequency: 'Once daily', duration: '5 days', timing: 'After food', instructions: '' },
                    ])
                  }
                  className="inline-flex items-center gap-1 text-[13px] font-medium text-[#2457D6] cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Add Medicine
                </button>
              </div>
              {rxMeds.map((med, idx) => (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 items-center bg-[#FAFAFB] p-3 rounded-xl">
                  <input
                    placeholder="Medicine name"
                    value={med.name}
                    onChange={(e) => {
                      const next = [...rxMeds];
                      next[idx].name = e.target.value;
                      setRxMeds(next);
                    }}
                    className="sm:col-span-2 rounded-lg border border-[#D1D5DB] px-3 py-2 text-[13px]"
                  />
                  <input
                    placeholder="Dosage"
                    value={med.dosage}
                    onChange={(e) => {
                      const next = [...rxMeds];
                      next[idx].dosage = e.target.value;
                      setRxMeds(next);
                    }}
                    className="rounded-lg border border-[#D1D5DB] px-3 py-2 text-[13px]"
                  />
                  <input
                    placeholder="Frequency"
                    value={med.frequency}
                    onChange={(e) => {
                      const next = [...rxMeds];
                      next[idx].frequency = e.target.value;
                      setRxMeds(next);
                    }}
                    className="rounded-lg border border-[#D1D5DB] px-3 py-2 text-[13px]"
                  />
                  <input
                    placeholder="Duration"
                    value={med.duration}
                    onChange={(e) => {
                      const next = [...rxMeds];
                      next[idx].duration = e.target.value;
                      setRxMeds(next);
                    }}
                    className="rounded-lg border border-[#D1D5DB] px-3 py-2 text-[13px]"
                  />
                  <button
                    type="button"
                    onClick={() => setRxMeds((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-2 text-[#DC2626] hover:bg-red-50 rounded-lg justify-self-end cursor-pointer"
                    aria-label="Remove medicine row"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[13px] font-medium mb-1">Medical Suggestions</label>
                <textarea
                  rows={2}
                  value={rxSuggestions}
                  onChange={(e) => setRxSuggestions(e.target.value)}
                  className="w-full rounded-lg border border-[#D1D5DB] px-3 py-2 text-[14px]"
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium mb-1">Lifestyle Recommendations</label>
                <textarea
                  rows={2}
                  value={rxLifestyle}
                  onChange={(e) => setRxLifestyle(e.target.value)}
                  className="w-full rounded-lg border border-[#D1D5DB] px-3 py-2 text-[14px]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[13px] font-medium mb-1">Recommended Tests (Optional)</label>
              <input
                value={rxTests}
                onChange={(e) => setRxTests(e.target.value)}
                placeholder="e.g., CBC, Fasting Blood Sugar"
                className="w-full rounded-lg border border-[#D1D5DB] px-3 py-2 text-[14px]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-4 bg-[#F6F7F9] rounded-xl p-4">
              <label className="inline-flex items-center gap-2 text-[14px] font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={followUpRequired}
                  onChange={(e) => setFollowUpRequired(e.target.checked)}
                  className="w-4 h-4 accent-[#2457D6]"
                />
                Schedule Follow-up Reminder
              </label>
              {followUpRequired && (
                <div className="flex items-center gap-2 text-[13px]">
                  <span>After</span>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={followUpDays}
                    onChange={(e) => setFollowUpDays(Number(e.target.value))}
                    className="w-16 rounded-md border border-[#D1D5DB] px-2 py-1 text-center font-mono tabular-nums"
                  />
                  <span>days (automatic reminder notification)</span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={() => handleSavePrescription(false)}
                className="rounded-full border border-[#D1D5DB] bg-white px-5 py-2.5 text-[13px] font-medium cursor-pointer"
              >
                Save Draft
              </button>
              <button
                onClick={() => handleSavePrescription(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#2457D6] text-white px-6 py-2.5 text-[13px] font-medium hover:bg-[#1E47B0] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Approve, Send & Download PDF
              </button>
            </div>
          </div>

          <PrescriptionsView />
        </div>
      )}

      {activeKey === 'availability' && (
        <div className="space-y-6">
          <div>
            <h1 className="text-[24px] font-bold text-[#101114]">Availability & Slots (IST)</h1>
            <p className="text-[14px] text-[#727780]">Manage real bookable online video consultation slots synced across patient and ASHA portals.</p>
          </div>
          <form onSubmit={handleAddSlot} className="bg-white border border-[#E5E7EB] rounded-2xl p-6 flex flex-wrap items-end gap-4">
            <div>
              <label className="block text-[12px] font-medium text-[#727780] mb-1">Date</label>
              <input
                type="date"
                required
                value={newSlotDate}
                onChange={(e) => setNewSlotDate(e.target.value)}
                className="rounded-lg border border-[#D1D5DB] px-3 py-2 text-[14px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#727780] mb-1">Time (Asia/Kolkata)</label>
              <input
                type="time"
                required
                value={newSlotTime}
                onChange={(e) => setNewSlotTime(e.target.value)}
                className="rounded-lg border border-[#D1D5DB] px-3 py-2 text-[14px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#727780] mb-1">Duration (min)</label>
              <input
                type="number"
                min={10}
                max={60}
                value={durationMin}
                onChange={(e) => setDurationMin(Number(e.target.value))}
                className="w-24 rounded-lg border border-[#D1D5DB] px-3 py-2 text-[14px] font-mono tabular-nums"
              />
            </div>
            <button type="submit" className="rounded-full bg-[#101114] text-white px-5 py-2.5 text-[13px] font-medium cursor-pointer">
              Add Single Slot
            </button>
          </form>

          <form onSubmit={handleBulkGenerate} className="bg-white border border-[#E5E7EB] rounded-2xl p-6 space-y-4">
            <div>
              <h2 className="text-[16px] font-bold text-[#101114]">Generate Daily Video Consultation Slots</h2>
              <p className="text-[13px] text-[#727780]">Bulk-generate slots excluding your lunch break.</p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 items-end">
              <div>
                <label className="block text-[11px] font-semibold text-[#727780] mb-1">Date</label>
                <input type="date" value={bulkDate} onChange={(e) => setBulkDate(e.target.value)} className="w-full rounded-lg border border-[#D1D5DB] px-2.5 py-2 text-[13px]" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#727780] mb-1">Start</label>
                <input type="time" value={bulkStart} onChange={(e) => setBulkStart(e.target.value)} className="w-full rounded-lg border border-[#D1D5DB] px-2.5 py-2 text-[13px]" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#727780] mb-1">End</label>
                <input type="time" value={bulkEnd} onChange={(e) => setBulkEnd(e.target.value)} className="w-full rounded-lg border border-[#D1D5DB] px-2.5 py-2 text-[13px]" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#727780] mb-1">Break Start</label>
                <input type="time" value={bulkBreakStart} onChange={(e) => setBulkBreakStart(e.target.value)} className="w-full rounded-lg border border-[#D1D5DB] px-2.5 py-2 text-[13px]" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#727780] mb-1">Break End</label>
                <input type="time" value={bulkBreakEnd} onChange={(e) => setBulkBreakEnd(e.target.value)} className="w-full rounded-lg border border-[#D1D5DB] px-2.5 py-2 text-[13px]" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#727780] mb-1">Max Slots</label>
                <input type="number" min={1} max={60} value={bulkMax} onChange={(e) => setBulkMax(Number(e.target.value))} className="w-full rounded-lg border border-[#D1D5DB] px-2.5 py-2 text-[13px]" />
              </div>
            </div>
            <button type="submit" className="rounded-full bg-[#2457D6] text-white px-5 py-2.5 text-[13px] font-semibold cursor-pointer">
              Generate Day Slots
            </button>
          </form>

          <div className="bg-white border border-[#E5E7EB] rounded-xl divide-y divide-[#E5E7EB]">
            {slots.length === 0 ? (
              <p className="p-8 text-center text-[14px] text-[#727780]">No appointment slots created yet.</p>
            ) : (
              slots.map((s) => (
                <div key={s.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                  <div className="font-mono text-[13px] tabular-nums">
                    <strong className="text-[#101114]">{s.date}</strong> · {formatSlotTime12h(s.time)} ({s.durationMin}m)
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`text-[12px] font-semibold ${s.booked ? 'text-[#2457D6]' : 'text-[#15803D]'}`}>
                      {s.booked ? 'Booked' : 'Open'}
                    </span>
                    {!s.booked && (
                      <button
                        onClick={() => handleRemoveSlot(s.id)}
                        className="text-[12px] text-[#DC2626] hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {activeKey === 'followups' && (
        <div className="space-y-6">
          <h1 className="text-[24px] font-bold text-[#101114]">Scheduled Follow-ups</h1>
          {followUps.length === 0 ? (
            <div className="bg-white border border-[#E5E7EB] rounded-xl p-12 text-center text-[#727780]">
              No follow-up reminders scheduled yet.
            </div>
          ) : (
            <div className="bg-white border border-[#E5E7EB] rounded-xl divide-y divide-[#E5E7EB]">
              {followUps.map((f) => (
                <div key={f.id} className="p-5 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-[12px] font-mono text-[#6D28D9] font-semibold">Due {f.dueDate}</p>
                    <p className="text-[15px] font-bold text-[#101114]">
                      {f.patientName} ({f.patientCode})
                    </p>
                    <p className="text-[13px] text-[#727780]">{f.reason}</p>
                  </div>
                  <span className="text-[12px] text-[#727780]">{f.notified ? 'Notified' : 'Scheduled'}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeKey === 'notifications' && <NotificationsView />}

      {activeKey === 'profile' && (
        <div className="space-y-6 max-w-2xl">
          {/* Prominent Consultation Fee (OP Fee) Settings Card */}
          <form onSubmit={handleSaveConsultationFee} className="bg-white border border-[#E5E7EB] rounded-2xl p-6 md:p-8 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h1 className="text-[20px] font-bold text-[#101114]">Consultation Fee (OP Fee)</h1>
                <p className="text-[13px] text-[#727780] mt-0.5">
                  Fixed fee charged for an online video consultation. Enter 0 for free consultations.
                </p>
              </div>
              <div className="rounded-xl bg-[#EAF1FF] px-4 py-2 text-right">
                <p className="text-[11px] font-semibold text-[#2457D6] uppercase">Current Fee</p>
                <p className="text-[20px] font-bold font-mono tabular-nums text-[#101114]">
                  {formatInrFee(currentStoredFee)}
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1">
                <label htmlFor="doctor-op-fee" className="block text-[13px] font-semibold text-[#101114] mb-1">
                  Consultation Fee (OP Fee) ₹
                </label>
                <input
                  id="doctor-op-fee"
                  type="number"
                  min={0}
                  max={100000}
                  step="1"
                  required
                  value={feeInput}
                  onChange={(e) => setFeeInput(e.target.value)}
                  placeholder="e.g. 150 or 0"
                  className="w-full rounded-lg border border-[#D1D5DB] px-3.5 py-2.5 text-[15px] font-mono tabular-nums focus:border-[#2457D6] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={savingFee}
                className="rounded-full bg-[#2457D6] text-white px-6 py-2.5 text-[14px] font-semibold hover:bg-[#1E47B0] disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                {savingFee ? 'Saving...' : 'Save Fee'}
              </button>
            </div>
            <p className="text-[12px] text-[#727780]">
              Updated fees apply only to new consultation requests. Existing confirmed bookings keep their originally agreed fee.
            </p>
          </form>

          {/* Doctor Profile Settings */}
          <form onSubmit={handleSaveDoctorProfile} className="bg-white border border-[#E5E7EB] rounded-2xl p-6 md:p-8 space-y-5">
            <div>
              <h2 className="text-[18px] font-bold text-[#101114]">Doctor Profile Settings</h2>
              <p className="text-[13px] text-[#727780]">
                {auth.user?.fullName} · {doc?.specialization} · Reg: <span className="font-mono">{doc?.registrationNumber}</span> ({doc?.medicalCouncil}) · Verification: {doc?.verificationStatus}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-[12px] font-semibold mb-1">Hospital / Clinic Name</label>
                <input
                  value={docProfileForm.hospitalName}
                  onChange={(e) => setDocProfileForm({ ...docProfileForm, hospitalName: e.target.value })}
                  className="w-full rounded-lg border border-[#D1D5DB] px-3 py-2 text-[14px]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold mb-1">City / Town</label>
                <input
                  value={docProfileForm.city}
                  onChange={(e) => setDocProfileForm({ ...docProfileForm, city: e.target.value })}
                  className="w-full rounded-lg border border-[#D1D5DB] px-3 py-2 text-[14px]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold mb-1">District</label>
                <input
                  value={docProfileForm.district}
                  onChange={(e) => setDocProfileForm({ ...docProfileForm, district: e.target.value })}
                  className="w-full rounded-lg border border-[#D1D5DB] px-3 py-2 text-[14px]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[12px] font-semibold mb-1">State</label>
                <input
                  value={docProfileForm.state}
                  onChange={(e) => setDocProfileForm({ ...docProfileForm, state: e.target.value })}
                  className="w-full rounded-lg border border-[#D1D5DB] px-3 py-2 text-[14px]"
                />
              </div>
            </div>
            <button type="submit" className="rounded-full bg-[#101114] text-white px-6 py-2.5 text-[14px] font-semibold hover:bg-[#2457D6] cursor-pointer">
              Save Profile Settings
            </button>
          </form>
        </div>
      )}
    </DashboardShell>
  );
};
