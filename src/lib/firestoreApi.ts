import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  arrayUnion,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { computeFollowUpDate, sortConsultationQueue } from '../utils/triage';
import {
  buildAcceptedFeeNotificationBody,
  generateDailySlotTimes,
  getInitialPaymentFields,
  isVideoRoomUnlocked,
  normalizeConsultationFee,
  resolveDoctorFee,
} from '../utils/op';
import {
  filterOpenFutureSlots,
  isDoctorEligibleForListing,
  sortDoctorsForConsultation,
} from '../utils/doctors';

export type UserRole = 'patient' | 'health_worker' | 'doctor';

function requireFirebase() {
  if (!db || !auth?.currentUser) {
    throw new Error('Firebase session is required. Please sign in with Google.');
  }
  return { db, user: auth.currentUser, uid: auth.currentUser.uid };
}

function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${rand}`;
}

function makeCode(prefix: string, digits = 5): string {
  const min = Math.pow(10, digits - 1);
  const max = Math.pow(10, digits) - 1;
  const num = min + Math.floor(Math.random() * (max - min + 1));
  return `${prefix}-${num}`;
}

function clean<T extends Record<string, any>>(obj: T): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function clampStr(val: unknown, max: number, fallback = ''): string {
  const s = typeof val === 'string' ? val.trim() : fallback;
  return s.slice(0, max);
}

function toIso(value: any): any {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value && typeof value.toDate === 'function') return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(toIso);
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) out[k] = toIso(v);
    return out;
  }
  return value;
}

function normalizeDoc(id: string, data: Record<string, any> | undefined): any {
  if (!data) return null;
  return { id, ...toIso(data) };
}

async function writeAudit(
  actorId: string,
  actorRole: UserRole,
  action: string,
  resourceType?: string,
  resourceId?: string,
  summary?: string
) {
  if (!db) return;
  try {
    const logId = makeId('aud');
    await setDoc(
      doc(db, 'auditLogs', logId),
      clean({
        id: logId,
        actorId,
        actorRole,
        action: clampStr(action, 120),
        resourceType: resourceType ? clampStr(resourceType, 64) : undefined,
        resourceId: resourceId ? clampStr(resourceId, 128) : undefined,
        summary: summary ? clampStr(summary, 300) : undefined,
        createdAt: serverTimestamp(),
      })
    );
  } catch {
    // Non-blocking audit log write
  }
}

export interface FirebaseProfileBundle {
  user: any | null;
  patient: any | null;
  healthWorker: any | null;
  doctor: any | null;
}

/**
 * Fetch the authenticated Firebase user's profile bundle from Firestore.
 */
export async function fetchFirebaseProfileBundle(): Promise<FirebaseProfileBundle> {
  const { db, uid } = requireFirebase();
  const userPath = `users/${uid}`;
  let userData: any = null;
  try {
    const userSnap = await getDoc(doc(db, 'users', uid));
    if (!userSnap.exists()) {
      return { user: null, patient: null, healthWorker: null, doctor: null };
    }
    userData = normalizeDoc(userSnap.id, userSnap.data());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  let patient: any = null;
  let healthWorker: any = null;
  let doctor: any = null;

  if (userData.role === 'patient') {
    try {
      const snap = await getDoc(doc(db, 'patients', uid));
      if (snap.exists()) patient = normalizeDoc(snap.id, snap.data());
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `patients/${uid}`);
    }
  } else if (userData.role === 'health_worker') {
    try {
      const snap = await getDoc(doc(db, 'healthWorkers', uid));
      if (snap.exists()) healthWorker = normalizeDoc(snap.id, snap.data());
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `healthWorkers/${uid}`);
    }
  } else if (userData.role === 'doctor') {
    try {
      const snap = await getDoc(doc(db, 'doctors', uid));
      if (snap.exists()) doctor = normalizeDoc(snap.id, snap.data());
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `doctors/${uid}`);
    }
  }

  return { user: userData, patient, healthWorker, doctor };
}

/**
 * Atomically allocate a unique AR-XXXXX patient code via /counters/patientSeq
 * (starts at AR-10005 so it never collides with migrated AR-10001..AR-10004 records).
 */
async function allocatePatientCode(): Promise<string> {
  const { db } = requireFirebase();
  const counterRef = doc(db, 'counters', 'patientSeq');
  try {
    const seq = await runTransaction(db, async (tx) => {
      const snap = await tx.get(counterRef);
      if (!snap.exists()) {
        tx.set(counterRef, { value: 10005, updatedAt: serverTimestamp() });
        return 10005;
      }
      const next = Number(snap.data().value || 10004) + 1;
      tx.update(counterRef, { value: next, updatedAt: serverTimestamp() });
      return next;
    });
    return `AR-${seq}`;
  } catch {
    // Fallback to collision-checked random 6-digit code if counter doc is contended
    return makeCode('AR', 6);
  }
}

/**
 * Upgrade an anonymous Demo OTP user's Firestore profile after linking Google Auth.
 */
export async function upgradeLinkedDemoProfileInFirestore(email?: string): Promise<void> {
  const { db, uid } = requireFirebase();
  try {
    await updateDoc(
      doc(db, 'users', uid),
      clean({
        email: email ? clampStr(email, 160) : undefined,
        authProvider: 'google',
        isDemo: false,
        updatedAt: serverTimestamp(),
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

/**
 * Register a brand-new Firebase-authenticated user (Google or isolated Demo Anonymous)
 * with their selected Aarogya role in Cloud Firestore.
 */
export async function registerFirebaseUserProfile(input: {
  role: UserRole;
  authProvider?: 'google' | 'demo_anonymous';
  isDemo?: boolean;
  fullName?: string;
  mobile?: string;
  email?: string;
  workerCode?: string;
  village?: string;
  district?: string;
  state?: string;
  registrationNumber?: string;
  medicalCouncil?: string;
  specialization?: string;
  qualifications?: string;
  experienceYears?: number;
  hospitalName?: string;
  hospitalAddress?: string;
  hospitalType?: 'Government' | 'Private';
  city?: string;
  pincode?: string;
  latitude?: number;
  longitude?: number;
  consultationFee?: number;
  languages?: string[];
}): Promise<FirebaseProfileBundle> {
  const { db, user, uid } = requireFirebase();

  const existing = await fetchFirebaseProfileBundle();
  if (existing.user) {
    return existing;
  }

  const isAnon = Boolean(user.isAnonymous) || input.authProvider === 'demo_anonymous';
  const authProvider = isAnon ? 'demo_anonymous' : 'google';
  const fullName = clampStr(input.fullName || user.displayName || 'Aarogya User', 120, 'Aarogya User');
  const mobile = clampStr((input.mobile || '').replace(/\D/g, '').slice(-10), 15, '');
  const email = clampStr(input.email || user.email || '', 160, '');
  const patientCode = input.role === 'patient' ? await allocatePatientCode() : '';

  const batch = writeBatch(db);
  batch.set(
    doc(db, 'users', uid),
    clean({
      id: uid,
      role: input.role,
      fullName: fullName.length >= 2 ? fullName : 'Aarogya User',
      mobile,
      email: email || undefined,
      authProvider,
      isDemo: isAnon ? true : Boolean(input.isDemo),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  if (input.role === 'patient') {
    batch.set(
      doc(db, 'patients', uid),
      clean({
        id: uid,
        patientCode,
        ownerUid: uid,
        fullName: fullName.length >= 2 ? fullName : 'Aarogya Patient',
        mobile: mobile || undefined,
        email: email || undefined,
        assisted: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  } else if (input.role === 'health_worker') {
    batch.set(
      doc(db, 'healthWorkers', uid),
      clean({
        id: uid,
        workerCode: clampStr(input.workerCode || makeCode('ASHA', 4), 40),
        fullName: fullName.length >= 2 ? fullName : 'ASHA Worker',
        village: clampStr(input.village || 'Village PHC', 120),
        district: clampStr(input.district || 'District', 120),
        state: clampStr(input.state || 'Andhra Pradesh', 120),
        verificationStatus: 'pending_review',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  } else if (input.role === 'doctor') {
    const hospitalName = clampStr(input.hospitalName || 'Primary Health Centre', 160);
    batch.set(
      doc(db, 'doctors', uid),
      clean({
        id: uid,
        fullName: fullName.length >= 2 ? fullName : 'Dr. Aarogya',
        registrationNumber: clampStr(input.registrationNumber || makeCode('MC', 5), 64),
        medicalCouncil: clampStr(input.medicalCouncil || 'State Medical Council', 120),
        specialization: clampStr(input.specialization || 'General Medicine', 80),
        qualifications: clampStr(input.qualifications || 'MBBS', 160),
        experienceYears: Number.isFinite(Number(input.experienceYears))
          ? Math.max(0, Math.min(70, Number(input.experienceYears)))
          : 1,
        hospitalName,
        city: input.city ? clampStr(input.city, 80) : undefined,
        district: input.district ? clampStr(input.district, 80) : undefined,
        state: input.state ? clampStr(input.state, 80) : undefined,
        consultationFee: normalizeConsultationFee(input.consultationFee ?? 0),
        languages: (input.languages?.length ? input.languages : ['Telugu', 'English']).slice(0, 10),
        verificationStatus: 'pending_review',
        available: true,
        listed: true,
        isSample: false,
        consultationDurationMin: 15,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    batch.set(doc(db, 'doctorAvailability', uid), {
      doctorId: uid,
      workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      startTime: '09:00',
      endTime: '17:00',
      breakStart: '13:00',
      breakEnd: '14:00',
      slotDurationMin: 15,
      timezone: 'Asia/Kolkata',
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }

  await writeAudit(uid, input.role, 'REGISTER_FIREBASE', 'user', uid, `Registered ${input.role}`);
  return fetchFirebaseProfileBundle();
}

const CHUNK_SIZE = 400_000; // Well below Firestore 1 MB document cap

/**
 * Store uploaded medical report metadata AND bounded base64 content chunks in Cloud Firestore
 * so patients, assigned ASHA workers, and treating doctors (via doctorIds) can access files
 * strictly under Firestore Security Rules without paid Storage or Admin SDK.
 */
export async function uploadReportToFirestore(input: {
  patientId: string;
  patientCode?: string;
  ownerUid?: string;
  workerId?: string;
  name: string;
  category: string;
  mimeType: string;
  dataBase64: string;
  consultationId?: string;
  source?: 'uploaded' | 'external_prescription';
}): Promise<any> {
  const { db, uid } = requireFirebase();
  const reportId = makeId('rep');
  const reportCode = makeCode('REP', 5);

  const bundle = await fetchFirebaseProfileBundle();
  const role: UserRole = bundle.user?.role || 'patient';
  let ownerUid = input.ownerUid;
  let workerId = input.workerId;
  let patientCode = input.patientCode;

  if (!ownerUid || !patientCode) {
    try {
      const pSnap = await getDoc(doc(db, 'patients', input.patientId));
      if (pSnap.exists()) {
        const pData = pSnap.data();
        ownerUid = ownerUid || pData.ownerUid;
        workerId = workerId || pData.assignedWorkerId;
        patientCode = patientCode || pData.patientCode;
      }
    } catch {
      // handled by rules if unauthorized
    }
  }
  ownerUid = ownerUid || uid;
  if (role === 'health_worker' && !workerId) workerId = uid;

  const base64Body = input.dataBase64.includes(',')
    ? input.dataBase64.split(',')[1]
    : input.dataBase64;
  if (base64Body.length > 4_800_000) {
    throw new Error('File exceeds the 3.5 MB Firestore Starter Tier limit. Please upload a smaller PDF or image.');
  }
  const approxBytes = Math.floor((base64Body.length * 3) / 4);

  const chunks: string[] = [];
  for (let i = 0; i < base64Body.length; i += CHUNK_SIZE) {
    chunks.push(base64Body.slice(i, i + CHUNK_SIZE));
  }
  if (chunks.length === 0 || chunks.length > 15) {
    throw new Error('Invalid or oversized file content.');
  }

  const reportDoc = clean({
    id: reportId,
    reportCode,
    patientId: clampStr(input.patientId, 128),
    patientCode: patientCode ? clampStr(patientCode, 20) : undefined,
    ownerUid,
    workerId: workerId || undefined,
    doctorIds: [],
    name: clampStr(input.name, 200),
    category: clampStr(input.category, 64),
    mimeType: clampStr(input.mimeType, 80),
    sizeBytes: approxBytes,
    storageKey: `fs:${chunks.length}`,
    uploadedById: uid,
    uploadedByRole: role,
    consultationId: input.consultationId || undefined,
    source: input.source === 'external_prescription' ? 'external_prescription' : 'uploaded',
    createdAt: serverTimestamp(),
  });

  const batch = writeBatch(db);
  batch.set(doc(db, 'medicalReports', reportId), reportDoc);
  chunks.forEach((data, idx) => {
    batch.set(doc(db, 'medicalReports', reportId, 'chunks', `chunk_${idx}`), {
      index: idx,
      data,
      createdAt: serverTimestamp(),
    });
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `medicalReports/${reportId}`);
  }

  return {
    ...reportDoc,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Reassemble a medical report stored as Firestore chunks (authorized by Firestore rules).
 */
export async function downloadReportFromFirestore(reportId: string, mimeType: string): Promise<Blob> {
  const { db } = requireFirebase();
  let snap;
  try {
    snap = await getDocs(collection(db, 'medicalReports', reportId, 'chunks'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `medicalReports/${reportId}/chunks`);
  }
  if (snap.empty) {
    throw new Error('Report content not found in Firestore.');
  }
  const ordered = snap.docs
    .map((d) => d.data() as { index: number; data: string })
    .sort((a, b) => a.index - b.index);
  const fullBase64 = ordered.map((c) => c.data).join('');
  const binary = atob(fullBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

/**
 * Persist medical report metadata in Firestore after the server stores the private binary file.
 */
export async function syncReportMetadataToFirestore(
  report: any,
  patientOwnerUid?: string,
  workerId?: string
): Promise<any> {
  const { db, uid } = requireFirebase();
  const reportId = report.id || makeId('rep');
  let resolvedRole: UserRole = report.uploadedByRole || 'patient';
  let resolvedWorkerId = workerId;
  try {
    const bundle = await fetchFirebaseProfileBundle();
    if (bundle.user?.role) {
      resolvedRole = bundle.user.role;
      if (resolvedRole === 'health_worker' && !resolvedWorkerId) {
        resolvedWorkerId = uid;
      }
    }
  } catch {
    // keep defaults
  }
  const ownerUid = patientOwnerUid || uid;
  const payload = clean({
    id: reportId,
    reportCode: clampStr(report.reportCode || makeCode('REP', 5), 32),
    patientId: clampStr(report.patientId, 128),
    patientCode: report.patientCode ? clampStr(report.patientCode, 20) : undefined,
    ownerUid,
    workerId: resolvedWorkerId || undefined,
    doctorIds: [],
    name: clampStr(report.name, 200),
    category: clampStr(report.category, 64),
    mimeType: clampStr(report.mimeType, 80),
    sizeBytes: typeof report.sizeBytes === 'number' ? report.sizeBytes : undefined,
    storageKey: report.storageKey ? clampStr(report.storageKey, 128) : undefined,
    uploadedById: uid,
    uploadedByRole: resolvedRole,
    consultationId: report.consultationId || undefined,
    source: report.source === 'external_prescription' ? 'external_prescription' : 'uploaded',
    createdAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'medicalReports', reportId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `medicalReports/${reportId}`);
  }
  return { ...report, id: reportId, ownerUid, workerId: resolvedWorkerId };
}

/**
 * Ensure an authenticated Firestore WebRTC signaling room exists in /videoRooms
 * for an accepted consultation.
 */
export async function ensureFirestoreRoom(consultation: any): Promise<string> {
  const { db } = requireFirebase();
  const roomId = consultation.roomId || `room_${consultation.id}`;
  const roomRef = doc(db, 'videoRooms', roomId);
  let exists = false;
  try {
    const snap = await getDoc(roomRef);
    exists = snap.exists();
  } catch {
    // Firestore rules reject get() when resource doesn't exist yet; attempt create below
    exists = false;
  }
  if (!exists) {
    try {
      await setDoc(
        roomRef,
        clean({
          id: roomId,
          consultationId: consultation.id,
          ownerUid: consultation.ownerUid,
          workerId: consultation.workerId || undefined,
          doctorId: consultation.doctorId,
          status: 'ready',
          patientOnline: false,
          doctorOnline: false,
          workerOnline: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    } catch {
      // Room may already exist or user lacks permission; listener surfaces final error
    }
  }
  return roomId;
}

/**
 * In-app follow-up reminder sweep for Firebase Starter Tier (no background Cloud Functions needed).
 * Emits due notifications with patient name and patient ID when the dashboard is open.
 */
export async function sweepDueFirestoreFollowUps(uid: string, role: UserRole): Promise<number> {
  if (!db) return 0;
  const today = new Date().toISOString().slice(0, 10);
  try {
    const snap = await getDocs(getQueryForRole('followUpReminders', role, uid, 50));
    const due = snap.docs.filter((d) => {
      const f = d.data();
      return !f.notified && !f.completed && typeof f.dueDate === 'string' && f.dueDate <= today;
    });
    if (due.length === 0) return 0;
    const batch = writeBatch(db);
    let emitted = 0;
    for (const d of due) {
      const f = d.data();
      batch.update(d.ref, { notified: true, updatedAt: serverTimestamp() });
      const nid = makeId('ntf');
      batch.set(
        doc(db, 'notifications', nid),
        clean({
          id: nid,
          recipientId: uid,
          senderUid: uid,
          type: 'follow_up',
          title: `Follow-up Due: ${f.patientName || 'Patient'}`,
          body: `Patient Name: ${f.patientName || 'Patient'} · Patient ID: ${f.patientCode || ''} · Dr. ${f.doctorName || 'Doctor'} recommended a follow-up on ${f.dueDate}.`,
          patientName: f.patientName ? clampStr(f.patientName, 120) : undefined,
          patientCode: f.patientCode ? clampStr(f.patientCode, 20) : undefined,
          consultationId: f.consultationId || undefined,
          link: role === 'health_worker' ? `/health-worker/patient/${f.patientId}` : '/patient/consult',
          read: false,
          createdAt: serverTimestamp(),
        })
      );
      emitted += 1;
    }
    await batch.commit();
    return emitted;
  } catch {
    return 0;
  }
}

function getQueryForRole(collectionName: string, role: UserRole, uid: string, maxItems = 50) {
  if (!db) throw new Error('Firestore not initialized');
  const col = collection(db, collectionName);
  if (role === 'patient') {
    return query(col, where('ownerUid', '==', uid), limit(maxItems));
  }
  if (role === 'health_worker') {
    return query(col, where('workerId', '==', uid), limit(maxItems));
  }
  return query(col, where('doctorId', '==', uid), limit(maxItems));
}

function sortDescByCreated(list: any[]): any[] {
  return [...list].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

function parseJsonBody(options?: RequestInit): any {
  if (!options?.body || typeof options.body !== 'string') return {};
  try {
    return JSON.parse(options.body);
  } catch {
    return {};
  }
}

/**
 * Intercepts Aarogya REST paths and executes them directly against Cloud Firestore
 * when a Firebase user session is active. Returns `null` for server-only endpoints
 * (Gemini AI inference & private binary file upload/download).
 */
export async function dispatchFirestoreApi<T = any>(
  rawUrl: string,
  options: RequestInit = {}
): Promise<T | null> {
  if (!db || !auth?.currentUser) return null;

  const url = new URL(rawUrl, window.location.origin);
  const path = url.pathname;
  const method = (options.method || 'GET').toUpperCase();

  // Keep server-side AI inference and private file binary storage on Express
  if (
    path.startsWith('/api/ai/') ||
    path === '/api/reports/upload' ||
    /^\/api\/reports\/[^/]+\/download$/.test(path) ||
    path.startsWith('/api/auth/send-otp') ||
    path.startsWith('/api/auth/verify-otp') ||
    path === '/api/health'
  ) {
    return null;
  }

  const uid = auth.currentUser.uid;
  const body = parseJsonBody(options);

  // ---- AUTH ME & LOGOUT ----
  if (path === '/api/auth/me' && method === 'GET') {
    const bundle = await fetchFirebaseProfileBundle();
    const token = await auth.currentUser.getIdToken();
    return { ok: true, token, ...bundle } as T;
  }
  if (path === '/api/auth/logout' && method === 'POST') {
    return { ok: true } as T;
  }

  // Resolve role bundle for authorization scoping
  const bundle = await fetchFirebaseProfileBundle();
  if (!bundle.user) {
    throw new Error('Account profile not found in Firestore. Please complete registration.');
  }
  const role: UserRole = bundle.user.role;

  // ---- PROFILE UPDATE ----
  if (path === '/api/profile' && method === 'PATCH') {
    const batch = writeBatch(db);
    const fullName = clampStr(body.fullName || bundle.user.fullName, 120);
    const email = body.email !== undefined ? clampStr(body.email, 160) : bundle.user.email;
    const mobile = body.mobile !== undefined ? clampStr(body.mobile, 15) : bundle.user.mobile;

    batch.update(
      doc(db, 'users', uid),
      clean({
        fullName,
        email: email || '',
        mobile: mobile || '',
        updatedAt: serverTimestamp(),
      })
    );

    if (role === 'patient' && bundle.patient) {
      batch.update(
        doc(db, 'patients', bundle.patient.id),
        clean({
          fullName,
          email: email || '',
          mobile: mobile || '',
          age: body.age !== undefined && body.age !== '' ? Number(body.age) : undefined,
          gender: body.gender !== undefined ? clampStr(body.gender, 24) : undefined,
          address: body.address !== undefined ? clampStr(body.address, 300) : undefined,
          emergencyContact:
            body.emergencyContact !== undefined ? clampStr(body.emergencyContact, 40) : undefined,
          updatedAt: serverTimestamp(),
        })
      );
    }

    if (role === 'doctor' && bundle.doctor) {
      const nextHospName = body.hospitalName !== undefined ? clampStr(body.hospitalName, 160) : bundle.doctor.hospitalName;
      const nextFee =
        body.consultationFee !== undefined && body.consultationFee !== ''
          ? normalizeConsultationFee(body.consultationFee)
          : undefined;
      if (body.consultationFee !== undefined && body.consultationFee !== '') {
        const parsedFee = Number(body.consultationFee);
        if (!Number.isFinite(parsedFee) || parsedFee < 0 || parsedFee > 100000) {
          throw new Error('Consultation fee must be a valid amount between ₹0 and ₹1,00,000.');
        }
      }
      const docPatch = clean({
        fullName,
        hospitalName: nextHospName || 'Primary Health Centre',
        consultationFee: nextFee,
        qualifications: body.qualifications !== undefined ? clampStr(body.qualifications, 160) : undefined,
        available: typeof body.available === 'boolean' ? body.available : undefined,
        languages: Array.isArray(body.languages) ? body.languages.slice(0, 10) : undefined,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'doctors', bundle.doctor.id), docPatch);
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
    }
    return { ok: true } as T;
  }

  // ---- SAMPLE DOCTORS (EXPLICIT OPT-IN) ----
  if (path === '/api/dev/load-sample-data' && method === 'POST') {
    const sampleDocs = [
      {
        id: 'sample_doc_kavitha',
        fullName: 'Dr. Kavitha Reddy (Sample)',
        registrationNumber: 'SAMPLE-APMC-101',
        medicalCouncil: 'Andhra Pradesh Medical Council',
        specialization: 'General Medicine',
        qualifications: 'MBBS, MD',
        experienceYears: 11,
        hospitalName: 'Guntur Rural Tele-Clinic',
        consultationFee: 0,
        languages: ['Telugu', 'English'],
        verificationStatus: 'verified',
        available: true,
        listed: true,
        isSample: true,
        consultationDurationMin: 15,
      },
      {
        id: 'sample_doc_ravi',
        fullName: 'Dr. Ravi Kumar (Sample)',
        registrationNumber: 'SAMPLE-TSMC-204',
        medicalCouncil: 'Telangana State Medical Council',
        specialization: 'Pediatrics',
        qualifications: 'MBBS, DCH',
        experienceYears: 8,
        hospitalName: 'Warangal Child Care Centre',
        consultationFee: 150,
        languages: ['Telugu', 'English', 'Hindi'],
        verificationStatus: 'verified',
        available: true,
        listed: true,
        isSample: true,
        consultationDurationMin: 15,
      },
      {
        id: 'sample_doc_ananya',
        fullName: 'Dr. Ananya Rao (Sample)',
        registrationNumber: 'SAMPLE-APMC-309',
        medicalCouncil: 'Andhra Pradesh Medical Council',
        specialization: 'Cardiology',
        qualifications: 'MBBS, DM (Cardiology)',
        experienceYears: 14,
        hospitalName: 'Vijayawada Heart Institute',
        consultationFee: 300,
        languages: ['Telugu', 'English'],
        verificationStatus: 'verified',
        available: true,
        listed: true,
        isSample: true,
        consultationDurationMin: 15,
      },
    ];

    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    let createdCount = 0;

    for (const d of sampleDocs) {
      try {
        const ref = doc(db, 'doctors', d.id);
        const snap = await getDoc(ref);
        if (!snap.exists()) {
          await setDoc(ref, { ...d, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
          createdCount += 1;
        }
        const slotTimes = ['10:00', '11:30'];
        for (let i = 0; i < slotTimes.length; i++) {
          const slotId = `sample_slot_${d.id.replace('sample_doc_', '')}_${i + 1}`;
          const slotRef = doc(db, 'appointmentSlots', slotId);
          const sSnap = await getDoc(slotRef);
          if (!sSnap.exists()) {
            await setDoc(slotRef, {
              id: slotId,
              doctorId: d.id,
              date: tomorrow,
              time: slotTimes[i],
              durationMin: 15,
              booked: false,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `doctors/${d.id}`);
      }
    }
    return {
      ok: true,
      message: createdCount > 0 ? `Loaded ${createdCount} sample doctors in Firestore.` : 'Sample doctors are already available.',
    } as T;
  }

  // ---- DOCTORS DIRECTORY ----
  if (path === '/api/doctors' && method === 'GET') {
    const specialty = (url.searchParams.get('specialty') || '').toLowerCase();
    try {
      const [docsSnap, slotsSnap] = await Promise.all([
        getDocs(query(collection(db, 'doctors'), where('listed', '==', true), limit(50))),
        getDocs(query(collection(db, 'appointmentSlots'), where('booked', '==', false), limit(200))),
      ]);
      const allOpenSlots = slotsSnap.docs.map((s) => normalizeDoc(s.id, s.data()));

      const mapped = docsSnap.docs
        .map((d) => normalizeDoc(d.id, d.data()))
        .filter((docItem) => isDoctorEligibleForListing(docItem))
        .map((docItem) => {
          const openSlots = filterOpenFutureSlots(allOpenSlots, docItem.id);
          return {
            ...docItem,
            listed: docItem.listed !== false,
            consultationFee: resolveDoctorFee(docItem),
            currency: 'INR',
            availableSlots: openSlots,
          };
        });

      const list = sortDoctorsForConsultation(mapped, specialty);
      return { ok: true, doctors: list } as T;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'doctors');
    }
  }

  // ---- DOCTOR AVAILABILITY & SLOTS ----
  if (path === '/api/doctor/availability' && method === 'GET') {
    if (role !== 'doctor') throw new Error('Doctor access required.');
    try {
      const [availSnap, slotsSnap] = await Promise.all([
        getDoc(doc(db, 'doctorAvailability', uid)),
        getDocs(query(collection(db, 'appointmentSlots'), where('doctorId', '==', uid), limit(100))),
      ]);
      const slots = slotsSnap.docs
        .map((s) => normalizeDoc(s.id, s.data()))
        .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
      return {
        ok: true,
        available: Boolean(bundle.doctor?.available ?? true),
        availability: availSnap.exists() ? normalizeDoc(availSnap.id, availSnap.data()) : null,
        slots,
      } as T;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'appointmentSlots');
    }
  }

  if (path === '/api/doctor/availability' && method === 'PUT') {
    if (role !== 'doctor') throw new Error('Doctor access required.');
    const durationMin = Math.max(10, Math.min(60, Number(body.slotDurationMin) || 15));
    const batch = writeBatch(db);
    if (typeof body.available === 'boolean') {
      batch.update(doc(db, 'doctors', uid), {
        available: body.available,
        consultationDurationMin: durationMin,
        updatedAt: serverTimestamp(),
      });
    }
    batch.set(
      doc(db, 'doctorAvailability', uid),
      {
        doctorId: uid,
        workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
        startTime: clampStr(body.startTime || '09:00', 10),
        endTime: clampStr(body.endTime || '17:00', 10),
        breakStart: clampStr(body.breakStart || '13:00', 10),
        breakEnd: clampStr(body.breakEnd || '14:00', 10),
        slotDurationMin: durationMin,
        timezone: 'Asia/Kolkata',
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `doctorAvailability/${uid}`);
    }
    return { ok: true } as T;
  }

  if (path === '/api/doctor/slots' && method === 'POST') {
    if (role !== 'doctor') throw new Error('Doctor access required.');
    const date = clampStr(body.date, 10);
    const time = clampStr(body.time, 5);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
      throw new Error('Provide a valid date (YYYY-MM-DD) and time (HH:mm).');
    }
    // Deterministic slot ID mathematically prevents duplicate (doctorId, date, time) slots
    const safeDocPrefix = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20);
    const slotId = `slot_${safeDocPrefix}_${date.replace(/-/g, '')}_${time.replace(':', '')}`;
    const slotData = {
      id: slotId,
      doctorId: uid,
      date,
      time,
      durationMin: Math.max(10, Math.min(60, Number(body.durationMin) || 15)),
      booked: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const fdb = db;
    try {
      await runTransaction(fdb, async (tx) => {
        const ref = doc(fdb, 'appointmentSlots', slotId);
        const snap = await tx.get(ref);
        if (snap.exists()) {
          throw new Error('A slot already exists for this exact date and time.');
        }
        tx.set(ref, slotData);
      });
    } catch (error) {
      if (error instanceof Error && error.message.includes('already exists')) throw error;
      handleFirestoreError(error, OperationType.CREATE, `appointmentSlots/${slotId}`);
    }
    return { ok: true, slot: { ...slotData, createdAt: new Date().toISOString() } } as T;
  }

  const slotDelMatch = path.match(/^\/api\/doctor\/slots\/([^/]+)$/);
  if (slotDelMatch && method === 'DELETE') {
    const slotId = decodeURIComponent(slotDelMatch[1]);
    try {
      await deleteDoc(doc(db, 'appointmentSlots', slotId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `appointmentSlots/${slotId}`);
    }
    return { ok: true } as T;
  }

  if (path === '/api/doctor/slots/generate' && method === 'POST') {
    if (role !== 'doctor') throw new Error('Doctor access required.');
    const date = clampStr(body.date, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Provide a valid date (YYYY-MM-DD).');
    const durationMin = Math.max(10, Math.min(60, Number(body.durationMin) || bundle.doctor?.opConsultationDurationMin || 15));
    const maxSlots = Math.max(1, Math.min(60, Number(body.maxSlots) || bundle.doctor?.maxDailyOpAppointments || 25));
    const times = generateDailySlotTimes({
      startTime: clampStr(body.startTime || '09:00', 5),
      endTime: clampStr(body.endTime || '17:00', 5),
      breakStart: body.breakStart ? clampStr(body.breakStart, 5) : '13:00',
      breakEnd: body.breakEnd ? clampStr(body.breakEnd, 5) : '14:00',
      durationMin,
      maxSlots,
    });
    const safeDocPrefix = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20);
    const created: any[] = [];
    for (const time of times) {
      const slotId = `slot_${safeDocPrefix}_${date.replace(/-/g, '')}_${time.replace(':', '')}`;
      const ref = doc(db, 'appointmentSlots', slotId);
      const snap = await getDoc(ref);
      if (snap.exists()) continue;
      const slotData = {
        id: slotId,
        doctorId: uid,
        date,
        time,
        durationMin,
        booked: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, slotData);
      created.push({ ...slotData, createdAt: new Date().toISOString() });
    }
    return { ok: true, createdCount: created.length, slots: created } as T;
  }

  // ---- ASHA HEALTH WORKER PATIENTS ----
  if (path === '/api/worker/patients' && method === 'GET') {
    if (role !== 'health_worker') throw new Error('Health worker access required.');
    try {
      const snap = await getDocs(
        query(collection(db, 'patients'), where('assignedWorkerId', '==', uid), limit(100))
      );
      const list = sortDescByCreated(snap.docs.map((d) => normalizeDoc(d.id, d.data())));
      return { ok: true, patients: list } as T;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'patients');
    }
  }

  if (path === '/api/worker/patients' && method === 'POST') {
    if (role !== 'health_worker') throw new Error('Health worker access required.');
    const patientId = makeId('pat');
    const patientCode = await allocatePatientCode();
    const assignmentId = makeId('asn');
    const fullName = clampStr(body.fullName, 120);
    if (fullName.length < 2) throw new Error('Patient name is required.');
    const payload = clean({
      id: patientId,
      patientCode,
      ownerUid: uid, // Worker manages phoneless assisted patient record securely
      assignedWorkerId: uid,
      fullName,
      age: Number.isFinite(Number(body.age)) ? Math.max(0, Math.min(125, Number(body.age))) : undefined,
      address: clampStr(body.address, 300),
      gender: body.gender ? clampStr(body.gender, 24) : undefined,
      emergencyContact: body.emergencyContact ? clampStr(body.emergencyContact, 40) : undefined,
      mobile: body.mobile ? clampStr(body.mobile, 15) : undefined,
      assisted: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const assignmentPayload = clean({
      id: assignmentId,
      workerId: uid,
      patientId,
      ownerUid: uid,
      patientCode,
      patientName: fullName,
      active: true,
      assignedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'patients', patientId), payload);
      batch.set(doc(db, 'patientAssignments', assignmentId), assignmentPayload);
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `patients/${patientId}`);
    }
    await writeAudit(uid, role, 'REGISTER_ASSISTED_PATIENT', 'patient', patientId, patientCode);
    return {
      ok: true,
      patient: { ...payload, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
    } as T;
  }

  if (path === '/api/worker/patients/verify' && method === 'POST') {
    if (role !== 'health_worker') throw new Error('Health worker access required.');
    const code = clampStr(body.patientCode, 20).toLowerCase();
    const name = clampStr(body.fullName, 120).toLowerCase();
    try {
      const snap = await getDocs(
        query(collection(db, 'patients'), where('assignedWorkerId', '==', uid), limit(100))
      );
      const match = snap.docs
        .map((d) => normalizeDoc(d.id, d.data()))
        .find((p) => p.patientCode.toLowerCase() === code && p.fullName.toLowerCase() === name);
      if (!match) {
        throw new Error('No matching patient found under your ASHA account.');
      }
      return { ok: true, patient: match } as T;
    } catch (error) {
      if (error instanceof Error && error.message.includes('No matching patient')) throw error;
      handleFirestoreError(error, OperationType.LIST, 'patients');
    }
  }

  // ---- CONSULTATIONS ----
  if (path === '/api/consultations' && method === 'POST') {
    if (role !== 'patient' && role !== 'health_worker') {
      throw new Error('Only patients or ASHA workers can submit consultations.');
    }
    const patientSnap = await getDoc(doc(db, 'patients', String(body.patientId)));
    if (!patientSnap.exists()) throw new Error('Patient record not found.');
    const patient = normalizeDoc(patientSnap.id, patientSnap.data());
    if (patient.ownerUid !== uid && patient.assignedWorkerId !== uid) {
      throw new Error('You are not authorized to book a consultation for this patient.');
    }

    const doctorSnap = await getDoc(doc(db, 'doctors', String(body.doctorId)));
    if (!doctorSnap.exists()) throw new Error('Selected doctor not found.');
    const doctor = normalizeDoc(doctorSnap.id, doctorSnap.data());

    const consultationId = makeId('con');
    const consultationCode = makeCode('CON', 5);
    const attachedReportIds: string[] = Array.isArray(body.attachedReportIds)
      ? body.attachedReportIds.slice(0, 10)
      : [];

    const paymentFields = getInitialPaymentFields(resolveDoctorFee(doctor));
    const consultData = clean({
      id: consultationId,
      consultationCode,
      patientId: patient.id,
      patientCode: clampStr(patient.patientCode, 20),
      patientName: clampStr(patient.fullName, 120),
      patientAge: typeof patient.age === 'number' ? patient.age : undefined,
      ownerUid: patient.ownerUid,
      workerId: role === 'health_worker' ? uid : undefined,
      doctorId: doctor.id,
      doctorName: clampStr(doctor.fullName, 120),
      doctorSpecialization: clampStr(doctor.specialization, 80),
      slotId: body.slotId ? clampStr(body.slotId, 128) : undefined,
      slotDate: clampStr(body.slotDate, 16),
      slotTime: clampStr(body.slotTime, 16),
      symptoms: clampStr(body.symptoms, 4000),
      duration: body.duration ? clampStr(body.duration, 120) : undefined,
      severity: body.severity ? clampStr(body.severity, 60) : undefined,
      additionalInfo: body.additionalInfo ? clampStr(body.additionalInfo, 1000) : undefined,
      language: clampStr(body.language || 'en', 20),
      symptomSummary: body.symptomSummary ? clampStr(body.symptomSummary, 2000) : undefined,
      priority: body.priority || 'unclassified',
      redFlagDetected: Boolean(body.redFlagDetected),
      attachedReportIds,
      status: 'pending',
      ...paymentFields,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const fdb = db;
    try {
      await runTransaction(fdb, async (tx) => {
        if (body.slotId) {
          const slotRef = doc(fdb, 'appointmentSlots', String(body.slotId));
          const slotSnap = await tx.get(slotRef);
          if (!slotSnap.exists()) throw new Error('Selected appointment slot no longer exists.');
          if (slotSnap.data().booked) {
            throw new Error('This slot was just booked by another patient. Please pick another time.');
          }
          tx.update(slotRef, {
            booked: true,
            bookedByUid: uid,
            consultationId,
            updatedAt: serverTimestamp(),
          });
        }
        tx.set(doc(fdb, 'consultations', consultationId), consultData);

        // Notify doctor if real doctor account (not sample placeholder)
        if (!String(doctor.id).startsWith('sample_doc_')) {
          const docNotifId = makeId('ntf');
          tx.set(doc(fdb, 'notifications', docNotifId), {
            id: docNotifId,
            recipientId: doctor.id,
            senderUid: uid,
            type: body.redFlagDetected ? 'emergency_flag' : 'consultation_request',
            title: body.redFlagDetected
              ? `Emergency Flag: ${patient.fullName} (${patient.patientCode})`
              : `New Consultation Request (${consultationCode})`,
            body: `Patient Name: ${patient.fullName} · Patient ID: ${patient.patientCode} · Requested ${consultData.slotDate} at ${consultData.slotTime}.`,
            patientName: clampStr(patient.fullName, 120),
            patientCode: clampStr(patient.patientCode, 20),
            consultationId,
            link: '/doctor/requests',
            read: false,
            createdAt: serverTimestamp(),
          });
        }

        // Notify submitting patient/worker
        const selfNotifId = makeId('ntf');
        tx.set(doc(fdb, 'notifications', selfNotifId), {
          id: selfNotifId,
          recipientId: uid,
          senderUid: uid,
          type: 'consultation_request',
          title: `Request Sent (${consultationCode})`,
          body: `Patient Name: ${patient.fullName} · Patient ID: ${patient.patientCode} · Sent to ${doctor.fullName} for ${consultData.slotDate} at ${consultData.slotTime}.`,
          patientName: clampStr(patient.fullName, 120),
          patientCode: clampStr(patient.patientCode, 20),
          consultationId,
          link: role === 'health_worker' ? `/health-worker/patient/${patient.id}` : '/patient/history',
          read: false,
          createdAt: serverTimestamp(),
        });
      });

      // Share attached reports with doctor
      for (const repId of attachedReportIds) {
        try {
          await updateDoc(doc(db, 'medicalReports', repId), {
            doctorIds: arrayUnion(doctor.id),
            consultationId,
          });
        } catch {
          // ignore if report missing
        }
      }
    } catch (error) {
      if (error instanceof Error && (error.message.includes('slot') || error.message.includes('booked'))) {
        throw error;
      }
      handleFirestoreError(error, OperationType.CREATE, `consultations/${consultationId}`);
    }

    await writeAudit(uid, role, 'CREATE_CONSULTATION', 'consultation', consultationId, consultationCode);
    return {
      ok: true,
      consultation: { ...consultData, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
    } as T;
  }

  if (path === '/api/consultations' && method === 'GET') {
    try {
      const snap = await getDocs(getQueryForRole('consultations', role, uid, 50));
      const list = sortConsultationQueue(snap.docs.map((d) => normalizeDoc(d.id, d.data())));
      return { ok: true, consultations: list } as T;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'consultations');
    }
  }

  const conDetailMatch = path.match(/^\/api\/consultations\/([^/]+)$/);
  if (conDetailMatch && method === 'GET') {
    const conId = decodeURIComponent(conDetailMatch[1]);
    try {
      const cSnap = await getDoc(doc(db, 'consultations', conId));
      if (!cSnap.exists()) throw new Error('Consultation not found.');
      const consultation = normalizeDoc(cSnap.id, cSnap.data());
      let summary: any = null;
      try {
        const sSnap = await getDoc(doc(db, 'consultationSummaries', conId));
        if (sSnap.exists()) summary = normalizeDoc(sSnap.id, sSnap.data());
      } catch {
        // summary optional
      }
      const unlocked = isVideoRoomUnlocked(consultation);
      return {
        ok: true,
        consultation,
        room: unlocked && consultation.roomId ? { id: consultation.roomId, consultationId: conId } : null,
        summary,
        paymentLocked: consultation.status === 'accepted' && !unlocked,
        devPaymentEnabled: true,
      } as T;
    } catch (error) {
      if (error instanceof Error && error.message.includes('not found')) throw error;
      handleFirestoreError(error, OperationType.GET, `consultations/${conId}`);
    }
  }

  const conDevPayMatch = path.match(/^\/api\/consultations\/([^/]+)\/dev-pay$/);
  if (conDevPayMatch && method === 'POST') {
    if (role !== 'patient' && role !== 'health_worker') {
      throw new Error('Only patients or ASHA workers can complete consultation fee payments.');
    }
    const conId = decodeURIComponent(conDevPayMatch[1]);
    const cRef = doc(db, 'consultations', conId);
    const cSnap = await getDoc(cRef);
    if (!cSnap.exists()) throw new Error('Consultation not found.');
    const c = normalizeDoc(cSnap.id, cSnap.data());
    if (c.ownerUid !== uid && c.workerId !== uid) {
      throw new Error('You are not authorized to pay for this consultation.');
    }
    if (c.status !== 'accepted') {
      throw new Error('Payment is only available after the doctor accepts this consultation.');
    }
    const fee = normalizeConsultationFee(c.consultationFee);
    if (fee <= 0) throw new Error('This consultation is free — no payment is required.');

    const outcome = body.outcome === 'failed' ? 'failed' : 'success';
    const orderId = `DEV-ORD-${makeCode('O', 8).replace(/[^A-Z0-9]/g, '')}`;
    const paymentId = `DEV-SIM-${makeCode('P', 8).replace(/[^A-Z0-9]/g, '')}`;
    const simId = makeId('simpay');
    const iso = new Date().toISOString();

    const batch = writeBatch(db);
    batch.set(
      doc(db, 'simulatedPayments', simId),
      clean({
        id: simId,
        consultationId: conId,
        consultationCode: c.consultationCode,
        patientId: c.patientId,
        patientName: c.patientName,
        patientCode: c.patientCode,
        ownerUid: c.ownerUid,
        workerId: c.workerId || undefined,
        doctorId: c.doctorId,
        doctorName: c.doctorName,
        initiatedById: uid,
        initiatedByRole: role,
        amount: fee,
        currency: 'INR',
        outcome,
        paymentId,
        paymentOrderId: orderId,
        paymentMode: 'DEV_SIMULATED',
        isSimulatedPayment: true,
        createdAt: serverTimestamp(),
      })
    );

    const payPatch = {
      paymentStatus: outcome === 'success' ? 'PAID' : 'FAILED',
      paymentAmount: outcome === 'success' ? fee : null,
      paymentId,
      paymentOrderId: orderId,
      paidAt: outcome === 'success' ? iso : null,
      paymentMode: 'DEV_SIMULATED',
      isSimulatedPayment: true,
      updatedAt: serverTimestamp(),
    };
    batch.update(cRef, payPatch);

    if (!String(c.doctorId).startsWith('sample_doc_') && outcome === 'success') {
      const dNid = makeId('ntf');
      batch.set(
        doc(db, 'notifications', dNid),
        clean({
          id: dNid,
          recipientId: c.doctorId,
          senderUid: uid,
          type: 'payment_received',
          title: 'Consultation fee paid (Dev Simulated)',
          body: `${c.patientName} (${c.patientCode}) completed simulated payment of ₹${fee}.`,
          patientName: c.patientName,
          patientCode: c.patientCode,
          consultationId: conId,
          link: `/consultation/${conId}`,
          read: false,
          createdAt: serverTimestamp(),
        })
      );
    }

    await batch.commit();
    return {
      ok: true,
      consultation: { ...c, ...payPatch, updatedAt: iso },
    } as T;
  }

  const conDecMatch = path.match(/^\/api\/consultations\/([^/]+)\/decision$/);
  if (conDecMatch && method === 'PATCH') {
    if (role !== 'doctor') throw new Error('Only doctors can accept or reject consultations.');
    const conId = decodeURIComponent(conDecMatch[1]);
    const cSnap = await getDoc(doc(db, 'consultations', conId));
    if (!cSnap.exists()) throw new Error('Consultation not found.');
    const c = normalizeDoc(cSnap.id, cSnap.data());
    if (c.doctorId !== uid) throw new Error('Only the assigned doctor can accept or reject this consultation.');

    const accept = body.decision === 'accept';
    const roomId = accept ? c.roomId || `room_${conId}` : c.roomId;
    const snapFee =
      typeof c.consultationFee === 'number' && Number.isFinite(c.consultationFee) && c.consultationFee >= 0
        ? Math.round(c.consultationFee)
        : resolveDoctorFee(bundle.doctor);
    const nextPaymentStatus = accept
      ? snapFee === 0
        ? 'NOT_REQUIRED'
        : c.paymentStatus === 'PAID'
        ? 'PAID'
        : 'PENDING'
      : 'NOT_REQUIRED';

    const batch = writeBatch(db);
    batch.update(
      doc(db, 'consultations', conId),
      clean({
        status: accept ? 'accepted' : 'rejected',
        priority: body.priorityOverride || c.priority,
        roomId: roomId || undefined,
        paymentStatus: nextPaymentStatus,
        decisionReason: body.reason ? clampStr(body.reason, 500) : undefined,
        updatedAt: serverTimestamp(),
      })
    );

    if (accept && roomId) {
      batch.set(
        doc(db, 'videoRooms', roomId),
        clean({
          id: roomId,
          consultationId: conId,
          ownerUid: c.ownerUid,
          workerId: c.workerId || undefined,
          doctorId: uid,
          status: 'ready',
          patientOnline: false,
          doctorOnline: false,
          workerOnline: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }

    if (!accept && c.slotId) {
      batch.update(doc(db, 'appointmentSlots', c.slotId), {
        booked: false,
        updatedAt: serverTimestamp(),
      });
    }

    const recipients = Array.from(new Set([c.ownerUid, c.workerId].filter(Boolean)));
    for (const recipientId of recipients) {
      const isWorker = Boolean(c.workerId && recipientId === c.workerId);
      const nid = makeId('ntf');
      batch.set(
        doc(db, 'notifications', nid),
        clean({
          id: nid,
          recipientId,
          senderUid: uid,
          type: accept ? (snapFee > 0 ? 'payment_required' : 'accepted') : 'rejected',
          title: accept
            ? snapFee > 0
              ? `Consultation Accepted — Pay ₹${snapFee}`
              : `Consultation Accepted: ${c.patientName} (${c.consultationCode})`
            : `Consultation Declined — Rebook (${c.consultationCode})`,
          body: accept
            ? buildAcceptedFeeNotificationBody({
                doctorName: c.doctorName || bundle.doctor?.fullName || 'Doctor',
                patientName: c.patientName || '',
                patientCode: c.patientCode || '',
                consultationFee: snapFee,
                isWorker,
              })
            : `Patient Name: ${c.patientName} · Patient ID: ${c.patientCode} · ${c.doctorName} could not accept this slot. No payment was collected. Symptoms and reports are preserved for rebooking.`,
          patientName: c.patientName ? clampStr(c.patientName, 120) : undefined,
          patientCode: c.patientCode ? clampStr(c.patientCode, 20) : undefined,
          consultationId: conId,
          link: accept
            ? snapFee > 0
              ? isWorker
                ? '/health-worker'
                : '/patient/dashboard'
              : `/consultation/${conId}`
            : isWorker
            ? `/health-worker/patient/${c.patientId}`
            : `/patient/consult?rebook=${conId}`,
          read: false,
          createdAt: serverTimestamp(),
        })
      );
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `consultations/${conId}`);
    }
    return {
      ok: true,
      consultation: {
        ...c,
        status: accept ? 'accepted' : 'rejected',
        roomId,
        consultationFee: snapFee,
        paymentStatus: nextPaymentStatus,
      },
    } as T;
  }

  const consentMatch = path.match(/^\/api\/consultations\/([^/]+)\/consent$/);
  if (consentMatch && method === 'POST') {
    const conId = decodeURIComponent(consentMatch[1]);
    const cid = makeId('cns');
    try {
      await setDoc(doc(db, 'consentRecords', cid), {
        id: cid,
        consultationId: conId,
        participantUid: uid,
        granted: Boolean(body.granted),
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `consentRecords/${cid}`);
    }
    return { ok: true } as T;
  }

  // ---- CONSULTATION MESSAGES ----
  const msgMatch = path.match(/^\/api\/consultations\/([^/]+)\/messages$/);
  if (msgMatch && method === 'GET') {
    const conId = decodeURIComponent(msgMatch[1]);
    try {
      const snap = await getDocs(
        query(
          collection(db, 'consultationMessages'),
          where('consultationId', '==', conId),
          where(role === 'doctor' ? 'doctorId' : role === 'health_worker' ? 'workerId' : 'ownerUid', '==', uid),
          limit(100)
        )
      );
      const list = snap.docs
        .map((d) => normalizeDoc(d.id, d.data()))
        .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
      return { ok: true, messages: list } as T;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'consultationMessages');
    }
  }
  if (msgMatch && method === 'POST') {
    const conId = decodeURIComponent(msgMatch[1]);
    const text = clampStr(body.text, 2000);
    if (!text) throw new Error('Message text is required.');
    const cSnap = await getDoc(doc(db, 'consultations', conId));
    if (!cSnap.exists()) throw new Error('Consultation not found.');
    const c = normalizeDoc(cSnap.id, cSnap.data());
    const messageId = makeId('msg');
    const msgData = clean({
      id: messageId,
      consultationId: conId,
      ownerUid: c.ownerUid,
      workerId: c.workerId || undefined,
      doctorId: c.doctorId,
      senderUid: uid,
      senderRole: role,
      senderName: clampStr(bundle.user.fullName || 'Participant', 120),
      text,
      createdAt: serverTimestamp(),
    });
    try {
      await setDoc(doc(db, 'consultationMessages', messageId), msgData);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `consultationMessages/${messageId}`);
    }
    return { ok: true, message: { ...msgData, createdAt: new Date().toISOString() } } as T;
  }

  const sumApproveMatch = path.match(/^\/api\/consultations\/([^/]+)\/summary\/approve$/);
  if (sumApproveMatch && method === 'POST') {
    if (role !== 'doctor') throw new Error('Only the treating doctor can approve summaries.');
    const conId = decodeURIComponent(sumApproveMatch[1]);
    const cSnap = await getDoc(doc(db, 'consultations', conId));
    if (!cSnap.exists()) throw new Error('Consultation not found.');
    const c = normalizeDoc(cSnap.id, cSnap.data());
    if (c.doctorId !== uid) throw new Error('Only the treating doctor can approve this summary.');

    const batch = writeBatch(db);
    const sumRef = doc(db, 'consultationSummaries', conId);
    const sumSnap = await getDoc(sumRef);
    const sumPayload = clean({
      id: conId,
      consultationId: conId,
      patientId: c.patientId,
      patientName: c.patientName,
      patientCode: c.patientCode,
      ownerUid: c.ownerUid,
      workerId: c.workerId || undefined,
      doctorId: uid,
      doctorName: bundle.doctor?.fullName || bundle.user.fullName,
      dateTime: `${c.slotDate} ${c.slotTime}`,
      discussionSummary: clampStr(body.discussionSummary || '', 4000),
      medicalSuggestions: clampStr(body.medicalSuggestions || '', 4000),
      medicationInstructions: clampStr(body.medicationInstructions || '', 4000),
      transcript: clampStr(body.transcript || '', 12000),
      approved: true,
      createdAt: sumSnap.exists() ? sumSnap.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(sumRef, sumPayload);
    batch.update(doc(db, 'consultations', conId), {
      status: 'completed',
      updatedAt: serverTimestamp(),
    });

    const recipients = Array.from(new Set([c.ownerUid, c.workerId].filter(Boolean)));
    for (const recipientId of recipients) {
      const isWorker = Boolean(c.workerId && recipientId === c.workerId);
      const nid = makeId('ntf');
      batch.set(
        doc(db, 'notifications', nid),
        clean({
          id: nid,
          recipientId,
          senderUid: uid,
          type: 'summary_ready',
          title: `Consultation Completed (${c.consultationCode})`,
          body: `Patient Name: ${c.patientName} · Patient ID: ${c.patientCode} · ${bundle.doctor?.fullName || bundle.user.fullName} approved and shared the summary.`,
          patientName: c.patientName ? clampStr(c.patientName, 120) : undefined,
          patientCode: c.patientCode ? clampStr(c.patientCode, 20) : undefined,
          consultationId: conId,
          link: isWorker ? `/health-worker/patient/${c.patientId}` : `/consultation/${conId}`,
          read: false,
          createdAt: serverTimestamp(),
        })
      );
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `consultationSummaries/${conId}`);
    }
    return { ok: true } as T;
  }

  // ---- REPORTS METADATA LIST ----
  if (path === '/api/reports' && method === 'GET') {
    const patientFilter = url.searchParams.get('patientId') || '';
    try {
      let q;
      if (role === 'patient') {
        q = query(collection(db, 'medicalReports'), where('ownerUid', '==', uid), limit(50));
      } else if (role === 'health_worker') {
        q = query(collection(db, 'medicalReports'), where('workerId', '==', uid), limit(50));
      } else {
        q = query(collection(db, 'medicalReports'), where('doctorIds', 'array-contains', uid), limit(50));
      }
      const snap = await getDocs(q);
      let list = sortDescByCreated(snap.docs.map((d) => normalizeDoc(d.id, d.data())));
      if (patientFilter) list = list.filter((r) => r.patientId === patientFilter);
      return { ok: true, reports: list } as T;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'medicalReports');
    }
  }

  // ---- PRESCRIPTIONS ----
  if (path === '/api/prescriptions' && method === 'GET') {
    const patientFilter = url.searchParams.get('patientId') || '';
    try {
      const snap = await getDocs(getQueryForRole('prescriptions', role, uid, 50));
      let list = sortDescByCreated(snap.docs.map((d) => normalizeDoc(d.id, d.data())));
      if (patientFilter) list = list.filter((p) => p.patientId === patientFilter);
      return { ok: true, prescriptions: list } as T;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'prescriptions');
    }
  }

  if (path === '/api/prescriptions' && method === 'POST') {
    if (role !== 'doctor') throw new Error('Only doctors can issue prescriptions.');
    const cSnap = await getDoc(doc(db, 'consultations', String(body.consultationId)));
    if (!cSnap.exists()) throw new Error('Consultation not found.');
    const c = normalizeDoc(cSnap.id, cSnap.data());
    if (c.doctorId !== uid) throw new Error('Only the treating doctor can issue this prescription.');

    const rxId = makeId('rx');
    const prescriptionCode = makeCode('RX', 4);
    const meds = (Array.isArray(body.medications) ? body.medications : []).slice(0, 20).map((m: any) => ({
      id: makeId('med'),
      name: clampStr(m.name, 120),
      dosage: clampStr(m.dosage, 80),
      frequency: clampStr(m.frequency, 80),
      duration: clampStr(m.duration, 80),
      timing: clampStr(m.timing || 'After food', 60),
      instructions: clampStr(m.instructions || '', 240),
    }));
    if (meds.length === 0) throw new Error('Add at least one medicine row.');

    const followUpDays =
      body.followUpRequired && body.followUpDays ? Math.max(1, Math.min(180, Number(body.followUpDays))) : undefined;
    const followUpDate = followUpDays ? computeFollowUpDate(new Date().toISOString(), followUpDays) : undefined;
    const approved = Boolean(body.approve);

    const rxData = clean({
      id: rxId,
      prescriptionCode,
      consultationId: c.id,
      patientId: c.patientId,
      patientCode: c.patientCode,
      patientName: c.patientName,
      ownerUid: c.ownerUid,
      workerId: c.workerId || undefined,
      doctorId: uid,
      doctorName: bundle.doctor?.fullName || bundle.user.fullName,
      doctorSpecialization: bundle.doctor?.specialization || 'General Medicine',
      medications: meds,
      suggestions: clampStr(body.suggestions || '', 2000),
      lifestyle: clampStr(body.lifestyle || '', 1000),
      recommendedTests: clampStr(body.recommendedTests || '', 1000),
      followUpRequired: Boolean(body.followUpRequired),
      followUpDays,
      followUpDate,
      status: approved ? 'approved' : 'draft',
      issuedAt: approved ? serverTimestamp() : undefined,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const batch = writeBatch(db);
    batch.set(doc(db, 'prescriptions', rxId), rxData);

    if (approved && c.status !== 'completed') {
      batch.update(doc(db, 'consultations', c.id), {
        status: followUpDate ? 'follow_up_required' : 'completed',
        updatedAt: serverTimestamp(),
      });
    }

    if (approved && followUpDate) {
      const remId = makeId('fup');
      batch.set(
        doc(db, 'followUpReminders', remId),
        clean({
          id: remId,
          consultationId: c.id,
          prescriptionId: rxId,
          patientId: c.patientId,
          patientCode: c.patientCode,
          patientName: c.patientName,
          ownerUid: c.ownerUid,
          workerId: c.workerId || undefined,
          doctorId: uid,
          doctorName: bundle.doctor?.fullName || bundle.user.fullName,
          dueDate: followUpDate,
          reason: `Follow-up check after prescription ${prescriptionCode}`,
          notified: false,
          completed: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }

    if (approved) {
      const recipients = Array.from(new Set([c.ownerUid, c.workerId].filter(Boolean)));
      for (const recipientId of recipients) {
        const isWorker = Boolean(c.workerId && recipientId === c.workerId);
        const nid = makeId('ntf');
        batch.set(
          doc(db, 'notifications', nid),
          clean({
            id: nid,
            recipientId,
            senderUid: uid,
            type: 'prescription',
            title: `Prescription Issued (${prescriptionCode})`,
            body: `Patient Name: ${c.patientName} · Patient ID: ${c.patientCode} · ${bundle.doctor?.fullName || bundle.user.fullName} issued your prescription.${followUpDate ? ` Follow-up due ${followUpDate}.` : ''}`,
            patientName: c.patientName ? clampStr(c.patientName, 120) : undefined,
            patientCode: c.patientCode ? clampStr(c.patientCode, 20) : undefined,
            consultationId: c.id,
            link: isWorker ? `/health-worker/patient/${c.patientId}` : '/patient/prescriptions',
            read: false,
            createdAt: serverTimestamp(),
          })
        );
      }
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `prescriptions/${rxId}`);
    }
    return {
      ok: true,
      prescription: { ...rxData, issuedAt: new Date().toISOString(), createdAt: new Date().toISOString() },
    } as T;
  }

  // ---- FOLLOW-UPS ----
  if (path === '/api/follow-ups' && method === 'GET') {
    try {
      const snap = await getDocs(getQueryForRole('followUpReminders', role, uid, 50));
      const list = snap.docs
        .map((d) => normalizeDoc(d.id, d.data()))
        .sort((a, b) => String(a.dueDate || '').localeCompare(String(b.dueDate || '')));
      return { ok: true, followUps: list } as T;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'followUpReminders');
    }
  }

  // ---- NOTIFICATIONS ----
  if (path === '/api/notifications' && method === 'GET') {
    try {
      const snap = await getDocs(
        query(collection(db, 'notifications'), where('recipientId', '==', uid), limit(50))
      );
      const list = sortDescByCreated(snap.docs.map((d) => normalizeDoc(d.id, d.data())));
      return {
        ok: true,
        notifications: list,
        unreadCount: list.filter((n) => !n.read).length,
      } as T;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'notifications');
    }
  }

  const notifReadMatch = path.match(/^\/api\/notifications\/([^/]+)\/read$/);
  if (notifReadMatch && method === 'PATCH') {
    const nid = decodeURIComponent(notifReadMatch[1]);
    try {
      await updateDoc(doc(db, 'notifications', nid), { read: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `notifications/${nid}`);
    }
    return { ok: true } as T;
  }

  if (path === '/api/notifications/read-all' && method === 'POST') {
    try {
      const snap = await getDocs(
        query(
          collection(db, 'notifications'),
          where('recipientId', '==', uid),
          where('read', '==', false),
          limit(50)
        )
      );
      if (!snap.empty) {
        const batch = writeBatch(db);
        snap.docs.forEach((d) => batch.update(d.ref, { read: true }));
        await batch.commit();
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'notifications');
    }
    return { ok: true } as T;
  }

  return null;
}
