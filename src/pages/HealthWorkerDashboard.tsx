import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Home,
  UserPlus,
  Users,
  ClipboardList,
  Video,
  FileText,
  Pill,
  CalendarClock,
  Bell,
  User,
  Copy,
  Printer,
  ArrowLeft,
  Search,
  CheckCircle2,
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
import { formatSlotTime12h } from '../utils/triage';
import {
  formatInrFee,
  needsConsultationPayment,
  normalizeConsultationFee,
} from '../utils/op';

export const HealthWorkerDashboard: React.FC = () => {
  const { auth, unreadCount, lastWsEvent, notify } = useApp();
  const navigate = useNavigate();
  const { patientId: routePatientId } = useParams<{ patientId: string }>();
  const [activeKey, setActiveKey] = useState(routePatientId ? 'patients' : 'home');
  const [patients, setPatients] = useState<any[]>([]);
  const [consultations, setConsultations] = useState<any[]>([]);
  const [followUps, setFollowUps] = useState<any[]>([]);
  const [searchQ, setSearchQ] = useState('');
  const [assistedPatient, setAssistedPatient] = useState<any | null>(null);
  const [showConsultWizard, setShowConsultWizard] = useState(false);
  const [payTarget, setPayTarget] = useState<any | null>(null);

  // Register assisted patient form
  const [newPat, setNewPat] = useState({
    fullName: '',
    age: '',
    address: '',
    gender: '',
    emergencyContact: '',
    mobile: '',
  });
  const [createdPatient, setCreatedPatient] = useState<any | null>(null);

  // Verify existing patient retrieval
  const [verifyCode, setVerifyCode] = useState('');
  const [verifyName, setVerifyName] = useState('');

  const hw = auth.healthWorker;

  const loadData = async () => {
    try {
      const [pRes, cRes, fRes] = await Promise.all([
        apiFetch('/api/worker/patients'),
        apiFetch('/api/consultations'),
        apiFetch('/api/follow-ups'),
      ]);
      setPatients(pRes.patients || []);
      setConsultations(cRes.consultations || []);
      setFollowUps(fRes.followUps || []);
    } catch {
      // handled cleanly
    }
  };

  useEffect(() => {
    if (auth.user?.role !== 'health_worker') return;
    if (auth.provider === 'firebase' && firestoreDb && auth.user?.id) {
      const uid = auth.user.id;
      const toIso = (v: any) => (v && typeof v.toDate === 'function' ? v.toDate().toISOString() : v);
      const mapDocs = (docs: any[]) =>
        docs
          .map((d) => {
            const raw = d.data();
            return { id: d.id, ...raw, createdAt: toIso(raw.createdAt), updatedAt: toIso(raw.updatedAt) };
          })
          .sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      const unsubs = [
        onSnapshot(query(collection(firestoreDb, 'patients'), where('assignedWorkerId', '==', uid), limit(50)), (s) => setPatients(mapDocs(s.docs)), () => {}),
        onSnapshot(query(collection(firestoreDb, 'consultations'), where('workerId', '==', uid), limit(50)), (s) => setConsultations(mapDocs(s.docs)), () => {}),
        onSnapshot(query(collection(firestoreDb, 'followUpReminders'), where('workerId', '==', uid), limit(50)), (s) => setFollowUps(mapDocs(s.docs)), () => {}),
      ];
      return () => unsubs.forEach((fn) => fn());
    }
    loadData();
  }, [auth.user?.id, auth.provider, lastWsEvent?.ts]);

  useEffect(() => {
    if (routePatientId && patients.length > 0) {
      const found = patients.find((p) => p.id === routePatientId);
      if (found) {
        setAssistedPatient(found);
        setActiveKey('patients');
      }
    }
  }, [routePatientId, patients]);

  const navItems: NavItem[] = [
    { key: 'home', label: 'Home', icon: Home },
    { key: 'register', label: 'Register New Patient', icon: UserPlus },
    { key: 'patients', label: 'My Patients', icon: Users },
    { key: 'requests', label: 'Consultation Requests', icon: ClipboardList },
    { key: 'upcoming', label: 'Upcoming Consultations', icon: Video },
    { key: 'reports', label: 'Medical Reports', icon: FileText },
    { key: 'prescriptions', label: 'Prescriptions', icon: Pill },
    { key: 'followups', label: 'Follow-up Reminders', icon: CalendarClock },
    { key: 'notifications', label: 'Notifications', icon: Bell, badge: unreadCount },
    { key: 'profile', label: 'Profile', icon: User },
  ];

  const handleRegisterPatient = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/worker/patients', {
        method: 'POST',
        body: JSON.stringify({
          fullName: newPat.fullName,
          age: Number(newPat.age),
          address: newPat.address,
          gender: newPat.gender || undefined,
          emergencyContact: newPat.emergencyContact || undefined,
          mobile: newPat.mobile || undefined,
        }),
      });
      setCreatedPatient(res.patient);
      setNewPat({ fullName: '', age: '', address: '', gender: '', emergencyContact: '', mobile: '' });
      loadData();
      notify(`Registered ${res.patient.fullName} with ID ${res.patient.patientCode}`, 'success');
    } catch (err: any) {
      notify(err?.message || 'Could not register patient.', 'error');
    }
  };

  const handleVerifyPatient = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/worker/patients/verify', {
        method: 'POST',
        body: JSON.stringify({ patientCode: verifyCode, fullName: verifyName }),
      });
      setAssistedPatient(res.patient);
      setShowConsultWizard(false);
      notify(`Now assisting ${res.patient.fullName} (${res.patient.patientCode})`, 'success');
    } catch (err: any) {
      notify(err?.message || 'Patient verification failed.', 'error');
    }
  };

  const todayStr = new Date().toISOString().slice(0, 10);
  const pendingCount = consultations.filter((c) => c.status === 'pending').length;
  const todayCount = consultations.filter((c) => c.slotDate === todayStr && c.status === 'accepted').length;
  const completedCount = consultations.filter((c) => c.status === 'completed').length;
  const filteredPatients = patients.filter(
    (p) =>
      !searchQ ||
      p.fullName.toLowerCase().includes(searchQ.toLowerCase()) ||
      p.patientCode.toLowerCase().includes(searchQ.toLowerCase())
  );

  const banner = assistedPatient ? (
    <div className="bg-[#E3F5EF] border-b border-[#A7F3D0] px-4 md:px-8 py-3 flex flex-wrap items-center justify-between gap-3">
      <p className="text-[14px] font-semibold text-[#065F46]">
        Assisting {assistedPatient.fullName} — <span className="font-mono">{assistedPatient.patientCode}</span>
      </p>
      <button
        onClick={() => {
          setAssistedPatient(null);
          setShowConsultWizard(false);
          setActiveKey('patients');
        }}
        className="inline-flex items-center gap-1.5 rounded-full bg-white border border-[#A7F3D0] px-4 py-1.5 text-[12px] font-medium text-[#065F46] cursor-pointer"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Back to My Patients
      </button>
    </div>
  ) : undefined;

  return (
    <DashboardShell
      roleLabel="ASHA Health Worker Portal"
      userIdCode={hw?.workerCode}
      navItems={navItems}
      activeKey={activeKey}
      onSelectKey={(k) => {
        setShowConsultWizard(false);
        setActiveKey(k);
      }}
      banner={banner}
    >
      {/* Assisted Patient Workspace */}
      {assistedPatient && showConsultWizard ? (
        <ConsultWizard
          patient={assistedPatient}
          onSubmitted={() => {
            setShowConsultWizard(false);
            loadData();
            setActiveKey('requests');
          }}
          onCancel={() => {
            setShowConsultWizard(false);
          }}
        />
      ) : assistedPatient && activeKey === 'patients' ? (
        <div className="space-y-6">
          <div className="bg-white border border-[#E5E7EB] rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-[12px] font-mono text-[#15803D] font-semibold">{assistedPatient.patientCode} · Assisted Patient</p>
              <h1 className="text-[22px] font-bold text-[#101114]">{assistedPatient.fullName}</h1>
              <p className="text-[14px] text-[#727780]">
                Age {assistedPatient.age ?? 'N/A'} · {assistedPatient.address}
              </p>
            </div>
            <button
              onClick={() => setShowConsultWizard(true)}
              className="rounded-full bg-[#2457D6] text-white px-6 py-3 text-[14px] font-medium hover:bg-[#1E47B0] cursor-pointer"
            >
              Consult a Doctor for Patient
            </button>
          </div>

          <MedicalReportsView patientId={assistedPatient.id} canUpload />
          <PrescriptionsView patientId={assistedPatient.id} />
        </div>
      ) : activeKey === 'home' ? (
        <div className="space-y-8">
          <div className="bg-white border border-[#E5E7EB] rounded-2xl p-6 md:p-8 flex flex-wrap items-center justify-between gap-6">
            <div>
              <h1 className="text-[26px] font-bold tracking-[-0.03em] text-[#101114]">
                Welcome, {auth.user?.fullName}
              </h1>
              <p className="text-[14px] text-[#727780] mt-1">
                {hw?.village}, {hw?.district}, {hw?.state} · Status:{' '}
                <strong className="text-[#101114]">
                  {hw?.verificationStatus === 'verified' ? 'Verified' : 'Pending Review'}
                </strong>
              </p>
            </div>
            <button
              onClick={() => setActiveKey('register')}
              className="inline-flex items-center gap-2 rounded-full bg-[#101114] text-white px-6 py-3 text-[14px] font-medium hover:bg-[#15604A] cursor-pointer"
            >
              <UserPlus className="w-4 h-4" /> Register New Patient
            </button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            {[
              { label: 'Registered Patients', value: patients.length },
              { label: 'Pending Requests', value: pendingCount },
              { label: "Today's Appointments", value: todayCount },
              { label: 'Completed', value: completedCount },
              { label: 'Upcoming Follow-ups', value: followUps.filter((f) => !f.completed).length },
            ].map((s) => (
              <div key={s.label} className="bg-white border border-[#E5E7EB] rounded-xl p-5">
                <p className="text-[12px] text-[#727780] font-medium">{s.label}</p>
                <p className="text-[26px] font-bold font-mono tabular-nums text-[#101114] mt-1">{s.value}</p>
              </div>
            ))}
          </div>

          <section className="bg-white border border-[#E5E7EB] rounded-xl p-6 space-y-4">
            <h2 className="text-[16px] font-bold text-[#101114]">Open Existing Assisted Patient</h2>
            <form onSubmit={handleVerifyPatient} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-[12px] font-medium text-[#727780] mb-1">Patient ID (e.g., AR-10001)</label>
                <input
                  required
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value)}
                  placeholder="AR-10001"
                  className="w-full rounded-lg border border-[#D1D5DB] px-3 py-2 text-[14px] font-mono"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-[#727780] mb-1">Patient Full Name</label>
                <input
                  required
                  value={verifyName}
                  onChange={(e) => setVerifyName(e.target.value)}
                  placeholder="Enter exact name"
                  className="w-full rounded-lg border border-[#D1D5DB] px-3 py-2 text-[14px]"
                />
              </div>
              <button type="submit" className="rounded-full bg-[#2457D6] text-white px-5 py-2.5 text-[13px] font-medium hover:bg-[#1E47B0] cursor-pointer">
                Verify & Open Dashboard
              </button>
            </form>
          </section>
        </div>
      ) : activeKey === 'register' ? (
        <div className="max-w-2xl space-y-6">
          <div>
            <h1 className="text-[24px] font-bold tracking-[-0.025em] text-[#101114]">Register New Rural Patient</h1>
            <p className="text-[14px] text-[#727780]">
              No personal mobile number, email, or OTP is required for ASHA-assisted patients.
            </p>
          </div>

          {createdPatient && (
            <div className="bg-[#E3F5EF] border border-[#A7F3D0] rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-2 text-[#065F46] font-bold">
                <CheckCircle2 className="w-5 h-5" /> Patient Registered Successfully
              </div>
              <div>
                <p className="text-[12px] text-[#065F46]">Unique Patient ID</p>
                <p className="text-[32px] font-bold font-mono tracking-tight text-[#101114]">
                  {createdPatient.patientCode}
                </p>
                <p className="text-[14px] text-[#101114]">{createdPatient.fullName}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => {
                    navigator.clipboard?.writeText(createdPatient.patientCode);
                    notify('Patient ID copied.', 'success');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white border border-[#A7F3D0] px-4 py-2 text-[13px] font-medium cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy ID
                </button>
                <button
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white border border-[#A7F3D0] px-4 py-2 text-[13px] font-medium cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Print Card
                </button>
                <button
                  onClick={() => {
                    setAssistedPatient(createdPatient);
                    setActiveKey('patients');
                    setShowConsultWizard(true);
                  }}
                  className="rounded-full bg-[#101114] text-white px-5 py-2 text-[13px] font-medium cursor-pointer"
                >
                  Book Consultation Now
                </button>
              </div>
            </div>
          )}

          <form onSubmit={handleRegisterPatient} className="bg-white border border-[#E5E7EB] rounded-2xl p-6 space-y-4">
            <div>
              <label className="block text-[13px] font-medium mb-1">Patient Full Name *</label>
              <input
                required
                value={newPat.fullName}
                onChange={(e) => setNewPat({ ...newPat, fullName: e.target.value })}
                placeholder="Enter patient name"
                className="w-full rounded-lg border border-[#D1D5DB] px-3.5 py-2.5 text-[14px]"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[13px] font-medium mb-1">Age *</label>
                <input
                  required
                  type="number"
                  min={0}
                  max={125}
                  value={newPat.age}
                  onChange={(e) => setNewPat({ ...newPat, age: e.target.value })}
                  placeholder="42"
                  className="w-full rounded-lg border border-[#D1D5DB] px-3.5 py-2.5 text-[14px]"
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium mb-1">Gender (Optional)</label>
                <select
                  value={newPat.gender}
                  onChange={(e) => setNewPat({ ...newPat, gender: e.target.value })}
                  className="w-full rounded-lg border border-[#D1D5DB] px-3.5 py-2.5 text-[14px]"
                >
                  <option value="">Select</option>
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                  <option value="Other">Other</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-[13px] font-medium mb-1">Village / Full Address *</label>
              <input
                required
                value={newPat.address}
                onChange={(e) => setNewPat({ ...newPat, address: e.target.value })}
                placeholder="House No, Street, Village, Mandal"
                className="w-full rounded-lg border border-[#D1D5DB] px-3.5 py-2.5 text-[14px]"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[13px] font-medium mb-1">Emergency Contact (Optional)</label>
                <input
                  value={newPat.emergencyContact}
                  onChange={(e) => setNewPat({ ...newPat, emergencyContact: e.target.value })}
                  placeholder="Family member phone"
                  className="w-full rounded-lg border border-[#D1D5DB] px-3.5 py-2.5 text-[14px]"
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium mb-1">Mobile Number (Optional)</label>
                <input
                  value={newPat.mobile}
                  onChange={(e) => setNewPat({ ...newPat, mobile: e.target.value })}
                  placeholder="Leave blank if no phone"
                  className="w-full rounded-lg border border-[#D1D5DB] px-3.5 py-2.5 text-[14px]"
                />
              </div>
            </div>
            <button
              type="submit"
              className="rounded-full bg-[#101114] text-white px-6 py-3 text-[14px] font-medium hover:bg-[#15604A] cursor-pointer"
            >
              Register Patient & Generate ID
            </button>
          </form>
        </div>
      ) : activeKey === 'patients' ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h1 className="text-[24px] font-bold tracking-[-0.025em] text-[#101114]">My Registered Patients</h1>
            <button
              onClick={() => setActiveKey('register')}
              className="rounded-full bg-[#101114] text-white px-5 py-2.5 text-[13px] font-medium cursor-pointer"
            >
              Register New Patient
            </button>
          </div>
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-[#9AA0A6] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Search by Patient ID or Name..."
              className="w-full rounded-lg border border-[#E5E7EB] bg-white pl-10 pr-4 py-2 text-[14px]"
            />
          </div>
          {filteredPatients.length === 0 ? (
            <div className="bg-white border border-[#E5E7EB] rounded-xl p-12 text-center text-[#727780]">
              No assisted patients registered yet.
            </div>
          ) : (
            <div className="bg-white border border-[#E5E7EB] rounded-xl divide-y divide-[#E5E7EB]">
              {filteredPatients.map((p) => {
                const lastCon = consultations.find((c) => c.patientId === p.id);
                const nextFup = followUps.find((f) => f.patientId === p.id && !f.completed);
                return (
                  <div key={p.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1">
                      <p className="text-[12px] font-mono text-[#15803D] font-semibold">{p.patientCode}</p>
                      <p className="text-[15px] font-bold text-[#101114]">{p.fullName}</p>
                      <p className="text-[13px] text-[#727780]">
                        Age {p.age} · {p.address} · Last visit: {lastCon?.slotDate || p.lastConsultation || 'None'} · Next follow-up:{' '}
                        {nextFup?.dueDate || p.nextFollowUp || 'None'}
                      </p>
                    </div>
                    <button
                      onClick={() => {
                        setAssistedPatient(p);
                        setShowConsultWizard(false);
                      }}
                      className="rounded-full bg-[#2457D6] text-white px-4 py-2 text-[13px] font-medium hover:bg-[#1E47B0] cursor-pointer"
                    >
                      Open Patient Dashboard
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : activeKey === 'requests' || activeKey === 'upcoming' ? (
        <div className="space-y-6">
          <h1 className="text-[24px] font-bold text-[#101114]">
            {activeKey === 'upcoming' ? 'Upcoming Consultations' : 'Consultation Requests'}
          </h1>
          {consultations.filter((c) => (activeKey === 'upcoming' ? c.status === 'accepted' : true)).length === 0 ? (
            <div className="bg-white border border-[#E5E7EB] rounded-xl p-12 text-center text-[#727780]">
              No consultations in this view yet.
            </div>
          ) : (
            <div className="bg-white border border-[#E5E7EB] rounded-xl divide-y divide-[#E5E7EB]">
              {consultations
                .filter((c) => (activeKey === 'upcoming' ? c.status === 'accepted' : true))
                .map((c) => {
                  const fee = normalizeConsultationFee(c.consultationFee ?? 0);
                  const locked = needsConsultationPayment(c);
                  return (
                    <div key={c.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="text-[12px] font-mono text-[#15803D] font-semibold">{c.patientCode}</span>
                          <StatusText status={c.status} />
                          <PriorityText priority={c.priority} />
                          <PaymentStatusText status={c.paymentStatus} fee={fee} isSimulated={c.isSimulatedPayment} />
                        </div>
                        <p className="text-[15px] font-bold text-[#101114]">
                          {c.patientName} ({c.patientCode}) → {c.doctorName}
                        </p>
                        <p className="text-[13px] text-[#727780] font-mono tabular-nums">
                          {c.slotDate} at {formatSlotTime12h(c.slotTime)} · Consultation Fee: {formatInrFee(fee)}
                        </p>
                        {c.status === 'rejected' && (
                          <p className="text-[12px] text-[#4B5563]">Declined — no payment collected.</p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {c.status === 'accepted' && locked && (
                          <>
                            <button
                              onClick={() => setPayTarget(c)}
                              className="inline-flex items-center gap-1.5 rounded-full bg-[#101114] text-white px-4 py-2 text-[13px] font-semibold hover:bg-[#2457D6] cursor-pointer"
                            >
                              <CreditCard className="w-3.5 h-3.5" /> Pay ₹{fee} to Join Consultation
                            </button>
                            <span className="inline-flex items-center gap-1 text-[12px] text-[#727780]">
                              <Lock className="w-3.5 h-3.5" /> Locked until paid
                            </span>
                          </>
                        )}
                        {c.status === 'accepted' && !locked && (
                          <button
                            onClick={() => navigate(`/consultation/${c.id}`)}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#2457D6] text-white px-4 py-2 text-[13px] font-medium cursor-pointer"
                          >
                            <Video className="w-3.5 h-3.5" /> Join with Patient
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      ) : activeKey === 'reports' ? (
        <MedicalReportsView patientId={assistedPatient?.id} canUpload={Boolean(assistedPatient)} />
      ) : activeKey === 'prescriptions' ? (
        <PrescriptionsView patientId={assistedPatient?.id} />
      ) : activeKey === 'followups' ? (
        <div className="space-y-6">
          <h1 className="text-[24px] font-bold text-[#101114]">Follow-up Reminders</h1>
          {followUps.length === 0 ? (
            <div className="bg-white border border-[#E5E7EB] rounded-xl p-12 text-center text-[#727780]">
              No follow-up reminders scheduled yet.
            </div>
          ) : (
            <div className="bg-white border border-[#E5E7EB] rounded-xl divide-y divide-[#E5E7EB]">
              {followUps.map((f) => (
                <div key={f.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="text-[12px] font-mono text-[#6D28D9] font-semibold">
                      {f.patientCode} · Due {f.dueDate}
                    </p>
                    <p className="text-[15px] font-bold text-[#101114]">{f.patientName}</p>
                    <p className="text-[13px] text-[#727780]">Dr. {f.doctorName} · {f.reason}</p>
                  </div>
                  <button
                    onClick={() => {
                      const pat = patients.find((p) => p.id === f.patientId);
                      if (pat) {
                        setAssistedPatient(pat);
                        setActiveKey('patients');
                        setShowConsultWizard(true);
                      }
                    }}
                    className="rounded-full bg-[#101114] text-white px-4 py-2 text-[13px] font-medium cursor-pointer"
                  >
                    Consult Again
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : activeKey === 'notifications' ? (
        <NotificationsView />
      ) : (
        <div className="bg-white border border-[#E5E7EB] rounded-2xl p-6 max-w-xl space-y-3">
          <h1 className="text-[22px] font-bold text-[#101114]">Health Worker Profile</h1>
          <p className="text-[14px]"><strong>Name:</strong> {auth.user?.fullName}</p>
          <p className="text-[14px]"><strong>Worker ID:</strong> <span className="font-mono">{hw?.workerCode}</span></p>
          <p className="text-[14px]"><strong>Mobile:</strong> <span className="font-mono">{auth.user?.mobile}</span></p>
          <p className="text-[14px]"><strong>Region:</strong> {hw?.village}, {hw?.district}, {hw?.state}</p>
          <p className="text-[14px]"><strong>Verification:</strong> {hw?.verificationStatus}</p>
        </div>
      )}

      {payTarget && (
        <SimulatedPaymentModal
          consultation={payTarget}
          onClose={() => setPayTarget(null)}
          onComplete={(result) => {
            setPayTarget(null);
            loadData();
            if (result.outcome === 'success') {
              notify(`Simulated payment recorded for ${payTarget.patientName} (${payTarget.patientCode}). Video consultation unlocked!`, 'success');
            } else {
              notify('Simulated payment failed. You can retry anytime before joining.', 'warning');
            }
          }}
        />
      )}
    </DashboardShell>
  );
};
