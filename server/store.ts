import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { DatabaseSchema, UserRole, AuditLogRecord, NotificationRecord, DoctorRecord, HospitalRecord } from './types';
import { generatePatientCodeFromSeq } from '../src/utils/triage';

function formatBookingId(seq: number): string {
  return `BK-${String(Math.max(1, Math.floor(seq))).padStart(6, '0')}`;
}

function formatOpNumber(year: number, seq: number): string {
  return `OP-${Math.max(2024, Math.floor(year))}-${String(Math.max(1, Math.floor(seq))).padStart(6, '0')}`;
}

function formatTokenNumber(seq: number): string {
  return String(Math.max(1, Math.floor(seq))).padStart(3, '0');
}

function getYearIST(): number {
  return Number(new Date().toISOString().slice(0, 4)) || 2026;
}

function normalizeHospitalKey(name: string, city?: string): string {
  const base = `${name || 'hospital'}-${city || ''}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return `hosp_${base || 'general'}`;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'aarogya-db.json');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

function createEmptyDb(): DatabaseSchema {
  return {
    seq: {
      patient: 10001,
      consultation: 5001,
      report: 2001,
      prescription: 3001,
      op: 1,
      booking: 1,
    },
    users: [],
    patients: [],
    healthWorkers: [],
    doctors: [],
    hospitals: [],
    doctorVerification: [],
    workerPatientAssignments: [],
    doctorAvailability: [],
    appointmentSlots: [],
    symptomAssessments: [],
    consultations: [],
    consultationRequests: [],
    opAppointments: [],
    opQueues: [],
    opTokenCounters: [],
    opCheckIns: [],
    consultationRooms: [],
    consultationSummaries: [],
    medicalReports: [],
    prescriptions: [],
    medications: [],
    notifications: [],
    followUpReminders: [],
    consentRecords: [],
    auditLogs: [],
    simulatedPayments: [],
  };
}

let dbState: DatabaseSchema = loadDb();

function loadDb(): DatabaseSchema {
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
      const base = createEmptyDb();
      return {
        ...base,
        ...parsed,
        seq: {
          ...base.seq,
          ...(parsed.seq || {}),
          op: Number(parsed.seq?.op || 1),
          booking: Number(parsed.seq?.booking || 1),
        },
        doctors: Array.isArray(parsed.doctors)
          ? parsed.doctors.map((d) => ({ ...d, listed: d.listed !== false }))
          : [],
        hospitals: Array.isArray(parsed.hospitals) ? parsed.hospitals : [],
        opAppointments: Array.isArray(parsed.opAppointments) ? parsed.opAppointments : [],
        opQueues: Array.isArray(parsed.opQueues) ? parsed.opQueues : [],
        opTokenCounters: Array.isArray(parsed.opTokenCounters) ? parsed.opTokenCounters : [],
        opCheckIns: Array.isArray(parsed.opCheckIns) ? parsed.opCheckIns : [],
        simulatedPayments: Array.isArray(parsed.simulatedPayments) ? parsed.simulatedPayments : [],
      };
    }
  } catch (err) {
    console.error('Failed to read Aarogya DB, starting fresh:', err);
  }
  return createEmptyDb();
}

export function saveDb(): void {
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(dbState, null, 2), 'utf-8');
  fs.renameSync(tmpFile, DB_FILE);
}

export function getDb(): DatabaseSchema {
  return dbState;
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function nextPatientCode(): string {
  const code = generatePatientCodeFromSeq(dbState.seq.patient);
  dbState.seq.patient += 1;
  return code;
}

export function nextConsultationCode(): string {
  const code = `AC-${dbState.seq.consultation}`;
  dbState.seq.consultation += 1;
  return code;
}

export function nextReportCode(): string {
  const code = `MR-${dbState.seq.report}`;
  dbState.seq.report += 1;
  return code;
}

export function nextPrescriptionCode(): string {
  const code = `RX-${dbState.seq.prescription}`;
  dbState.seq.prescription += 1;
  return code;
}

export function nextBookingId(): string {
  const seq = Number(dbState.seq.booking || 1);
  dbState.seq.booking = seq + 1;
  return formatBookingId(seq);
}

export function nextOpNumber(): string {
  const seq = Number(dbState.seq.op || 1);
  dbState.seq.op = seq + 1;
  return formatOpNumber(getYearIST(), seq);
}

export function nextDailyToken(
  doctorId: string,
  hospitalId: string,
  date: string
): { tokenSeq: number; tokenNumber: string; queueId: string } {
  const queueId = `${doctorId}_${hospitalId}_${date}`;
  const iso = new Date().toISOString();
  let counter = dbState.opTokenCounters.find((c) => c.id === queueId);
  if (!counter) {
    counter = { id: queueId, doctorId, hospitalId, date, value: 0, updatedAt: iso };
    dbState.opTokenCounters.push(counter);
  }
  counter.value += 1;
  counter.updatedAt = iso;
  const tokenSeq = counter.value;
  const tokenNumber = formatTokenNumber(tokenSeq);

  let queue = dbState.opQueues.find((q) => q.id === queueId);
  if (!queue) {
    queue = {
      id: queueId,
      doctorId,
      hospitalId,
      date,
      currentToken: null,
      currentAppointmentId: null,
      lastTokenSeq: tokenSeq,
      updatedAt: iso,
    };
    dbState.opQueues.push(queue);
  } else {
    queue.lastTokenSeq = Math.max(queue.lastTokenSeq, tokenSeq);
    queue.updatedAt = iso;
  }

  return { tokenSeq, tokenNumber, queueId };
}

export function syncHospitalForDoctor(doc: DoctorRecord): HospitalRecord {
  const iso = new Date().toISOString();
  const hospId = doc.hospitalId || normalizeHospitalKey(doc.hospitalName, doc.city || doc.district);
  doc.hospitalId = hospId;
  let hospital = dbState.hospitals.find((h) => h.id === hospId);
  const hours = doc.opStartTime && doc.opEndTime ? `${doc.opStartTime} - ${doc.opEndTime}` : undefined;
  if (!hospital) {
    hospital = {
      id: hospId,
      name: doc.hospitalName || 'Registered Clinic',
      hospitalType: doc.hospitalType || 'Private',
      address: doc.hospitalAddress || doc.hospitalName || '',
      city: doc.city || '',
      district: doc.district || '',
      state: doc.state || 'Andhra Pradesh',
      pincode: doc.pincode || '',
      latitude: doc.latitude,
      longitude: doc.longitude,
      workingHours: hours,
      specialties: [doc.department || doc.specialization].filter(Boolean),
      registeredDoctorIds: [doc.id],
      participating: true,
      createdAt: iso,
      updatedAt: iso,
    };
    dbState.hospitals.push(hospital);
  } else {
    if (doc.hospitalName) hospital.name = doc.hospitalName;
    if (doc.hospitalType) hospital.hospitalType = doc.hospitalType;
    if (doc.hospitalAddress) hospital.address = doc.hospitalAddress;
    if (doc.city) hospital.city = doc.city;
    if (doc.district) hospital.district = doc.district;
    if (doc.state) hospital.state = doc.state;
    if (doc.pincode) hospital.pincode = doc.pincode;
    if (typeof doc.latitude === 'number') hospital.latitude = doc.latitude;
    if (typeof doc.longitude === 'number') hospital.longitude = doc.longitude;
    if (hours) hospital.workingHours = hours;
    const spec = doc.department || doc.specialization;
    if (spec && !hospital.specialties.includes(spec)) hospital.specialties.push(spec);
    if (!hospital.registeredDoctorIds.includes(doc.id)) hospital.registeredDoctorIds.push(doc.id);
    hospital.updatedAt = iso;
  }
  return hospital;
}

export function generateOpaqueQrReference(): string {
  return `AAR-${crypto.randomBytes(12).toString('base64url')}`;
}

export function logAudit(
  actorId: string,
  actorRole: UserRole | 'system',
  action: string,
  entityType: string,
  entityId: string,
  detail?: string
): AuditLogRecord {
  const record: AuditLogRecord = {
    id: newId('aud'),
    actorId,
    actorRole,
    action,
    entityType,
    entityId,
    detail,
    createdAt: new Date().toISOString(),
  };
  dbState.auditLogs.push(record);
  if (dbState.auditLogs.length > 500) {
    dbState.auditLogs = dbState.auditLogs.slice(-500);
  }
  return record;
}

export function pushNotification(
  input: Omit<NotificationRecord, 'id' | 'read' | 'createdAt'>
): NotificationRecord {
  const notification: NotificationRecord = {
    ...input,
    id: newId('ntf'),
    read: false,
    createdAt: new Date().toISOString(),
  };
  dbState.notifications.unshift(notification);
  return notification;
}

// OTP store with expiry, resend cooldown, and rate limiting
interface OtpChallenge {
  mobile: string;
  role: UserRole;
  codeHash: string;
  devCode: string;
  expiresAt: number;
  resendAfter: number;
  attempts: number;
  mode: 'register' | 'login';
  payload?: Record<string, unknown>;
}

const otpChallenges = new Map<string, OtpChallenge>();

function hashOtp(mobile: string, code: string): string {
  return crypto.createHmac('sha256', SESSION_SECRET).update(`${mobile}:${code}`).digest('hex');
}

export function createOtpChallenge(
  mobile: string,
  role: UserRole,
  mode: 'register' | 'login',
  payload?: Record<string, unknown>
): { ok: true; devOtp: string; expiresInSec: number; resendCooldownSec: number } | { ok: false; error: string; retryAfterSec?: number } {
  const key = `${role}:${mobile}`;
  const existing = otpChallenges.get(key);
  const now = Date.now();
  if (existing && now < existing.resendAfter) {
    const retryAfterSec = Math.ceil((existing.resendAfter - now) / 1000);
    return { ok: false, error: `Please wait ${retryAfterSec}s before requesting another OTP.`, retryAfterSec };
  }

  const code = String(crypto.randomInt(100000, 999999));
  otpChallenges.set(key, {
    mobile,
    role,
    codeHash: hashOtp(mobile, code),
    devCode: code,
    expiresAt: now + 5 * 60 * 1000,
    resendAfter: now + 30 * 1000,
    attempts: 0,
    mode,
    payload,
  });

  return {
    ok: true,
    devOtp: code,
    expiresInSec: 300,
    resendCooldownSec: 30,
  };
}

export function verifyOtpChallenge(
  mobile: string,
  role: UserRole,
  code: string
): { ok: true; challenge: OtpChallenge } | { ok: false; error: string } {
  const key = `${role}:${mobile}`;
  const challenge = otpChallenges.get(key);
  if (!challenge) {
    return { ok: false, error: 'No active OTP found for this mobile number. Please request a new OTP.' };
  }
  if (Date.now() > challenge.expiresAt) {
    otpChallenges.delete(key);
    return { ok: false, error: 'OTP has expired. Please request a new OTP.' };
  }
  if (challenge.attempts >= 5) {
    otpChallenges.delete(key);
    return { ok: false, error: 'Too many invalid attempts. Please request a new OTP.' };
  }

  challenge.attempts += 1;
  const expected = Buffer.from(challenge.codeHash, 'hex');
  const actual = Buffer.from(hashOtp(mobile, code.trim()), 'hex');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    return { ok: false, error: 'Incorrect OTP. Please double-check the 6-digit code and try again.' };
  }

  otpChallenges.delete(key);
  return { ok: true, challenge };
}

// Signed stateless session tokens
export interface SessionPayload {
  uid: string;
  role: UserRole;
  iat: number;
  exp: number;
  jti: string;
}

const revokedTokens = new Set<string>();

export function issueSessionToken(uid: string, role: UserRole): string {
  const payload: SessionPayload = {
    uid,
    role,
    iat: Date.now(),
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8')) as SessionPayload;
    if (!payload.uid || !payload.role || Date.now() > payload.exp) return null;
    if (revokedTokens.has(payload.jti)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function revokeSessionToken(token: string): void {
  const parsed = verifySessionToken(token);
  if (parsed) {
    revokedTokens.add(parsed.jti);
  }
}

// Follow-up reminder sweep (runs periodically on server)
export function sweepDueFollowUpReminders(): NotificationRecord[] {
  const today = new Date().toISOString().slice(0, 10);
  const emitted: NotificationRecord[] = [];
  for (const reminder of dbState.followUpReminders) {
    if (!reminder.notified && !reminder.completed && reminder.dueDate <= today) {
      reminder.notified = true;
      for (const recipientId of reminder.recipientIds) {
        const isWorker = dbState.healthWorkers.some((w) => w.userId === recipientId || w.id === recipientId);
        const ntf = pushNotification({
          recipientId,
          recipientRole: isWorker ? 'health_worker' : 'patient',
          type: 'follow_up',
          title: 'Follow-up Reminder',
          body: `Patient Name: ${reminder.patientName} · Patient ID: ${reminder.patientCode}. Dr. ${reminder.doctorName} recommended a follow-up consultation today.`,
          patientName: reminder.patientName,
          patientCode: reminder.patientCode,
          doctorName: reminder.doctorName,
          consultationId: reminder.consultationId,
          link: isWorker ? `/health-worker/patient/${reminder.patientId}` : '/patient/consult',
        });
        emitted.push(ntf);
      }
    }
  }
  if (emitted.length > 0) {
    saveDb();
  }
  return emitted;
}

// Explicit opt-in sample hackathon dataset (NEVER loaded automatically on boot)
export function loadHackathonSampleData(): { seeded: boolean; message: string } {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const tomorrowDate = new Date(now);
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrow = tomorrowDate.toISOString().slice(0, 10);

  if (dbState.doctors.some((d) => d.registrationNumber === 'APMC-88241')) {
    return { seeded: false, message: 'Sample hackathon doctors are already loaded.' };
  }

  const doc1UserId = 'usr_sample_doc1';
  const doc1Id = 'doc_sample_1';
  const doc2UserId = 'usr_sample_doc2';
  const doc2Id = 'doc_sample_2';
  const ashaUserId = 'usr_sample_asha1';
  const ashaId = 'hw_sample_1';

  const iso = now.toISOString();

  dbState.users.push(
    { id: doc1UserId, role: 'doctor', fullName: 'Dr. Kavitha Reddy', mobile: '+919848011223', email: 'kavitha.reddy@aarogya-sample.in', createdAt: iso, updatedAt: iso },
    { id: doc2UserId, role: 'doctor', fullName: 'Dr. Ramesh Naidu', mobile: '+919848044556', email: 'ramesh.naidu@aarogya-sample.in', createdAt: iso, updatedAt: iso },
    { id: ashaUserId, role: 'health_worker', fullName: 'Lakshmi Devi', mobile: '+919848077889', createdAt: iso, updatedAt: iso }
  );

  const doc1: DoctorRecord = {
    id: doc1Id,
    userId: doc1UserId,
    fullName: 'Dr. Kavitha Reddy',
    mobile: '+919848011223',
    email: 'kavitha.reddy@aarogya-sample.in',
    registrationNumber: 'APMC-88241',
    medicalCouncil: 'Andhra Pradesh Medical Council',
    specialization: 'General Medicine',
    department: 'General Medicine',
    qualifications: 'MBBS, MD (Internal Medicine)',
    experienceYears: 9,
    hospitalId: 'hosp_guntur_rural_telehealth',
    hospitalName: 'Guntur Rural Telehealth Clinic (Sample)',
    hospitalAddress: 'Main Road, Mangalagiri, Guntur District',
    hospitalType: 'Government',
    city: 'Mangalagiri',
    district: 'Guntur',
    state: 'Andhra Pradesh',
    pincode: '522503',
    latitude: 16.4307,
    longitude: 80.552,
    consultationMode: 'online_only',
    consultationFee: 0,
    opConsultationFee: 0,
    onlineConsultationFee: 0,
    opConsultationDurationMin: 15,
    maxDailyOpAppointments: 30,
    opWorkingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    opStartTime: '09:00',
    opEndTime: '18:00',
    opBreakStart: '13:00',
    opBreakEnd: '14:00',
    languages: ['Telugu', 'English'],
    verificationDocs: ['Sample verification record'],
    verificationStatus: 'verified',
    available: true,
    listed: true,
    consultationDurationMin: 15,
    createdAt: iso,
    updatedAt: iso,
  };
  const doc2: DoctorRecord = {
    id: doc2Id,
    userId: doc2UserId,
    fullName: 'Dr. Ramesh Naidu',
    mobile: '+919848044556',
    email: 'ramesh.naidu@aarogya-sample.in',
    registrationNumber: 'TSMC-73190',
    medicalCouncil: 'Telangana State Medical Council',
    specialization: 'Pediatrics',
    department: 'Pediatrics',
    qualifications: 'MBBS, DCH',
    experienceYears: 12,
    hospitalId: 'hosp_warangal_community_care',
    hospitalName: 'Warangal Community Care (Sample)',
    hospitalAddress: 'Hanamkonda Main Road, Warangal',
    hospitalType: 'Private',
    city: 'Warangal',
    district: 'Warangal',
    state: 'Telangana',
    pincode: '506001',
    latitude: 17.9689,
    longitude: 79.5941,
    consultationMode: 'online_only',
    consultationFee: 200,
    opConsultationFee: 200,
    onlineConsultationFee: 200,
    opConsultationDurationMin: 15,
    maxDailyOpAppointments: 25,
    opWorkingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    opStartTime: '10:00',
    opEndTime: '18:30',
    opBreakStart: '13:30',
    opBreakEnd: '14:30',
    languages: ['Telugu', 'English', 'Hindi'],
    verificationDocs: ['Sample verification record'],
    verificationStatus: 'verified',
    available: true,
    listed: true,
    consultationDurationMin: 15,
    createdAt: iso,
    updatedAt: iso,
  };
  dbState.doctors.push(doc1, doc2);
  syncHospitalForDoctor(doc1);
  syncHospitalForDoctor(doc2);

  dbState.doctorAvailability.push(
    {
      id: newId('avail'),
      doctorId: doc1Id,
      workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
      startTime: '09:00',
      endTime: '17:00',
      breakStart: '13:00',
      breakEnd: '14:00',
      slotDurationMin: 15,
      blockedDates: [],
      timezone: 'Asia/Kolkata',
      updatedAt: iso,
    },
    {
      id: newId('avail'),
      doctorId: doc2Id,
      workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      startTime: '10:00',
      endTime: '18:00',
      breakStart: '13:30',
      breakEnd: '14:30',
      slotDurationMin: 15,
      blockedDates: [],
      timezone: 'Asia/Kolkata',
      updatedAt: iso,
    }
  );

  const times = ['09:30', '10:00', '10:30', '11:00', '15:00', '16:00'];
  for (const date of [today, tomorrow]) {
    for (const time of times) {
      dbState.appointmentSlots.push({
        id: newId('slot'),
        doctorId: doc1Id,
        date,
        time,
        durationMin: 15,
        booked: false,
        createdAt: iso,
      });
      dbState.appointmentSlots.push({
        id: newId('slot'),
        doctorId: doc2Id,
        date,
        time,
        durationMin: 15,
        booked: false,
        createdAt: iso,
      });
    }
  }

  dbState.healthWorkers.push({
    id: ashaId,
    userId: ashaUserId,
    workerCode: 'ASHA-GNT-042',
    fullName: 'Lakshmi Devi',
    mobile: '+919848077889',
    village: 'Mangalagiri',
    district: 'Guntur',
    state: 'Andhra Pradesh',
    verificationStatus: 'verified',
    createdAt: iso,
    updatedAt: iso,
  });

  logAudit('system', 'system', 'LOAD_SAMPLE_DATA', 'database', 'aarogya', 'Explicitly loaded hackathon sample records');
  saveDb();
  return { seeded: true, message: 'Sample verified doctors, slots, and ASHA worker loaded for hackathon testing.' };
}
