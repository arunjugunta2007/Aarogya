import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import express, { type Request, type Response, type NextFunction } from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import { initializeApp as initAdminApp, getApps as getAdminApps, getApp as getAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import {
  getDb,
  saveDb,
  newId,
  nextPatientCode,
  nextConsultationCode,
  nextReportCode,
  nextPrescriptionCode,
  logAudit,
  pushNotification,
  createOtpChallenge,
  verifyOtpChallenge,
  issueSessionToken,
  verifySessionToken,
  revokeSessionToken,
  sweepDueFollowUpReminders,
  loadHackathonSampleData,
  UPLOADS_DIR,
  type SessionPayload,
} from './server/store';
import type {
  UserRole,
  ConsultationRecord,
  AppointmentSlot,
  MedicalReportRecord,
  PrescriptionRecord,
  MedicationItem,
  PriorityLevel,
  SimulatedPaymentRecord,
} from './server/types';
import {
  filterOpenFutureSlots,
  isDoctorEligibleForListing,
  sortDoctorsForConsultation,
} from './src/utils/doctors';
import {
  buildAcceptedFeeNotificationBody,
  generateDailySlotTimes,
  getInitialPaymentFields,
  getTodayIST,
  isSlotInPastIST,
  isVideoRoomUnlocked,
  normalizeConsultationFee,
  resolveDoctorFee,
} from './src/utils/op';
import { analyzeSymptomsWithGemini, generateConsultationDraftWithGemini } from './server/ai';
import {
  isValidIndianMobile,
  normalizeIndianMobile,
  sortConsultationQueue,
  computeFollowUpDate,
  detectRedFlagsLocally,
} from './src/utils/triage';

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(express.json({ limit: '10mb' }));

// Parse cookies simply without extra dependencies
function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const result: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    result[k] = decodeURIComponent(v);
  }
  return result;
}

function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookies(req);
  return cookies.aarogya_session || null;
}

function setSessionCookie(res: Response, token: string): void {
  const isProd = process.env.NODE_ENV === 'production';
  const attrs = [
    `aarogya_session=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${7 * 24 * 60 * 60}`,
    isProd ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax',
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(res: Response): void {
  res.setHeader('Set-Cookie', 'aarogya_session=; Path=/; HttpOnly; Max-Age=0; SameSite=Lax');
}

// Initialize Firebase Admin ONLY for ID token verification (no IAM required on Starter Tier)
const adminApp = getAdminApps().length
  ? getAdminApp()
  : initAdminApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAdminAuth(adminApp);

interface AuthedRequest extends Request {
  session?: SessionPayload;
  authSource?: 'firebase' | 'otp';
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const token = extractToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  // 1. Check Express OTP session token first (fast HMAC check)
  const session = verifySessionToken(token);
  if (session) {
    req.session = session;
    req.authSource = 'otp';
    next();
    return;
  }

  // 2. Verify Firebase Auth ID token (needs no IAM role on any project)
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.session = {
      uid: decoded.uid,
      role: 'patient',
      iat: (decoded.iat || 0) * 1000,
      exp: (decoded.exp || 0) * 1000,
      jti: decoded.uid,
    };
    req.authSource = 'firebase';
    next();
  } catch {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
}

function requireRole(roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.session || !roles.includes(req.session.role)) {
      res.status(403).json({ error: 'You do not have permission to perform this action.' });
      return;
    }
    next();
  };
}

// Helper to resolve current user profile bundle
function getProfileBundle(session: SessionPayload) {
  const db = getDb();
  const user = db.users.find((u) => u.id === session.uid) || null;
  if (!user) return null;
  const patient = session.role === 'patient' ? db.patients.find((p) => p.userId === user.id) || null : null;
  const healthWorker = session.role === 'health_worker' ? db.healthWorkers.find((w) => w.userId === user.id) || null : null;
  const doctor = session.role === 'doctor' ? db.doctors.find((d) => d.userId === user.id) || null : null;
  return { user, patient, healthWorker, doctor };
}

function canAccessPatient(session: SessionPayload, patientId: string): boolean {
  const db = getDb();
  const patient = db.patients.find((p) => p.id === patientId);
  if (!patient) return false;
  if (session.role === 'patient') {
    return patient.userId === session.uid;
  }
  if (session.role === 'health_worker') {
    const hw = db.healthWorkers.find((w) => w.userId === session.uid);
    if (!hw) return false;
    return patient.assignedWorkerId === hw.id || db.workerPatientAssignments.some((a) => a.workerId === hw.id && a.patientId === patient.id && a.active);
  }
  if (session.role === 'doctor') {
    const doc = db.doctors.find((d) => d.userId === session.uid);
    if (!doc) return false;
    return db.consultations.some((c) => c.doctorId === doc.id && c.patientId === patient.id);
  }
  return false;
}

// WebSocket state (user connections + consultation room signaling)
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

interface WsMeta {
  ws: WebSocket;
  uid?: string;
  role?: UserRole;
  roomId?: string;
}

const clients = new Set<WsMeta>();

function broadcastEvent(event: string, data: unknown, recipientIds?: string[]): void {
  const message = JSON.stringify({ event, data, ts: Date.now() });
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (recipientIds && (!client.uid || !recipientIds.includes(client.uid))) continue;
    client.ws.send(message);
  }
}

function broadcastRoom(roomId: string, event: string, data: unknown, excludeWs?: WebSocket): void {
  const message = JSON.stringify({ event, data, roomId, ts: Date.now() });
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (client.roomId !== roomId) continue;
    if (excludeWs && client.ws === excludeWs) continue;
    client.ws.send(message);
  }
}

wss.on('connection', (ws) => {
  const meta: WsMeta = { ws };
  clients.add(meta);

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString()) as {
        event: string;
        token?: string;
        roomId?: string;
        payload?: unknown;
      };

      if (msg.event === 'auth') {
        const session = verifySessionToken(msg.token);
        if (session) {
          meta.uid = session.uid;
          meta.role = session.role;
          ws.send(JSON.stringify({ event: 'auth:ok', data: { uid: session.uid, role: session.role } }));
        } else {
          ws.send(JSON.stringify({ event: 'auth:error', data: { error: 'Invalid session' } }));
        }
        return;
      }

      if (!meta.uid) return;

      if (msg.event === 'room:join' && msg.roomId) {
        const db = getDb();
        const room = db.consultationRooms.find((r) => r.id === msg.roomId);
        if (!room) {
          ws.send(JSON.stringify({ event: 'room:error', data: { error: 'Consultation room not found' } }));
          return;
        }
        const doc = db.doctors.find((d) => d.id === room.doctorId);
        const patient = db.patients.find((p) => p.id === room.patientId);
        const hw = room.workerId ? db.healthWorkers.find((w) => w.id === room.workerId) : null;
        const allowed = doc?.userId === meta.uid || patient?.userId === meta.uid || hw?.userId === meta.uid;
        if (!allowed) {
          ws.send(JSON.stringify({ event: 'room:error', data: { error: 'Unauthorized room access' } }));
          return;
        }
        const consultation = db.consultations.find((c) => c.id === room.consultationId);
        if (!consultation || !isVideoRoomUnlocked(consultation)) {
          const fee = normalizeConsultationFee(consultation?.consultationFee);
          ws.send(
            JSON.stringify({
              event: 'room:error',
              data: {
                code: 'PAYMENT_REQUIRED',
                error:
                  fee > 0
                    ? `Payment of ₹${fee} is required before joining this video consultation.`
                    : 'This consultation room is not unlocked yet.',
              },
            })
          );
          return;
        }

        meta.roomId = msg.roomId;
        room.status = 'active';
        saveDb();
        const peerCount = Array.from(clients).filter((c) => c.roomId === msg.roomId).length;
        ws.send(JSON.stringify({ event: 'room:joined', data: { roomId: msg.roomId, peerCount } }));
        broadcastRoom(msg.roomId, 'room:peer_joined', { uid: meta.uid, role: meta.role, peerCount }, ws);

        // Notify doctor if patient/worker joined
        if (meta.role !== 'doctor' && doc) {
          const ntf = pushNotification({
            recipientId: doc.userId,
            recipientRole: 'doctor',
            type: 'patient_joined',
            title: 'Patient joined consultation',
            body: `${patient?.fullName || 'Patient'} (${patient?.patientCode || ''}) is waiting in the video room.`,
            patientName: patient?.fullName,
            patientCode: patient?.patientCode,
            consultationId: room.consultationId,
            link: `/consultation/${room.consultationId}`,
          });
          saveDb();
          broadcastEvent('notification:new', ntf, [doc.userId]);
        }
        return;
      }

      if (msg.event === 'room:leave' && meta.roomId) {
        const rid = meta.roomId;
        meta.roomId = undefined;
        broadcastRoom(rid, 'room:peer_left', { uid: meta.uid, role: meta.role }, ws);
        return;
      }

      if (
        meta.roomId &&
        ['webrtc:offer', 'webrtc:answer', 'webrtc:ice', 'room:transcript', 'room:audio_only', 'room:consent'].includes(msg.event)
      ) {
        broadcastRoom(meta.roomId, msg.event, { from: meta.uid, role: meta.role, payload: msg.payload }, ws);
      }
    } catch {
      // Ignore malformed frames
    }
  });

  ws.on('close', () => {
    if (meta.roomId) {
      broadcastRoom(meta.roomId, 'room:peer_left', { uid: meta.uid, role: meta.role }, ws);
    }
    clients.delete(meta);
  });
});

// Follow-up reminder periodic scheduler (checks every 60s)
setInterval(() => {
  const emitted = sweepDueFollowUpReminders();
  for (const ntf of emitted) {
    broadcastEvent('notification:new', ntf, [ntf.recipientId]);
  }
}, 60_000);

function isDemoModeEnabled(): boolean {
  if (process.env.DEMO_MODE === 'false') return false;
  if (process.env.DEMO_MODE === 'true') return true;
  // Enabled automatically in development/hackathon preview environments;
  // disabled automatically in production builds.
  return process.env.NODE_ENV !== 'production';
}

function isDemoOtpEnabled(): boolean {
  if (process.env.DEMO_OTP_MODE === 'false') return false;
  if (process.env.DEMO_OTP_MODE === 'true') return true;
  return isDemoModeEnabled();
}

function isDevPaymentEnabled(): boolean {
  if (process.env.ALLOW_DEV_PAYMENT === 'false') return false;
  if (process.env.ALLOW_DEV_PAYMENT === 'true') return true;
  return isDemoModeEnabled();
}

// ======================== HEALTH & CONFIG ========================
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    demoMode: isDemoModeEnabled(),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
    smsConfigured: Boolean(process.env.SMS_API_KEY),
    demoOtpEnabled: isDemoOtpEnabled(),
    devPaymentEnabled: isDevPaymentEnabled(),
    turnConfigured: Boolean(process.env.VITE_TURN_URL),
    timezone: 'Asia/Kolkata',
  });
});

// ======================== AUTH ROUTES ========================
const sendOtpSchema = z.object({
  role: z.enum(['patient', 'health_worker', 'doctor']),
  mode: z.enum(['register', 'login']),
  fullName: z.string().trim().max(120).optional().or(z.literal('')),
  mobile: z.string().trim().min(10).max(15),
  email: z.string().trim().email().optional().or(z.literal('')),
  // Role-specific registration fields
  workerCode: z.string().trim().max(40).optional(),
  village: z.string().trim().max(120).optional(),
  district: z.string().trim().max(120).optional(),
  state: z.string().trim().max(120).optional(),
  registrationNumber: z.string().trim().max(64).optional(),
  medicalCouncil: z.string().trim().max(120).optional(),
  specialization: z.string().trim().max(80).optional(),
  qualifications: z.string().trim().max(160).optional(),
  experienceYears: z.coerce.number().min(0).max(70).optional(),
  hospitalName: z.string().trim().max(160).optional(),
  hospitalAddress: z.string().trim().max(300).optional(),
  hospitalType: z.string().trim().max(60).optional(),
  city: z.string().trim().max(100).optional(),
  pincode: z.string().trim().max(12).optional(),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
  department: z.string().trim().max(80).optional(),
  consultationFee: z.coerce.number().min(0).max(100000).optional(),
  consultationMode: z.enum(['online_only', 'op_only', 'both']).optional(),
  opConsultationFee: z.coerce.number().min(0).max(100000).optional(),
  onlineConsultationFee: z.coerce.number().min(0).max(100000).optional(),
  opConsultationDurationMin: z.coerce.number().min(10).max(60).optional(),
  maxDailyOpAppointments: z.coerce.number().min(1).max(200).optional(),
  opWorkingDays: z.array(z.string()).max(7).optional(),
  opStartTime: z.string().trim().max(10).optional(),
  opEndTime: z.string().trim().max(10).optional(),
  languages: z.array(z.string()).optional(),
  verificationDocName: z.string().trim().max(200).optional(),
});

app.post('/api/auth/send-otp', (req, res) => {
  const parsed = sendOtpSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Please complete all required fields.' });
    return;
  }

  const data = parsed.data;
  if (!isValidIndianMobile(data.mobile)) {
    res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number starting with 6–9.' });
    return;
  }
  const mobile = normalizeIndianMobile(data.mobile);
  const db = getDb();

  if (data.mode === 'login') {
    const existing = db.users.find((u) => u.mobile === mobile && u.role === data.role);
    if (!existing) {
      res.status(404).json({ error: 'No account found with this mobile number for the selected role. Please register first.' });
      return;
    }
  } else {
    if (!data.fullName || data.fullName.trim().length < 2) {
      res.status(400).json({ error: 'Please enter your full name.' });
      return;
    }
    if (data.role === 'health_worker' && (!data.workerCode || !data.village || !data.district || !data.state)) {
      res.status(400).json({ error: 'ASHA Worker ID, Village, District, and State are required.' });
      return;
    }
    if (
      data.role === 'doctor' &&
      (!data.email || !data.registrationNumber || !data.medicalCouncil || !data.specialization || !data.qualifications || !data.hospitalName)
    ) {
      res.status(400).json({ error: 'Please complete all required doctor registration details.' });
      return;
    }
  }

  const demoOtp = isDemoOtpEnabled();
  if (!demoOtp && !process.env.SMS_API_KEY) {
    res.status(503).json({ error: 'Live SMS OTP gateway is not configured in production.' });
    return;
  }

  const challenge = createOtpChallenge(mobile, data.role, data.mode, data);
  if (!challenge.ok) {
    res.status(429).json({ error: challenge.error, retryAfterSec: challenge.retryAfterSec });
    return;
  }

  res.json({
    ok: true,
    mobile,
    expiresInSec: challenge.expiresInSec,
    resendCooldownSec: challenge.resendCooldownSec,
    smsMode: demoOtp ? 'demo' : 'live',
    demoOtp,
    ...(demoOtp ? { devOtp: challenge.devOtp } : {}),
  });
});

app.post('/api/auth/verify-otp', (req, res) => {
  const schema = z.object({
    role: z.enum(['patient', 'health_worker', 'doctor']),
    mobile: z.string().trim().min(10).max(15),
    otp: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit OTP code.'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid OTP input.' });
    return;
  }

  const mobile = normalizeIndianMobile(parsed.data.mobile);
  const result = verifyOtpChallenge(mobile, parsed.data.role, parsed.data.otp);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }

  const { challenge } = result;
  const db = getDb();
  const payload = (challenge.payload || {}) as z.infer<typeof sendOtpSchema>;
  const iso = new Date().toISOString();

  let user = db.users.find((u) => u.mobile === mobile && u.role === parsed.data.role);

  if (!user && challenge.mode === 'register') {
    const userId = newId('usr');
    user = {
      id: userId,
      role: parsed.data.role,
      fullName: payload.fullName || 'User',
      mobile,
      email: payload.email || undefined,
      createdAt: iso,
      updatedAt: iso,
    };
    db.users.push(user);

    if (parsed.data.role === 'patient') {
      const patientId = newId('pat');
      db.patients.push({
        id: patientId,
        patientCode: nextPatientCode(),
        userId,
        fullName: user.fullName,
        mobile,
        email: user.email,
        assisted: false,
        createdAt: iso,
        updatedAt: iso,
      });
    } else if (parsed.data.role === 'health_worker') {
      db.healthWorkers.push({
        id: newId('hw'),
        userId,
        workerCode: payload.workerCode || `ASHA-${Date.now().toString().slice(-4)}`,
        fullName: user.fullName,
        mobile,
        village: payload.village || '',
        district: payload.district || '',
        state: payload.state || '',
        verificationStatus: 'pending_review',
        createdAt: iso,
        updatedAt: iso,
      });
    } else if (parsed.data.role === 'doctor') {
      const doctorId = newId('doc');
      const docsList = payload.verificationDocName ? [payload.verificationDocName] : [];
      const fee = normalizeConsultationFee(
        payload.consultationFee ?? payload.onlineConsultationFee ?? payload.opConsultationFee ?? 0
      );
      const newDoc = {
        id: doctorId,
        userId,
        fullName: user.fullName,
        mobile,
        email: payload.email || '',
        registrationNumber: payload.registrationNumber || '',
        medicalCouncil: payload.medicalCouncil || '',
        specialization: payload.specialization || 'General Medicine',
        department: payload.department || payload.specialization || 'General Medicine',
        qualifications: payload.qualifications || 'MBBS',
        experienceYears: Number(payload.experienceYears || 0),
        hospitalName: payload.hospitalName || '',
        city: payload.city || '',
        district: payload.district || '',
        state: payload.state || 'Andhra Pradesh',
        consultationFee: fee,
        consultationMode: 'online_only' as const,
        opConsultationFee: fee,
        onlineConsultationFee: fee,
        languages: payload.languages?.length ? payload.languages : ['English', 'Telugu'],
        verificationDocs: docsList,
        verificationStatus: 'pending_review' as const,
        available: true,
        listed: true,
        consultationDurationMin: 15,
        createdAt: iso,
        updatedAt: iso,
      };
      db.doctors.push(newDoc);
      broadcastEvent('availability:updated', { doctorId, registered: true });
      db.doctorVerification.push({
        id: newId('dver'),
        doctorId,
        registrationNumber: payload.registrationNumber || '',
        medicalCouncil: payload.medicalCouncil || '',
        documents: docsList,
        status: 'pending_review',
        notes: 'Submitted during registration — awaiting council verification.',
        createdAt: iso,
        updatedAt: iso,
      });
      db.doctorAvailability.push({
        id: newId('avail'),
        doctorId,
        workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
        startTime: '09:00',
        endTime: '17:00',
        breakStart: '13:00',
        breakEnd: '14:00',
        slotDurationMin: 15,
        blockedDates: [],
        timezone: 'Asia/Kolkata',
        updatedAt: iso,
      });
    }

    logAudit(user.id, user.role, 'REGISTER', 'user', user.id, `Registered ${user.role}`);
    saveDb();
  }

  if (!user) {
    res.status(404).json({ error: 'Account not found. Please register first.' });
    return;
  }

  const token = issueSessionToken(user.id, user.role);
  setSessionCookie(res, token);
  const bundle = getProfileBundle({ uid: user.id, role: user.role, iat: Date.now(), exp: Date.now() + 1000, jti: '' });
  logAudit(user.id, user.role, 'LOGIN', 'user', user.id);
  saveDb();

  res.json({ ok: true, token, ...bundle });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const bundle = getProfileBundle(req.session!);
  if (!bundle) {
    res.status(401).json({ error: 'Session user no longer exists.' });
    return;
  }
  res.json({ ok: true, token: extractToken(req), ...bundle });
});

app.post('/api/auth/logout', (req, res) => {
  const token = extractToken(req);
  if (token) revokeSessionToken(token);
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.patch('/api/profile', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const session = req.session!;
  const iso = new Date().toISOString();
  const user = db.users.find((u) => u.id === session.uid);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  if (typeof req.body.fullName === 'string' && req.body.fullName.trim().length >= 2) {
    user.fullName = req.body.fullName.trim().slice(0, 120);
  }
  if (typeof req.body.email === 'string') {
    user.email = req.body.email.trim().slice(0, 160) || undefined;
  }
  user.updatedAt = iso;

  if (session.role === 'patient') {
    const p = db.patients.find((x) => x.userId === user.id);
    if (p) {
      p.fullName = user.fullName;
      p.email = user.email;
      if (req.body.age !== undefined) p.age = Number(req.body.age) || undefined;
      if (typeof req.body.gender === 'string') p.gender = req.body.gender.trim().slice(0, 24);
      if (typeof req.body.address === 'string') p.address = req.body.address.trim().slice(0, 300);
      if (typeof req.body.emergencyContact === 'string') p.emergencyContact = req.body.emergencyContact.trim().slice(0, 40);
      p.updatedAt = iso;
    }
  } else if (session.role === 'doctor') {
    const d = db.doctors.find((x) => x.userId === user.id);
    if (d) {
      d.fullName = user.fullName;
      if (typeof req.body.hospitalName === 'string' && req.body.hospitalName.trim()) {
        d.hospitalName = req.body.hospitalName.trim().slice(0, 160);
      }
      if (typeof req.body.hospitalAddress === 'string') d.hospitalAddress = req.body.hospitalAddress.trim().slice(0, 300);
      if (typeof req.body.hospitalType === 'string') d.hospitalType = req.body.hospitalType.trim().slice(0, 60);
      if (typeof req.body.city === 'string') d.city = req.body.city.trim().slice(0, 100);
      if (typeof req.body.district === 'string') d.district = req.body.district.trim().slice(0, 100);
      if (typeof req.body.state === 'string') d.state = req.body.state.trim().slice(0, 100);
      if (typeof req.body.pincode === 'string') d.pincode = req.body.pincode.trim().slice(0, 12);
      if (req.body.latitude !== undefined && req.body.latitude !== '') {
        const lat = Number(req.body.latitude);
        if (Number.isFinite(lat) && lat >= -90 && lat <= 90) d.latitude = lat;
      }
      if (req.body.longitude !== undefined && req.body.longitude !== '') {
        const lng = Number(req.body.longitude);
        if (Number.isFinite(lng) && lng >= -180 && lng <= 180) d.longitude = lng;
      }
      if (typeof req.body.department === 'string') d.department = req.body.department.trim().slice(0, 80);
      if (typeof req.body.specialization === 'string' && req.body.specialization.trim()) {
        d.specialization = req.body.specialization.trim().slice(0, 80);
      }
      if (typeof req.body.qualifications === 'string' && req.body.qualifications.trim()) {
        d.qualifications = req.body.qualifications.trim().slice(0, 160);
      }
      if (req.body.consultationFee !== undefined && req.body.consultationFee !== '') {
        const fee = Number(req.body.consultationFee);
        if (!Number.isFinite(fee) || fee < 0 || fee > 100000) {
          res.status(400).json({ error: 'Consultation fee must be a valid amount between ₹0 and ₹1,00,000.' });
          return;
        }
        const rounded = Math.round(fee);
        d.consultationFee = rounded;
        d.onlineConsultationFee = rounded;
        d.opConsultationFee = rounded;
      } else {
        if (req.body.opConsultationFee !== undefined && req.body.opConsultationFee !== '') {
          const fee = Number(req.body.opConsultationFee);
          if (Number.isFinite(fee) && fee >= 0 && fee <= 100000) {
            const rounded = Math.round(fee);
            d.consultationFee = rounded;
            d.opConsultationFee = rounded;
          }
        }
        if (req.body.onlineConsultationFee !== undefined && req.body.onlineConsultationFee !== '') {
          const fee = Number(req.body.onlineConsultationFee);
          if (Number.isFinite(fee) && fee >= 0 && fee <= 100000) {
            const rounded = Math.round(fee);
            d.consultationFee = rounded;
            d.onlineConsultationFee = rounded;
          }
        }
      }
      if (typeof req.body.available === 'boolean') d.available = req.body.available;
      if (Array.isArray(req.body.languages)) d.languages = req.body.languages.slice(0, 6);
      d.updatedAt = iso;
    }
  }
  saveDb();
  broadcastEvent('availability:updated', { doctorId: session.uid });
  res.json({ ok: true, ...getProfileBundle(session) });
});

// ======================== AI ROUTES (GEMINI) ========================
app.post('/api/ai/analyze-symptoms', requireAuth, async (req: AuthedRequest, res) => {
  const schema = z.object({
    symptoms: z.string().trim().min(3, 'Please describe your symptoms in more detail.').max(4000),
    duration: z.string().trim().max(120).optional(),
    severity: z.string().trim().max(60).optional(),
    language: z.string().trim().max(20).optional(),
    additionalInfo: z.string().trim().max(1000).optional(),
    patientId: z.string().trim().max(128).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid symptoms payload.' });
    return;
  }

  try {
    const analysis = await analyzeSymptomsWithGemini(parsed.data);
    const localRedFlag = detectRedFlagsLocally(parsed.data.symptoms);
    const mergedRedFlag = analysis.redFlagDetected || localRedFlag;
    const priority: PriorityLevel = mergedRedFlag ? 'emergency' : analysis.priority;

    const db = getDb();
    const record = {
      id: newId('sym'),
      patientId: parsed.data.patientId || req.session!.uid,
      rawSymptoms: parsed.data.symptoms,
      language: analysis.language,
      symptoms: analysis.symptoms,
      symptomSummary: analysis.symptomSummary,
      recommendedSpecialties: analysis.recommendedSpecialties,
      priority,
      redFlagDetected: mergedRedFlag,
      requiresClinicalReview: true,
      additionalQuestions: analysis.additionalQuestions,
      createdAt: new Date().toISOString(),
    };
    db.symptomAssessments.push(record);
    saveDb();

    res.json({ ok: true, assessment: record });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI analysis failed.';
    res.status(502).json({
      error: message,
      localRedFlagDetected: detectRedFlagsLocally(parsed.data.symptoms),
    });
  }
});

app.post('/api/ai/consultation-summary', requireAuth, async (req: AuthedRequest, res) => {
  if (req.authSource !== 'firebase' && req.session?.role !== 'doctor') {
    res.status(403).json({ error: 'Only doctors can generate consultation summaries.' });
    return;
  }
  const schema = z.object({
    consultationId: z.string().trim().min(1),
    transcript: z.string().trim().min(5, 'Transcript is empty. Record conversation or enter clinical notes first.').max(12000),
    patientName: z.string().trim().max(120).optional(),
    patientCode: z.string().trim().max(20).optional(),
    doctorName: z.string().trim().max(120).optional(),
    initialSymptoms: z.string().trim().max(4000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid transcript.' });
    return;
  }

  const db = getDb();
  const c = db.consultations.find((x) => x.id === parsed.data.consultationId);
  const doc = db.doctors.find((d) => d.userId === req.session!.uid);
  if (req.authSource !== 'firebase' && (!c || !doc || c.doctorId !== doc.id)) {
    res.status(403).json({ error: 'Unauthorized consultation access.' });
    return;
  }

  try {
    const draft = await generateConsultationDraftWithGemini({
      transcript: parsed.data.transcript,
      patientName: c?.patientName || parsed.data.patientName || 'Patient',
      patientCode: c?.patientCode || parsed.data.patientCode || '',
      doctorName: c?.doctorName || parsed.data.doctorName || 'Doctor',
      initialSymptoms: c?.symptoms || parsed.data.initialSymptoms || '',
    });
    const iso = new Date().toISOString();
    const existing = c ? db.consultationSummaries.find((s) => s.consultationId === c.id) : undefined;
    const summaryRecord = {
      id: existing?.id || newId('csum'),
      consultationId: parsed.data.consultationId,
      patientId: c?.patientId || '',
      patientName: c?.patientName || parsed.data.patientName || 'Patient',
      patientCode: c?.patientCode || parsed.data.patientCode || '',
      doctorId: doc?.id || req.session!.uid,
      doctorName: doc?.fullName || parsed.data.doctorName || 'Doctor',
      dateTime: c ? `${c.slotDate} ${c.slotTime}` : iso,
      ...draft,
      transcript: parsed.data.transcript,
      approved: false,
      createdAt: existing?.createdAt || iso,
      updatedAt: iso,
    };
    if (c && req.authSource !== 'firebase') {
      if (existing) {
        Object.assign(existing, summaryRecord);
      } else {
        db.consultationSummaries.push(summaryRecord);
      }
      saveDb();
    }
    res.json({ ok: true, summary: summaryRecord });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Summary generation failed.';
    res.status(502).json({ error: message });
  }
});

// ======================== DOCTORS & SLOTS ========================
app.get('/api/doctors', requireAuth, (req, res) => {
  const db = getDb();
  const specialty = typeof req.query.specialty === 'string' ? req.query.specialty.toLowerCase() : '';
  const today = getTodayIST();

  const mapped = db.doctors
    .filter((d) => isDoctorEligibleForListing(d))
    .map((d) => {
      const slots = filterOpenFutureSlots(db.appointmentSlots, d.id);
      const bookedDates = db.consultations
        .filter((c) => c.doctorId === d.id && c.status !== 'rejected' && c.status !== 'cancelled' && c.slotDate >= today)
        .map((c) => `${c.slotDate} ${c.slotTime}`);
      const consultationFee = resolveDoctorFee(d);
      return {
        id: d.id,
        fullName: d.fullName,
        specialization: d.specialization,
        department: d.department || d.specialization,
        qualifications: d.qualifications,
        experienceYears: d.experienceYears,
        hospitalName: d.hospitalName,
        profilePhotoUrl: d.profilePhotoUrl || null,
        consultationFee,
        currency: 'INR' as const,
        languages: d.languages,
        verificationStatus: d.verificationStatus,
        available: d.available,
        listed: d.listed !== false,
        consultationDurationMin: d.consultationDurationMin,
        availableSlots: slots.slice(0, 60),
        bookedDateTimes: bookedDates,
        matchesSpecialty: specialty
          ? `${d.specialization} ${d.department || ''}`.toLowerCase().includes(specialty)
          : true,
      };
    });

  const list = sortDoctorsForConsultation(mapped, specialty);
  res.json({ ok: true, doctors: list });
});

app.get('/api/doctor/availability', requireAuth, requireRole(['doctor']), (req: AuthedRequest, res) => {
  const db = getDb();
  const doc = db.doctors.find((d) => d.userId === req.session!.uid);
  if (!doc) {
    res.status(404).json({ error: 'Doctor profile not found' });
    return;
  }
  const availability = db.doctorAvailability.find((a) => a.doctorId === doc.id) || null;
  const slots = db.appointmentSlots
    .filter((s) => s.doctorId === doc.id)
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  res.json({ ok: true, available: doc.available, availability, slots });
});

app.put('/api/doctor/availability', requireAuth, requireRole(['doctor']), (req: AuthedRequest, res) => {
  const db = getDb();
  const doc = db.doctors.find((d) => d.userId === req.session!.uid);
  if (!doc) {
    res.status(404).json({ error: 'Doctor profile not found' });
    return;
  }
  const iso = new Date().toISOString();
  if (typeof req.body.available === 'boolean') {
    doc.available = req.body.available;
  }
  if (typeof req.body.slotDurationMin === 'number') {
    doc.consultationDurationMin = Math.max(10, Math.min(60, req.body.slotDurationMin));
  }
  let avail = db.doctorAvailability.find((a) => a.doctorId === doc.id);
  if (!avail) {
    avail = {
      id: newId('avail'),
      doctorId: doc.id,
      workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      startTime: '09:00',
      endTime: '17:00',
      slotDurationMin: doc.consultationDurationMin,
      blockedDates: [],
      timezone: 'Asia/Kolkata',
      updatedAt: iso,
    };
    db.doctorAvailability.push(avail);
  }
  if (Array.isArray(req.body.workingDays)) avail.workingDays = req.body.workingDays;
  if (typeof req.body.startTime === 'string') avail.startTime = req.body.startTime;
  if (typeof req.body.endTime === 'string') avail.endTime = req.body.endTime;
  if (typeof req.body.breakStart === 'string') avail.breakStart = req.body.breakStart;
  if (typeof req.body.breakEnd === 'string') avail.breakEnd = req.body.breakEnd;
  if (typeof req.body.slotDurationMin === 'number') avail.slotDurationMin = doc.consultationDurationMin;
  if (Array.isArray(req.body.blockedDates)) avail.blockedDates = req.body.blockedDates;
  avail.updatedAt = iso;
  saveDb();
  broadcastEvent('availability:updated', { doctorId: doc.id, available: doc.available });
  res.json({ ok: true, available: doc.available, availability: avail });
});

app.post('/api/doctor/slots', requireAuth, requireRole(['doctor']), (req: AuthedRequest, res) => {
  const schema = z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    time: z.string().regex(/^\d{2}:\d{2}$/),
    durationMin: z.coerce.number().min(10).max(60).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid date (YYYY-MM-DD) and time (HH:mm).' });
    return;
  }
  const db = getDb();
  const doc = db.doctors.find((d) => d.userId === req.session!.uid);
  if (!doc) {
    res.status(404).json({ error: 'Doctor profile not found' });
    return;
  }
  const duplicate = db.appointmentSlots.find(
    (s) => s.doctorId === doc.id && s.date === parsed.data.date && s.time === parsed.data.time
  );
  if (duplicate) {
    res.status(409).json({ error: 'This appointment slot already exists.' });
    return;
  }
  const slot: AppointmentSlot = {
    id: newId('slot'),
    doctorId: doc.id,
    date: parsed.data.date,
    time: parsed.data.time,
    durationMin: parsed.data.durationMin || doc.consultationDurationMin || 15,
    booked: false,
    createdAt: new Date().toISOString(),
  };
  db.appointmentSlots.push(slot);
  saveDb();
  broadcastEvent('availability:updated', { doctorId: doc.id, slotAdded: slot });
  res.json({ ok: true, slot });
});

app.delete('/api/doctor/slots/:slotId', requireAuth, requireRole(['doctor']), (req: AuthedRequest, res) => {
  const db = getDb();
  const doc = db.doctors.find((d) => d.userId === req.session!.uid);
  const idx = db.appointmentSlots.findIndex((s) => s.id === req.params.slotId && s.doctorId === doc?.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Slot not found.' });
    return;
  }
  if (db.appointmentSlots[idx].booked) {
    res.status(400).json({ error: 'Booked slots cannot be removed.' });
    return;
  }
  db.appointmentSlots.splice(idx, 1);
  saveDb();
  broadcastEvent('availability:updated', { doctorId: doc?.id, slotRemoved: req.params.slotId });
  res.json({ ok: true });
});

// ======================== ASHA WORKER PATIENT MANAGEMENT ========================
app.get('/api/worker/patients', requireAuth, requireRole(['health_worker']), (req: AuthedRequest, res) => {
  const db = getDb();
  const hw = db.healthWorkers.find((w) => w.userId === req.session!.uid);
  if (!hw) {
    res.status(404).json({ error: 'Health worker profile not found' });
    return;
  }
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const patients = db.patients
    .filter((p) => p.assignedWorkerId === hw.id)
    .filter((p) => !q || p.fullName.toLowerCase().includes(q) || p.patientCode.toLowerCase().includes(q))
    .map((p) => {
      const pConsults = db.consultations
        .filter((c) => c.patientId === p.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const nextFollow = db.followUpReminders
        .filter((f) => f.patientId === p.id && !f.completed)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
      return {
        ...p,
        lastConsultation: pConsults[0]?.slotDate || null,
        nextFollowUp: nextFollow?.dueDate || null,
        totalConsultations: pConsults.length,
      };
    });
  res.json({ ok: true, patients });
});

app.post('/api/worker/patients', requireAuth, requireRole(['health_worker']), (req: AuthedRequest, res) => {
  const schema = z.object({
    fullName: z.string().trim().min(2, 'Patient name is required.').max(120),
    age: z.coerce.number().min(0).max(125),
    address: z.string().trim().min(3, 'Address is required.').max(300),
    gender: z.string().trim().max(24).optional(),
    emergencyContact: z.string().trim().max(40).optional(),
    mobile: z.string().trim().max(15).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid patient details.' });
    return;
  }
  const db = getDb();
  const hw = db.healthWorkers.find((w) => w.userId === req.session!.uid);
  if (!hw) {
    res.status(404).json({ error: 'Health worker profile not found' });
    return;
  }
  const iso = new Date().toISOString();
  const patientId = newId('pat');
  const patientCode = nextPatientCode();
  const patient = {
    id: patientId,
    patientCode,
    assignedWorkerId: hw.id,
    fullName: parsed.data.fullName,
    age: parsed.data.age,
    address: parsed.data.address,
    gender: parsed.data.gender || undefined,
    emergencyContact: parsed.data.emergencyContact || undefined,
    mobile: parsed.data.mobile || undefined,
    assisted: true,
    createdAt: iso,
    updatedAt: iso,
  };
  db.patients.unshift(patient);
  db.workerPatientAssignments.push({
    id: newId('wpa'),
    workerId: hw.id,
    patientId,
    patientCode,
    assignedAt: iso,
    active: true,
  });
  logAudit(req.session!.uid, 'health_worker', 'REGISTER_ASSISTED_PATIENT', 'patient', patientId, patientCode);
  saveDb();
  res.json({ ok: true, patient });
});

app.post('/api/worker/patients/verify', requireAuth, requireRole(['health_worker']), (req: AuthedRequest, res) => {
  const schema = z.object({
    patientCode: z.string().trim().min(4),
    fullName: z.string().trim().min(2),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter both Patient ID and Patient Name.' });
    return;
  }
  const db = getDb();
  const hw = db.healthWorkers.find((w) => w.userId === req.session!.uid);
  const patient = db.patients.find(
    (p) =>
      p.assignedWorkerId === hw?.id &&
      p.patientCode.toLowerCase() === parsed.data.patientCode.toLowerCase() &&
      p.fullName.toLowerCase() === parsed.data.fullName.toLowerCase()
  );
  if (!patient) {
    res.status(404).json({ error: 'No authorized patient matches that Patient ID and Name under your account.' });
    return;
  }
  res.json({ ok: true, patient });
});

// ======================== CONSULTATIONS ========================
app.post('/api/consultations', requireAuth, requireRole(['patient', 'health_worker']), (req: AuthedRequest, res) => {
  const schema = z.object({
    patientId: z.string().trim().min(1),
    doctorId: z.string().trim().min(1),
    slotId: z.string().trim().optional(),
    slotDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    slotTime: z.string().regex(/^\d{2}:\d{2}$/),
    symptoms: z.string().trim().min(3).max(4000),
    duration: z.string().trim().max(120).optional(),
    severity: z.string().trim().max(60).optional(),
    additionalInfo: z.string().trim().max(1000).optional(),
    language: z.string().trim().max(20).default('en'),
    symptomAssessmentId: z.string().trim().optional(),
    symptomSummary: z.string().trim().max(2000).optional(),
    priority: z.enum(['emergency', 'high', 'moderate', 'routine', 'unclassified']).default('unclassified'),
    redFlagDetected: z.boolean().default(false),
    attachedReportIds: z.array(z.string()).max(10).default([]),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Incomplete consultation details.' });
    return;
  }

  const session = req.session!;
  if (!canAccessPatient(session, parsed.data.patientId)) {
    res.status(403).json({ error: 'You are not authorized to submit a consultation for this patient.' });
    return;
  }

  const db = getDb();
  const patient = db.patients.find((p) => p.id === parsed.data.patientId)!;
  const doctor = db.doctors.find((d) => d.id === parsed.data.doctorId);
  if (!doctor) {
    res.status(404).json({ error: 'Selected doctor not found.' });
    return;
  }

  // Atomic double-booking check
  let slot: AppointmentSlot | undefined;
  if (parsed.data.slotId) {
    slot = db.appointmentSlots.find((s) => s.id === parsed.data.slotId && s.doctorId === doctor.id);
    if (!slot) {
      res.status(404).json({ error: 'Selected appointment slot no longer exists.' });
      return;
    }
    if (slot.booked) {
      res.status(409).json({ error: 'This slot was just booked by another patient. Please pick another time.' });
      return;
    }
  }

  const iso = new Date().toISOString();
  const hw = session.role === 'health_worker' ? db.healthWorkers.find((w) => w.userId === session.uid) : null;
  const redFlag = parsed.data.redFlagDetected || detectRedFlagsLocally(parsed.data.symptoms);
  const priority: PriorityLevel = redFlag ? 'emergency' : parsed.data.priority;
  // TRUSTED BACKEND FEE SNAPSHOT: always read fee from doctor's stored DB profile (never trust client input)
  const lockedFee = resolveDoctorFee(doctor);
  const paymentFields = getInitialPaymentFields(lockedFee);

  const consultationId = newId('con');
  const consultation: ConsultationRecord = {
    id: consultationId,
    consultationCode: nextConsultationCode(),
    consultationType: 'ONLINE',
    patientId: patient.id,
    patientName: patient.fullName,
    patientCode: patient.patientCode,
    patientAge: patient.age,
    workerId: hw?.id || patient.assignedWorkerId,
    doctorId: doctor.id,
    doctorName: doctor.fullName,
    doctorSpecialization: doctor.specialization,
    slotId: slot?.id,
    slotDate: parsed.data.slotDate,
    slotTime: parsed.data.slotTime,
    symptoms: parsed.data.symptoms,
    duration: parsed.data.duration,
    severity: parsed.data.severity,
    additionalInfo: parsed.data.additionalInfo,
    language: parsed.data.language,
    symptomAssessmentId: parsed.data.symptomAssessmentId,
    symptomSummary: parsed.data.symptomSummary,
    priority,
    redFlagDetected: redFlag,
    status: 'pending',
    attachedReportIds: parsed.data.attachedReportIds.filter((id) =>
      db.medicalReports.some((r) => r.id === id && r.patientId === patient.id)
    ),
    ...paymentFields,
    createdAt: iso,
    updatedAt: iso,
  };

  if (slot) {
    slot.booked = true;
    slot.consultationId = consultationId;
  }

  db.consultations.unshift(consultation);
  db.consultationRequests.unshift(consultation);

  const docNtf = pushNotification({
    recipientId: doctor.userId,
    recipientRole: 'doctor',
    type: redFlag ? 'emergency_flag' : 'consultation_request',
    title: redFlag ? 'Priority Emergency Flag Request' : 'New consultation request',
    body: `${patient.fullName} (${patient.patientCode}) requested ${parsed.data.slotDate} at ${parsed.data.slotTime}.`,
    patientName: patient.fullName,
    patientCode: patient.patientCode,
    doctorName: doctor.fullName,
    consultationId,
    link: '/doctor/requests',
  });

  const requesterNtf = pushNotification({
    recipientId: session.uid,
    recipientRole: session.role,
    type: 'consultation_request',
    title: 'Consultation request submitted',
    body: `Patient: ${patient.fullName} (${patient.patientCode}) · Sent to ${doctor.fullName} for ${parsed.data.slotDate} at ${parsed.data.slotTime}.`,
    patientName: patient.fullName,
    patientCode: patient.patientCode,
    doctorName: doctor.fullName,
    consultationId,
    link: session.role === 'health_worker' ? `/health-worker/patient/${patient.id}` : '/patient/history',
  });

  logAudit(session.uid, session.role, 'CREATE_CONSULTATION', 'consultation', consultationId, consultation.consultationCode);
  saveDb();

  broadcastEvent('consultation:updated', consultation, [doctor.userId, session.uid, patient.userId || ''].filter(Boolean));
  broadcastEvent('notification:new', docNtf, [doctor.userId]);
  broadcastEvent('notification:new', requesterNtf, [session.uid]);
  broadcastEvent('availability:updated', { doctorId: doctor.id });

  res.json({ ok: true, consultation });
});

app.get('/api/consultations', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const session = req.session!;
  const patientFilter = typeof req.query.patientId === 'string' ? req.query.patientId : '';

  let list: ConsultationRecord[] = [];
  if (session.role === 'patient') {
    const p = db.patients.find((x) => x.userId === session.uid);
    list = p ? db.consultations.filter((c) => c.patientId === p.id) : [];
  } else if (session.role === 'health_worker') {
    const hw = db.healthWorkers.find((w) => w.userId === session.uid);
    list = hw ? db.consultations.filter((c) => c.workerId === hw.id) : [];
    if (patientFilter) list = list.filter((c) => c.patientId === patientFilter);
  } else if (session.role === 'doctor') {
    const doc = db.doctors.find((d) => d.userId === session.uid);
    list = doc ? sortConsultationQueue(db.consultations.filter((c) => c.doctorId === doc.id)) : [];
  }
  res.json({ ok: true, consultations: list });
});

app.get('/api/consultations/:id', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const c = db.consultations.find((x) => x.id === req.params.id);
  if (!c) {
    res.status(404).json({ error: 'Consultation not found.' });
    return;
  }
  const session = req.session!;
  const doc = db.doctors.find((d) => d.id === c.doctorId);
  const authorized =
    canAccessPatient(session, c.patientId) || (session.role === 'doctor' && doc?.userId === session.uid);
  if (!authorized) {
    res.status(403).json({ error: 'Unauthorized access to consultation.' });
    return;
  }
  const reports = db.medicalReports.filter((r) => c.attachedReportIds.includes(r.id));
  const summary = db.consultationSummaries.find((s) => s.consultationId === c.id) || null;
  const prescription = db.prescriptions.find((p) => p.consultationId === c.id) || null;
  const unlocked = isVideoRoomUnlocked(c);
  const paymentLocked = c.status === 'accepted' && !unlocked;
  const room = unlocked && c.roomId ? db.consultationRooms.find((r) => r.id === c.roomId) || null : null;
  res.json({
    ok: true,
    consultation: c,
    reports,
    summary,
    prescription,
    room,
    paymentLocked,
    devPaymentEnabled: isDevPaymentEnabled(),
  });
});

app.patch('/api/consultations/:id/decision', requireAuth, requireRole(['doctor']), (req: AuthedRequest, res) => {
  const schema = z.object({
    decision: z.enum(['accept', 'reject']),
    reason: z.string().trim().max(400).optional(),
    priorityOverride: z.enum(['emergency', 'high', 'moderate', 'routine', 'unclassified']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid decision payload.' });
    return;
  }
  const db = getDb();
  const doc = db.doctors.find((d) => d.userId === req.session!.uid);
  const c = db.consultations.find((x) => x.id === req.params.id);
  if (!c || !doc || c.doctorId !== doc.id) {
    res.status(403).json({ error: 'Unauthorized consultation access.' });
    return;
  }

  const iso = new Date().toISOString();
  if (parsed.data.priorityOverride) {
    c.priority = parsed.data.priorityOverride;
  }

  const patient = db.patients.find((p) => p.id === c.patientId);
  const worker = c.workerId ? db.healthWorkers.find((w) => w.id === c.workerId) : null;
  const recipients = [patient?.userId, worker?.userId].filter(Boolean) as string[];

  if (parsed.data.decision === 'accept') {
    c.status = 'accepted';
    // Preserve originally agreed consultation fee snapshot; initialize from doctor profile only if legacy record had none
    const snapFee =
      typeof c.consultationFee === 'number' && Number.isFinite(c.consultationFee) && c.consultationFee >= 0
        ? Math.round(c.consultationFee)
        : resolveDoctorFee(doc);
    c.consultationFee = snapFee;
    c.currency = 'INR';
    if (!c.paymentStatus || c.paymentStatus === 'NOT_REQUIRED') {
      c.paymentStatus = snapFee === 0 ? 'NOT_REQUIRED' : 'PENDING';
    }
    if (snapFee === 0) {
      c.paymentStatus = 'NOT_REQUIRED';
      c.paymentAmount = 0;
      c.paymentMode = 'FREE';
    }
    if (!c.roomId) {
      const roomId = newId('room');
      c.roomId = roomId;
      db.consultationRooms.push({
        id: roomId,
        consultationId: c.id,
        doctorId: doc.id,
        patientId: c.patientId,
        workerId: c.workerId,
        status: 'ready',
        createdAt: iso,
      });
    }
    for (const rid of recipients) {
      const isWorker = worker?.userId === rid;
      const body = buildAcceptedFeeNotificationBody({
        doctorName: doc.fullName,
        patientName: c.patientName,
        patientCode: c.patientCode,
        consultationFee: snapFee,
        isWorker,
      });
      const ntf = pushNotification({
        recipientId: rid,
        recipientRole: isWorker ? 'health_worker' : 'patient',
        type: snapFee > 0 ? 'payment_required' : 'accepted',
        title: snapFee > 0 ? `Consultation accepted — Pay ₹${snapFee}` : 'Consultation accepted',
        body,
        patientName: c.patientName,
        patientCode: c.patientCode,
        doctorName: doc.fullName,
        consultationId: c.id,
        link: snapFee > 0 ? (isWorker ? `/health-worker` : `/patient/dashboard`) : `/consultation/${c.id}`,
      });
      broadcastEvent('notification:new', ntf, [rid]);
    }
  } else {
    c.status = 'rejected';
    c.rejectionReason = parsed.data.reason || 'Doctor unavailable for this time slot.';
    // No payment is collected for rejected consultations
    if (c.paymentStatus !== 'PAID' && c.paymentStatus !== 'REFUNDED') {
      c.paymentStatus = 'NOT_REQUIRED';
    }
    if (c.slotId) {
      const slot = db.appointmentSlots.find((s) => s.id === c.slotId);
      if (slot) {
        slot.booked = false;
        slot.consultationId = undefined;
      }
    }
    for (const rid of recipients) {
      const isWorker = worker?.userId === rid;
      const ntf = pushNotification({
        recipientId: rid,
        recipientRole: isWorker ? 'health_worker' : 'patient',
        type: 'rejected',
        title: 'Consultation declined — please rebook',
        body: `Patient: ${c.patientName} (${c.patientCode}) · ${doc.fullName} could not accept this slot. No payment was collected. Your symptoms and reports are preserved for rebooking.`,
        patientName: c.patientName,
        patientCode: c.patientCode,
        doctorName: doc.fullName,
        consultationId: c.id,
        link: isWorker ? `/health-worker/patient/${c.patientId}` : `/patient/consult?rebook=${c.id}`,
      });
      broadcastEvent('notification:new', ntf, [rid]);
    }
  }

  c.updatedAt = iso;
  logAudit(req.session!.uid, 'doctor', `CONSULTATION_${parsed.data.decision.toUpperCase()}`, 'consultation', c.id);
  saveDb();
  broadcastEvent('consultation:updated', c, [doc.userId, ...recipients]);
  res.json({ ok: true, consultation: c });
});

// Development-only simulated payment endpoint (strictly disabled in production & isolated in simulatedPayments)
app.post('/api/consultations/:id/dev-pay', requireAuth, requireRole(['patient', 'health_worker']), (req: AuthedRequest, res) => {
  if (!isDevPaymentEnabled()) {
    res.status(403).json({ error: 'Simulated payments are disabled in production mode.' });
    return;
  }
  const schema = z.object({
    outcome: z.enum(['success', 'failed']).default('success'),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid simulated payment outcome.' });
    return;
  }

  const db = getDb();
  const session = req.session!;
  const c = db.consultations.find((x) => x.id === req.params.id);
  if (!c) {
    res.status(404).json({ error: 'Consultation not found.' });
    return;
  }
  if (!canAccessPatient(session, c.patientId)) {
    res.status(403).json({ error: 'You are not authorized to pay for this consultation.' });
    return;
  }
  if (c.status !== 'accepted') {
    res.status(400).json({ error: 'Payment is only available after the doctor accepts this consultation.' });
    return;
  }
  const fee = normalizeConsultationFee(c.consultationFee);
  if (fee <= 0) {
    res.status(400).json({ error: 'This consultation is free — no payment is required.' });
    return;
  }
  if (c.paymentStatus === 'PAID') {
    res.status(409).json({ error: 'This consultation has already been paid.' });
    return;
  }

  const iso = new Date().toISOString();
  const orderId = `DEV-ORD-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
  const paymentId = `DEV-SIM-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;

  const simRecord: SimulatedPaymentRecord = {
    id: newId('simpay'),
    consultationId: c.id,
    consultationCode: c.consultationCode,
    patientId: c.patientId,
    patientName: c.patientName,
    patientCode: c.patientCode,
    doctorId: c.doctorId,
    doctorName: c.doctorName,
    initiatedById: session.uid,
    initiatedByRole: session.role,
    amount: fee,
    currency: 'INR',
    outcome: parsed.data.outcome,
    paymentId,
    paymentOrderId: orderId,
    paymentMode: 'DEV_SIMULATED',
    isSimulatedPayment: true,
    createdAt: iso,
  };
  db.simulatedPayments.unshift(simRecord);

  c.paymentOrderId = orderId;
  c.paymentId = paymentId;
  c.paymentMode = 'DEV_SIMULATED';
  c.isSimulatedPayment = true;
  if (parsed.data.outcome === 'success') {
    c.paymentStatus = 'PAID';
    c.paymentAmount = fee;
    c.paidAt = iso;
  } else {
    c.paymentStatus = 'FAILED';
    c.paymentAmount = null;
    c.paidAt = null;
  }
  c.updatedAt = iso;

  const doc = db.doctors.find((d) => d.id === c.doctorId);
  const patient = db.patients.find((p) => p.id === c.patientId);
  const worker = c.workerId ? db.healthWorkers.find((w) => w.id === c.workerId) : null;
  const patientRecipients = [patient?.userId, worker?.userId].filter(Boolean) as string[];
  const allRecipients = [doc?.userId, ...patientRecipients].filter(Boolean) as string[];

  if (parsed.data.outcome === 'success') {
    for (const rid of patientRecipients) {
      const isWorker = worker?.userId === rid;
      const ntf = pushNotification({
        recipientId: rid,
        recipientRole: isWorker ? 'health_worker' : 'patient',
        type: 'payment_received',
        title: `Payment confirmed (Dev Simulated) — ₹${fee}`,
        body: isWorker
          ? `Patient: ${c.patientName} (${c.patientCode}) · Simulated payment of ₹${fee} succeeded. Video consultation with ${c.doctorName} is now unlocked.`
          : `Simulated payment of ₹${fee} succeeded. Your video consultation with ${c.doctorName} is now unlocked.`,
        patientName: c.patientName,
        patientCode: c.patientCode,
        doctorName: c.doctorName,
        consultationId: c.id,
        link: `/consultation/${c.id}`,
      });
      broadcastEvent('notification:new', ntf, [rid]);
    }
    if (doc) {
      const dNtf = pushNotification({
        recipientId: doc.userId,
        recipientRole: 'doctor',
        type: 'payment_received',
        title: 'Consultation fee paid (Dev Simulated)',
        body: `${c.patientName} (${c.patientCode}) completed simulated payment of ₹${fee}. Ready to join video consultation.`,
        patientName: c.patientName,
        patientCode: c.patientCode,
        doctorName: doc.fullName,
        consultationId: c.id,
        link: `/consultation/${c.id}`,
      });
      broadcastEvent('notification:new', dNtf, [doc.userId]);
    }
  } else {
    for (const rid of patientRecipients) {
      const isWorker = worker?.userId === rid;
      const ntf = pushNotification({
        recipientId: rid,
        recipientRole: isWorker ? 'health_worker' : 'patient',
        type: 'payment_failed',
        title: `Payment failed (Dev Simulated) — ₹${fee}`,
        body: isWorker
          ? `Patient: ${c.patientName} (${c.patientCode}) · Simulated payment failed. The video room remains locked until payment succeeds.`
          : `Simulated payment failed. Please retry paying ₹${fee} to unlock your video consultation with ${c.doctorName}.`,
        patientName: c.patientName,
        patientCode: c.patientCode,
        doctorName: c.doctorName,
        consultationId: c.id,
        link: isWorker ? '/health-worker' : '/patient/dashboard',
      });
      broadcastEvent('notification:new', ntf, [rid]);
    }
  }

  logAudit(
    session.uid,
    session.role,
    parsed.data.outcome === 'success' ? 'DEV_SIMULATED_PAYMENT_PAID' : 'DEV_SIMULATED_PAYMENT_FAILED',
    'consultation',
    c.id,
    `INR ${fee} (${paymentId})`
  );
  saveDb();
  broadcastEvent('consultation:updated', c, allRecipients);

  res.json({ ok: true, consultation: c, simulatedPayment: simRecord });
});

app.post('/api/consultations/:id/summary/approve', requireAuth, requireRole(['doctor']), (req: AuthedRequest, res) => {
  const db = getDb();
  const doc = db.doctors.find((d) => d.userId === req.session!.uid);
  const c = db.consultations.find((x) => x.id === req.params.id);
  if (!c || !doc || c.doctorId !== doc.id) {
    res.status(403).json({ error: 'Unauthorized consultation access.' });
    return;
  }
  const iso = new Date().toISOString();
  let s = db.consultationSummaries.find((x) => x.consultationId === c.id);
  if (!s) {
    s = {
      id: newId('csum'),
      consultationId: c.id,
      patientId: c.patientId,
      patientName: c.patientName,
      patientCode: c.patientCode,
      doctorId: doc.id,
      doctorName: doc.fullName,
      dateTime: `${c.slotDate} ${c.slotTime}`,
      symptoms: req.body.symptoms || c.symptoms,
      duration: req.body.duration || c.duration || '',
      medicalHistory: req.body.medicalHistory || '',
      doctorObservations: req.body.doctorObservations || '',
      discussionSummary: req.body.discussionSummary || '',
      medicalSuggestions: req.body.medicalSuggestions || '',
      medicationInstructions: req.body.medicationInstructions || '',
      recommendedFollowUpDate: req.body.recommendedFollowUpDate || '',
      needsConfirmation: [],
      approved: true,
      createdAt: iso,
      updatedAt: iso,
    };
    db.consultationSummaries.push(s);
  } else {
    s.symptoms = req.body.symptoms ?? s.symptoms;
    s.duration = req.body.duration ?? s.duration;
    s.medicalHistory = req.body.medicalHistory ?? s.medicalHistory;
    s.doctorObservations = req.body.doctorObservations ?? s.doctorObservations;
    s.discussionSummary = req.body.discussionSummary ?? s.discussionSummary;
    s.medicalSuggestions = req.body.medicalSuggestions ?? s.medicalSuggestions;
    s.medicationInstructions = req.body.medicationInstructions ?? s.medicationInstructions;
    s.recommendedFollowUpDate = req.body.recommendedFollowUpDate ?? s.recommendedFollowUpDate;
    s.approved = true;
    s.updatedAt = iso;
  }
  c.status = 'completed';
  c.updatedAt = iso;
  if (c.roomId) {
    const room = db.consultationRooms.find((r) => r.id === c.roomId);
    if (room) {
      room.status = 'ended';
      room.endedAt = iso;
    }
  }

  const patient = db.patients.find((p) => p.id === c.patientId);
  const worker = c.workerId ? db.healthWorkers.find((w) => w.id === c.workerId) : null;
  const recipients = [patient?.userId, worker?.userId].filter(Boolean) as string[];
  for (const rid of recipients) {
    const ntf = pushNotification({
      recipientId: rid,
      recipientRole: worker?.userId === rid ? 'health_worker' : 'patient',
      type: 'summary_ready',
      title: 'Consultation summary approved',
      body: `Patient: ${c.patientName} (${c.patientCode}) · Dr. ${doc.fullName} shared the approved consultation summary.`,
      patientName: c.patientName,
      patientCode: c.patientCode,
      doctorName: doc.fullName,
      consultationId: c.id,
      link: worker?.userId === rid ? `/health-worker/patient/${c.patientId}` : '/patient/history',
    });
    broadcastEvent('notification:new', ntf, [rid]);
  }
  saveDb();
  broadcastEvent('consultation:updated', c, [doc.userId, ...recipients]);
  res.json({ ok: true, summary: s, consultation: c });
});

app.post('/api/consultations/:id/consent', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const c = db.consultations.find((x) => x.id === req.params.id);
  if (!c) {
    res.status(404).json({ error: 'Consultation not found' });
    return;
  }
  if (req.authSource !== 'firebase') {
    const patient = db.patients.find((p) => p.id === c.patientId);
    const worker = c.workerId ? db.healthWorkers.find((w) => w.id === c.workerId) : null;
    const doctor = db.doctors.find((d) => d.id === c.doctorId);
    const uid = req.session!.uid;
    const isParticipant = patient?.userId === uid || worker?.userId === uid || doctor?.userId === uid;
    if (!isParticipant) {
      res.status(403).json({ error: 'Unauthorized: only consultation participants can record consent.' });
      return;
    }
  }
  const record = {
    id: newId('cns'),
    consultationId: c.id,
    participantId: req.session!.uid,
    participantRole: req.session!.role,
    type: 'transcription' as const,
    granted: Boolean(req.body.granted),
    timestamp: new Date().toISOString(),
  };
  db.consentRecords.push(record);
  logAudit(req.session!.uid, req.session!.role, record.granted ? 'CONSENT_GRANTED' : 'CONSENT_DECLINED', 'consultation', c.id);
  saveDb();
  res.json({ ok: true, consent: record });
});

// ======================== MEDICAL REPORTS ========================
const ALLOWED_MIME_EXT: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

app.post('/api/reports/upload', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    patientId: z.string().trim().min(1),
    name: z.string().trim().min(1).max(200),
    category: z.enum([
      'Blood Test',
      'ECG',
      'X-Ray',
      'MRI',
      'CT Scan',
      'Laboratory Report',
      'Previous Prescription',
      'Other Documents',
    ]),
    mimeType: z.string().trim(),
    dataBase64: z.string().min(10),
    consultationId: z.string().trim().optional(),
    source: z.enum(['uploaded', 'external_prescription']).default('uploaded'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid document payload.' });
    return;
  }
  if (req.authSource !== 'firebase' && !canAccessPatient(req.session!, parsed.data.patientId)) {
    res.status(403).json({ error: 'Unauthorized report upload.' });
    return;
  }
  const ext = ALLOWED_MIME_EXT[parsed.data.mimeType];
  if (!ext) {
    res.status(400).json({ error: 'Only PDF, JPEG, PNG, or WebP documents are supported.' });
    return;
  }

  const base64Body = parsed.data.dataBase64.includes(',')
    ? parsed.data.dataBase64.split(',')[1]
    : parsed.data.dataBase64;
  const buffer = Buffer.from(base64Body, 'base64');
  if (buffer.byteLength > 5 * 1024 * 1024) {
    res.status(400).json({ error: 'Maximum file size is 5 MB.' });
    return;
  }

  const safeName = `${crypto.randomUUID()}${ext}`;
  const fullPath = path.resolve(UPLOADS_DIR, safeName);
  if (!fullPath.startsWith(UPLOADS_DIR + path.sep)) {
    res.status(400).json({ error: 'Invalid storage path.' });
    return;
  }
  fs.writeFileSync(fullPath, buffer);

  const db = getDb();
  const patient = db.patients.find((p) => p.id === parsed.data.patientId);
  const report: MedicalReportRecord = {
    id: newId('rep'),
    reportCode: nextReportCode(),
    patientId: patient?.id || parsed.data.patientId,
    patientCode: patient?.patientCode || '',
    name: parsed.data.name,
    category: parsed.data.category,
    mimeType: parsed.data.mimeType,
    sizeBytes: buffer.byteLength,
    storageKey: safeName,
    uploadedById: req.session!.uid,
    uploadedByRole: req.session!.role,
    consultationId: parsed.data.consultationId,
    source: parsed.data.source,
    createdAt: new Date().toISOString(),
  };
  db.medicalReports.unshift(report);
  logAudit(req.session!.uid, req.session!.role, 'UPLOAD_REPORT', 'report', report.id, report.category);
  saveDb();
  res.json({ ok: true, report });
});

app.get('/api/reports', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const session = req.session!;
  const patientFilter = typeof req.query.patientId === 'string' ? req.query.patientId : '';

  let list: MedicalReportRecord[] = [];
  if (session.role === 'patient') {
    const p = db.patients.find((x) => x.userId === session.uid);
    list = p ? db.medicalReports.filter((r) => r.patientId === p.id) : [];
  } else if (session.role === 'health_worker') {
    const hw = db.healthWorkers.find((w) => w.userId === session.uid);
    const ownedIds = new Set(db.patients.filter((p) => p.assignedWorkerId === hw?.id).map((p) => p.id));
    list = db.medicalReports.filter((r) => ownedIds.has(r.patientId));
    if (patientFilter) list = list.filter((r) => r.patientId === patientFilter);
  } else if (session.role === 'doctor') {
    const doc = db.doctors.find((d) => d.userId === session.uid);
    const patientIds = new Set(db.consultations.filter((c) => c.doctorId === doc?.id).map((c) => c.patientId));
    list = db.medicalReports.filter((r) => patientIds.has(r.patientId));
    if (patientFilter) list = list.filter((r) => r.patientId === patientFilter);
  }
  res.json({ ok: true, reports: list });
});

app.get('/api/reports/:id/download', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const report = db.medicalReports.find((r) => r.id === req.params.id);
  if (!report) {
    res.status(404).json({ error: 'Report not found.' });
    return;
  }
  const isFirebaseOwner = req.authSource === 'firebase' && report.uploadedById === req.session!.uid;
  if (!isFirebaseOwner && !canAccessPatient(req.session!, report.patientId)) {
    res.status(403).json({ error: 'Unauthorized report access.' });
    return;
  }
  const resolved = path.resolve(UPLOADS_DIR, path.basename(report.storageKey));
  if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Document file missing on server.' });
    return;
  }
  res.setHeader('Content-Type', report.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${report.name.replace(/[^a-zA-Z0-9._-]/g, '_')}"`);
  fs.createReadStream(resolved).pipe(res);
});

// ======================== PRESCRIPTIONS ========================
app.post('/api/prescriptions', requireAuth, requireRole(['doctor']), (req: AuthedRequest, res) => {
  const medSchema = z.object({
    name: z.string().trim().min(1),
    dosage: z.string().trim().min(1),
    frequency: z.string().trim().min(1),
    duration: z.string().trim().min(1),
    timing: z.string().trim().default('After food'),
    instructions: z.string().trim().default(''),
  });
  const schema = z.object({
    consultationId: z.string().trim().min(1),
    medications: z.array(medSchema).min(1, 'Add at least one medicine row.'),
    suggestions: z.string().trim().max(2000).default(''),
    lifestyle: z.string().trim().max(1000).default(''),
    recommendedTests: z.string().trim().max(1000).default(''),
    followUpRequired: z.boolean().default(false),
    followUpDays: z.coerce.number().min(1).max(180).optional(),
    approve: z.boolean().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid prescription.' });
    return;
  }

  const db = getDb();
  const doc = db.doctors.find((d) => d.userId === req.session!.uid);
  const c = db.consultations.find((x) => x.id === parsed.data.consultationId);
  if (!c || !doc || c.doctorId !== doc.id) {
    res.status(403).json({ error: 'Only the treating doctor can issue this prescription.' });
    return;
  }

  const iso = new Date().toISOString();
  const existing = db.prescriptions.find((p) => p.consultationId === c.id);
  const rxId = existing?.id || newId('rx');
  const meds: MedicationItem[] = parsed.data.medications.map((m) => ({
    id: newId('med'),
    prescriptionId: rxId,
    ...m,
  }));

  const followUpDate =
    parsed.data.followUpRequired && parsed.data.followUpDays
      ? computeFollowUpDate(iso, parsed.data.followUpDays)
      : undefined;

  const rx: PrescriptionRecord = {
    id: rxId,
    prescriptionCode: existing?.prescriptionCode || nextPrescriptionCode(),
    consultationId: c.id,
    patientId: c.patientId,
    patientName: c.patientName,
    patientCode: c.patientCode,
    doctorId: doc.id,
    doctorName: doc.fullName,
    doctorSpecialization: doc.specialization,
    workerId: c.workerId,
    medications: meds,
    suggestions: parsed.data.suggestions,
    lifestyle: parsed.data.lifestyle,
    recommendedTests: parsed.data.recommendedTests,
    followUpRequired: parsed.data.followUpRequired,
    followUpDays: parsed.data.followUpDays,
    followUpDate,
    status: parsed.data.approve ? 'approved' : 'draft',
    source: 'aarogya',
    issuedAt: parsed.data.approve ? iso : existing?.issuedAt,
    createdAt: existing?.createdAt || iso,
    updatedAt: iso,
  };

  if (existing) {
    Object.assign(existing, rx);
  } else {
    db.prescriptions.unshift(rx);
  }
  db.medications = db.medications.filter((m) => m.prescriptionId !== rxId).concat(meds);

  if (parsed.data.approve) {
    c.status = parsed.data.followUpRequired ? 'follow_up_required' : 'completed';
    c.updatedAt = iso;
    const patient = db.patients.find((p) => p.id === c.patientId);
    const worker = c.workerId ? db.healthWorkers.find((w) => w.id === c.workerId) : null;
    const recipients = [patient?.userId, worker?.userId].filter(Boolean) as string[];

    if (followUpDate && !db.followUpReminders.some((f) => f.consultationId === c.id && f.dueDate === followUpDate)) {
      db.followUpReminders.unshift({
        id: newId('fup'),
        consultationId: c.id,
        prescriptionId: rxId,
        patientId: c.patientId,
        patientName: c.patientName,
        patientCode: c.patientCode,
        doctorId: doc.id,
        doctorName: doc.fullName,
        workerId: c.workerId,
        recipientIds: recipients,
        dueDate: followUpDate,
        reason: `Follow-up after ${parsed.data.followUpDays} days`,
        notified: false,
        completed: false,
        createdAt: iso,
      });
    }

    for (const rid of recipients) {
      const ntf = pushNotification({
        recipientId: rid,
        recipientRole: worker?.userId === rid ? 'health_worker' : 'patient',
        type: 'prescription',
        title: 'Prescription received',
        body: `Patient Name: ${c.patientName} · Patient ID: ${c.patientCode} · Dr. ${doc.fullName} issued a digital prescription${followUpDate ? ` (follow-up on ${followUpDate})` : ''}.`,
        patientName: c.patientName,
        patientCode: c.patientCode,
        doctorName: doc.fullName,
        consultationId: c.id,
        link: worker?.userId === rid ? `/health-worker/patient/${c.patientId}` : '/patient/prescriptions',
      });
      broadcastEvent('notification:new', ntf, [rid]);
    }
    broadcastEvent('consultation:updated', c, [doc.userId, ...recipients]);
  }

  logAudit(req.session!.uid, 'doctor', parsed.data.approve ? 'APPROVE_PRESCRIPTION' : 'SAVE_PRESCRIPTION_DRAFT', 'prescription', rxId);
  saveDb();
  res.json({ ok: true, prescription: rx });
});

app.get('/api/prescriptions', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const session = req.session!;
  const patientFilter = typeof req.query.patientId === 'string' ? req.query.patientId : '';

  let list: PrescriptionRecord[] = [];
  if (session.role === 'patient') {
    const p = db.patients.find((x) => x.userId === session.uid);
    list = p ? db.prescriptions.filter((r) => r.patientId === p.id && r.status === 'approved') : [];
  } else if (session.role === 'health_worker') {
    const hw = db.healthWorkers.find((w) => w.userId === session.uid);
    const ownedIds = new Set(db.patients.filter((p) => p.assignedWorkerId === hw?.id).map((p) => p.id));
    list = db.prescriptions.filter((r) => ownedIds.has(r.patientId) && r.status === 'approved');
    if (patientFilter) list = list.filter((r) => r.patientId === patientFilter);
  } else if (session.role === 'doctor') {
    const doc = db.doctors.find((d) => d.userId === session.uid);
    list = doc ? db.prescriptions.filter((r) => r.doctorId === doc.id) : [];
  }
  res.json({ ok: true, prescriptions: list });
});

// ======================== FOLLOW-UPS & NOTIFICATIONS ========================
app.get('/api/follow-ups', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const session = req.session!;
  let list = db.followUpReminders;
  if (session.role === 'patient') {
    const p = db.patients.find((x) => x.userId === session.uid);
    list = p ? list.filter((f) => f.patientId === p.id) : [];
  } else if (session.role === 'health_worker') {
    const hw = db.healthWorkers.find((w) => w.userId === session.uid);
    list = hw ? list.filter((f) => f.workerId === hw.id) : [];
  } else if (session.role === 'doctor') {
    const doc = db.doctors.find((d) => d.userId === session.uid);
    list = doc ? list.filter((f) => f.doctorId === doc.id) : [];
  }
  res.json({ ok: true, followUps: list });
});

app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const list = db.notifications.filter((n) => n.recipientId === req.session!.uid);
  const unreadCount = list.filter((n) => !n.read).length;
  res.json({ ok: true, notifications: list, unreadCount });
});

app.patch('/api/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const n = db.notifications.find((x) => x.id === req.params.id && x.recipientId === req.session!.uid);
  if (n) {
    n.read = true;
    saveDb();
  }
  res.json({ ok: true });
});

app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  for (const n of db.notifications) {
    if (n.recipientId === req.session!.uid) n.read = true;
  }
  saveDb();
  res.json({ ok: true });
});

app.post('/api/doctor/slots/generate', requireAuth, requireRole(['doctor']), (req: AuthedRequest, res) => {
  const schema = z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    breakStart: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    breakEnd: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    durationMin: z.coerce.number().min(10).max(60).optional(),
    maxSlots: z.coerce.number().min(1).max(60).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid date (YYYY-MM-DD) and time schedule.' });
    return;
  }
  const db = getDb();
  const doc = db.doctors.find((d) => d.userId === req.session!.uid);
  if (!doc) {
    res.status(404).json({ error: 'Doctor profile not found.' });
    return;
  }
  const durationMin = parsed.data.durationMin || doc.opConsultationDurationMin || doc.consultationDurationMin || 15;
  const times = generateDailySlotTimes({
    startTime: parsed.data.startTime || doc.opStartTime || '09:00',
    endTime: parsed.data.endTime || doc.opEndTime || '17:00',
    breakStart: parsed.data.breakStart || doc.opBreakStart,
    breakEnd: parsed.data.breakEnd || doc.opBreakEnd,
    durationMin,
    maxSlots: parsed.data.maxSlots || doc.maxDailyOpAppointments || 30,
  });
  const created: AppointmentSlot[] = [];
  for (const time of times) {
    const exists = db.appointmentSlots.some(
      (s) => s.doctorId === doc.id && s.date === parsed.data.date && s.time === time
    );
    if (exists) continue;
    const slot: AppointmentSlot = {
      id: newId('slot'),
      doctorId: doc.id,
      hospitalId: doc.hospitalId,
      consultationType: 'BOTH',
      date: parsed.data.date,
      time,
      durationMin,
      booked: false,
      createdAt: new Date().toISOString(),
    };
    db.appointmentSlots.push(slot);
    created.push(slot);
  }
  saveDb();
  broadcastEvent('availability:updated', { doctorId: doc.id, generated: created.length });
  res.json({ ok: true, createdCount: created.length, slots: created });
});

// ======================== EXPLICIT OPTIONAL HACKATHON SAMPLE DATA ========================
app.post('/api/dev/load-sample-data', requireAuth, (_req, res) => {
  const result = loadHackathonSampleData();
  res.json({ ok: true, ...result });
});

// ======================== VITE / STATIC SERVING ========================
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Aarogya full-stack server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Aarogya server:', err);
  process.exit(1);
});
