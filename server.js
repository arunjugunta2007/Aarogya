// server.ts
import "dotenv/config";
import crypto2 from "crypto";
import fs2 from "fs";
import http from "http";
import path2 from "path";
import express from "express";
import { WebSocketServer, WebSocket } from "ws";
import { z } from "zod";
import { initializeApp as initAdminApp, getApps as getAdminApps, getApp as getAdminApp } from "firebase-admin/app";
import { getAuth as getAdminAuth } from "firebase-admin/auth";

// firebase-applet-config.json
var firebase_applet_config_default = {
  projectId: "leafy-edge-q2w8r",
  appId: "1:268888331896:web:16de18a9b4eb4a287ebf8d",
  apiKey: "AIzaSyDoU5oXakaIq9EPnWpG3i2h3zbP_AFyoY8",
  authDomain: "leafy-edge-q2w8r.firebaseapp.com",
  firestoreDatabaseId: "ai-studio-01c48a25-0861-47dd-8d7b-6819e475bda3",
  storageBucket: "leafy-edge-q2w8r.firebasestorage.app",
  messagingSenderId: "268888331896",
  measurementId: "",
  oAuthClientId: "268888331896-9529v46anos51hvuprf5jsc063h513o5.apps.googleusercontent.com",
  recaptchaSiteKey: ""
};

// server/store.ts
import crypto from "crypto";
import fs from "fs";
import path from "path";

// src/utils/triage.ts
var PRIORITY_RANK = {
  emergency: 0,
  high: 1,
  moderate: 2,
  routine: 3,
  unclassified: 4
};
function sortConsultationQueue(items) {
  return [...items].sort((a, b) => {
    const pa = PRIORITY_RANK[a.priority] ?? 4;
    const pb = PRIORITY_RANK[b.priority] ?? 4;
    if (pa !== pb) return pa - pb;
    const slotA = `${a.slotDate || "9999-99-99"} ${a.slotTime || "99:99"}`;
    const slotB = `${b.slotDate || "9999-99-99"} ${b.slotTime || "99:99"}`;
    if (slotA !== slotB) return slotA.localeCompare(slotB);
    return a.createdAt.localeCompare(b.createdAt);
  });
}
function isValidIndianMobile(digits) {
  const cleaned = digits.replace(/\D/g, "");
  return /^[6-9]\d{9}$/.test(cleaned);
}
function normalizeIndianMobile(input) {
  const cleaned = input.replace(/\D/g, "");
  const ten = cleaned.length === 12 && cleaned.startsWith("91") ? cleaned.slice(2) : cleaned;
  return ten.length === 10 ? `+91${ten}` : `+91${ten}`;
}
function generatePatientCodeFromSeq(seq) {
  const padded = String(Math.max(10001, seq));
  return `AR-${padded}`;
}
function computeFollowUpDate(consultationDateIso, daysAfter) {
  const base = new Date(consultationDateIso);
  if (Number.isNaN(base.getTime())) {
    const today = /* @__PURE__ */ new Date();
    today.setDate(today.getDate() + Math.max(1, Math.floor(daysAfter)));
    return today.toISOString().slice(0, 10);
  }
  const target = new Date(base);
  target.setDate(target.getDate() + Math.max(1, Math.floor(daysAfter)));
  return target.toISOString().slice(0, 10);
}
function detectRedFlagsLocally(text) {
  const lower = text.toLowerCase();
  const terms = [
    "chest pain",
    "difficulty breathing",
    "shortness of breath",
    "can't breathe",
    "unconscious",
    "seizure",
    "stroke",
    "paralysis",
    "severe bleeding",
    "heavy bleeding",
    "suicidal",
    "poison",
    "heart attack",
    "choking",
    "slurred speech",
    "\u0C1B\u0C3E\u0C24\u0C40 \u0C28\u0C4A\u0C2A\u0C4D\u0C2A\u0C3F",
    "\u0C0A\u0C2A\u0C3F\u0C30\u0C3F \u0C06\u0C21\u0C1F\u0C02 \u0C32\u0C47\u0C26\u0C41",
    "\u0C38\u0C4D\u0C2A\u0C43\u0C39 \u0C24\u0C2A\u0C4D\u0C2A\u0C21\u0C02",
    "\u0C24\u0C40\u0C35\u0C4D\u0C30 \u0C30\u0C15\u0C4D\u0C24\u0C38\u0C4D\u0C30\u0C3E\u0C35\u0C02",
    "\u0C2B\u0C3F\u0C1F\u0C4D\u0C38\u0C4D",
    "\u0C2A\u0C15\u0C4D\u0C37\u0C35\u0C3E\u0C24\u0C02"
  ];
  return terms.some((term) => lower.includes(term));
}

// src/utils/op.ts
function defaultPaymentFields(fee) {
  const safeFee = typeof fee === "number" && Number.isFinite(fee) && fee >= 0 ? Math.round(fee) : 0;
  return {
    consultationFee: safeFee,
    currency: "INR",
    paymentStatus: safeFee === 0 ? "NOT_COLLECTED" : "NOT_COLLECTED",
    paymentMethod: null,
    paymentOrderId: null,
    paymentTransactionId: null,
    paidAt: null,
    refundStatus: null
  };
}
function formatOpNumber(year, seq) {
  const safeYear = Math.max(2024, Math.floor(year));
  const safeSeq = Math.max(1, Math.floor(seq));
  return `OP-${safeYear}-${String(safeSeq).padStart(6, "0")}`;
}
function formatBookingId(seq) {
  const safeSeq = Math.max(1, Math.floor(seq));
  return `BK-${String(safeSeq).padStart(6, "0")}`;
}
function formatTokenNumber(seq) {
  const safeSeq = Math.max(1, Math.floor(seq));
  return String(safeSeq).padStart(3, "0");
}
function getTodayIST(now = /* @__PURE__ */ new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(now);
  const year = parts.find((p) => p.type === "year")?.value || "2026";
  const month = parts.find((p) => p.type === "month")?.value || "01";
  const day = parts.find((p) => p.type === "day")?.value || "01";
  return `${year}-${month}-${day}`;
}
function getCurrentTimeIST(now = /* @__PURE__ */ new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).formatToParts(now);
  const hour = parts.find((p) => p.type === "hour")?.value || "00";
  const minute = parts.find((p) => p.type === "minute")?.value || "00";
  return `${hour === "24" ? "00" : hour}:${minute}`;
}
function getYearIST(now = /* @__PURE__ */ new Date()) {
  return Number(getTodayIST(now).slice(0, 4)) || now.getUTCFullYear();
}
function isSlotInPastIST(date, time, now = /* @__PURE__ */ new Date()) {
  const today = getTodayIST(now);
  if (date < today) return true;
  if (date > today) return false;
  const nowTime = getCurrentTimeIST(now);
  return time <= nowTime;
}
function calculateDistanceKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => deg * Math.PI / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}
function parseTokenSeq(item) {
  if (typeof item.tokenSeq === "number" && Number.isFinite(item.tokenSeq)) return item.tokenSeq;
  const parsed = Number(String(item.tokenNumber || "").replace(/\D/g, ""));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 999999;
}
function computeQueueStats(appointments, targetAppointmentId, consultationDurationMin = 15) {
  const safeDuration = Math.max(5, Math.min(60, Math.round(consultationDurationMin || 15)));
  const withToken = appointments.filter((a) => Boolean(a.tokenNumber)).sort((a, b) => parseTokenSeq(a) - parseTokenSeq(b));
  const target = withToken.find((a) => a.id === targetAppointmentId);
  const inConsultation = withToken.find(
    (a) => a.queueStatus === "in_consultation" || a.queueStatus === "called"
  );
  const waiting = withToken.filter(
    (a) => a.queueStatus === "waiting"
  );
  const completed = withToken.filter(
    (a) => a.queueStatus === "completed" || a.bookingStatus === "completed" || a.status === "completed"
  );
  const currentServing = inConsultation || waiting[0] || completed[completed.length - 1] || null;
  const targetSeq = target ? parseTokenSeq(target) : 999999;
  let patientsAhead = 0;
  if (target) {
    if (target.queueStatus === "in_consultation" || target.queueStatus === "called" || target.queueStatus === "completed") {
      patientsAhead = 0;
    } else {
      patientsAhead = waiting.filter((w) => w.id !== target.id && parseTokenSeq(w) < targetSeq).length;
      if (inConsultation && inConsultation.id !== target.id) {
        patientsAhead += 1;
      }
    }
  }
  return {
    yourToken: target?.tokenNumber || null,
    currentServingToken: currentServing?.tokenNumber || null,
    patientsAhead,
    estimatedWaitMin: target?.queueStatus === "completed" ? 0 : patientsAhead * safeDuration,
    queueStatus: target?.queueStatus || "not_checked_in",
    waitingCount: waiting.length,
    completedCount: completed.length
  };
}
function timeToMinutes(hhmm) {
  const [h, m] = String(hhmm || "00:00").split(":").map((x) => Number(x));
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}
function minutesToTime(total) {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.floor(total)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
function generateDailySlotTimes(opts) {
  const start = timeToMinutes(opts.startTime);
  const end = timeToMinutes(opts.endTime);
  const step = Math.max(10, Math.min(60, Math.round(opts.durationMin || 15)));
  const brkStart = opts.breakStart ? timeToMinutes(opts.breakStart) : -1;
  const brkEnd = opts.breakEnd ? timeToMinutes(opts.breakEnd) : -1;
  const max = opts.maxSlots && opts.maxSlots > 0 ? Math.min(60, Math.floor(opts.maxSlots)) : 40;
  const times = [];
  for (let cur = start; cur + step <= end && times.length < max; cur += step) {
    if (brkStart >= 0 && brkEnd > brkStart && cur < brkEnd && cur + step > brkStart) {
      continue;
    }
    times.push(minutesToTime(cur));
  }
  return times;
}
function normalizeHospitalKey(name, city) {
  const base = `${name || "hospital"}-${city || ""}`.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 48);
  return `hosp_${base || "general"}`;
}

// server/store.ts
var DATA_DIR = path.resolve(process.cwd(), "data");
var DB_FILE = path.join(DATA_DIR, "aarogya-db.json");
var UPLOADS_DIR = path.join(DATA_DIR, "uploads");
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}
var SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
function createEmptyDb() {
  return {
    seq: {
      patient: 10001,
      consultation: 5001,
      report: 2001,
      prescription: 3001,
      op: 1,
      booking: 1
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
    auditLogs: []
  };
}
var dbState = loadDb();
function loadDb() {
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, "utf-8");
      const parsed = JSON.parse(raw);
      const base = createEmptyDb();
      return {
        ...base,
        ...parsed,
        seq: {
          ...base.seq,
          ...parsed.seq || {},
          op: Number(parsed.seq?.op || 1),
          booking: Number(parsed.seq?.booking || 1)
        },
        hospitals: Array.isArray(parsed.hospitals) ? parsed.hospitals : [],
        opAppointments: Array.isArray(parsed.opAppointments) ? parsed.opAppointments : [],
        opQueues: Array.isArray(parsed.opQueues) ? parsed.opQueues : [],
        opTokenCounters: Array.isArray(parsed.opTokenCounters) ? parsed.opTokenCounters : [],
        opCheckIns: Array.isArray(parsed.opCheckIns) ? parsed.opCheckIns : []
      };
    }
  } catch (err) {
    console.error("Failed to read Aarogya DB, starting fresh:", err);
  }
  return createEmptyDb();
}
function saveDb() {
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(dbState, null, 2), "utf-8");
  fs.renameSync(tmpFile, DB_FILE);
}
function getDb() {
  return dbState;
}
function newId(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString("hex")}`;
}
function nextPatientCode() {
  const code = generatePatientCodeFromSeq(dbState.seq.patient);
  dbState.seq.patient += 1;
  return code;
}
function nextConsultationCode() {
  const code = `AC-${dbState.seq.consultation}`;
  dbState.seq.consultation += 1;
  return code;
}
function nextReportCode() {
  const code = `MR-${dbState.seq.report}`;
  dbState.seq.report += 1;
  return code;
}
function nextPrescriptionCode() {
  const code = `RX-${dbState.seq.prescription}`;
  dbState.seq.prescription += 1;
  return code;
}
function nextBookingId() {
  const seq = Number(dbState.seq.booking || 1);
  dbState.seq.booking = seq + 1;
  return formatBookingId(seq);
}
function nextOpNumber() {
  const seq = Number(dbState.seq.op || 1);
  dbState.seq.op = seq + 1;
  return formatOpNumber(getYearIST(), seq);
}
function nextDailyToken(doctorId, hospitalId, date) {
  const queueId = `${doctorId}_${hospitalId}_${date}`;
  const iso = (/* @__PURE__ */ new Date()).toISOString();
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
      updatedAt: iso
    };
    dbState.opQueues.push(queue);
  } else {
    queue.lastTokenSeq = Math.max(queue.lastTokenSeq, tokenSeq);
    queue.updatedAt = iso;
  }
  return { tokenSeq, tokenNumber, queueId };
}
function syncHospitalForDoctor(doc) {
  const iso = (/* @__PURE__ */ new Date()).toISOString();
  const hospId = doc.hospitalId || normalizeHospitalKey(doc.hospitalName, doc.city || doc.district);
  doc.hospitalId = hospId;
  let hospital = dbState.hospitals.find((h) => h.id === hospId);
  const hours = doc.opStartTime && doc.opEndTime ? `${doc.opStartTime} - ${doc.opEndTime}` : void 0;
  if (!hospital) {
    hospital = {
      id: hospId,
      name: doc.hospitalName || "Registered Clinic",
      hospitalType: doc.hospitalType || "Private",
      address: doc.hospitalAddress || doc.hospitalName || "",
      city: doc.city || "",
      district: doc.district || "",
      state: doc.state || "Andhra Pradesh",
      pincode: doc.pincode || "",
      latitude: doc.latitude,
      longitude: doc.longitude,
      workingHours: hours,
      specialties: [doc.department || doc.specialization].filter(Boolean),
      registeredDoctorIds: [doc.id],
      participating: true,
      createdAt: iso,
      updatedAt: iso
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
    if (typeof doc.latitude === "number") hospital.latitude = doc.latitude;
    if (typeof doc.longitude === "number") hospital.longitude = doc.longitude;
    if (hours) hospital.workingHours = hours;
    const spec = doc.department || doc.specialization;
    if (spec && !hospital.specialties.includes(spec)) hospital.specialties.push(spec);
    if (!hospital.registeredDoctorIds.includes(doc.id)) hospital.registeredDoctorIds.push(doc.id);
    hospital.updatedAt = iso;
  }
  return hospital;
}
function generateOpaqueQrReference() {
  return `AAR-${crypto.randomBytes(12).toString("base64url")}`;
}
function logAudit(actorId, actorRole, action, entityType, entityId, detail) {
  const record = {
    id: newId("aud"),
    actorId,
    actorRole,
    action,
    entityType,
    entityId,
    detail,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  dbState.auditLogs.push(record);
  if (dbState.auditLogs.length > 500) {
    dbState.auditLogs = dbState.auditLogs.slice(-500);
  }
  return record;
}
function pushNotification(input) {
  const notification = {
    ...input,
    id: newId("ntf"),
    read: false,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  dbState.notifications.unshift(notification);
  return notification;
}
var otpChallenges = /* @__PURE__ */ new Map();
function hashOtp(mobile, code) {
  return crypto.createHmac("sha256", SESSION_SECRET).update(`${mobile}:${code}`).digest("hex");
}
function createOtpChallenge(mobile, role, mode, payload) {
  const key = `${role}:${mobile}`;
  const existing = otpChallenges.get(key);
  const now = Date.now();
  if (existing && now < existing.resendAfter) {
    const retryAfterSec = Math.ceil((existing.resendAfter - now) / 1e3);
    return { ok: false, error: `Please wait ${retryAfterSec}s before requesting another OTP.`, retryAfterSec };
  }
  const code = String(crypto.randomInt(1e5, 999999));
  otpChallenges.set(key, {
    mobile,
    role,
    codeHash: hashOtp(mobile, code),
    devCode: code,
    expiresAt: now + 5 * 60 * 1e3,
    resendAfter: now + 30 * 1e3,
    attempts: 0,
    mode,
    payload
  });
  return {
    ok: true,
    devOtp: code,
    expiresInSec: 300,
    resendCooldownSec: 30
  };
}
function verifyOtpChallenge(mobile, role, code) {
  const key = `${role}:${mobile}`;
  const challenge = otpChallenges.get(key);
  if (!challenge) {
    return { ok: false, error: "No active OTP found for this mobile number. Please request a new OTP." };
  }
  if (Date.now() > challenge.expiresAt) {
    otpChallenges.delete(key);
    return { ok: false, error: "OTP has expired. Please request a new OTP." };
  }
  if (challenge.attempts >= 5) {
    otpChallenges.delete(key);
    return { ok: false, error: "Too many invalid attempts. Please request a new OTP." };
  }
  challenge.attempts += 1;
  const expected = Buffer.from(challenge.codeHash, "hex");
  const actual = Buffer.from(hashOtp(mobile, code.trim()), "hex");
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    return { ok: false, error: "Incorrect OTP. Please double-check the 6-digit code and try again." };
  }
  otpChallenges.delete(key);
  return { ok: true, challenge };
}
var revokedTokens = /* @__PURE__ */ new Set();
function issueSessionToken(uid, role) {
  const payload = {
    uid,
    role,
    iat: Date.now(),
    exp: Date.now() + 7 * 24 * 60 * 60 * 1e3,
    // 7 days
    jti: crypto.randomBytes(12).toString("hex")
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(body).digest("base64url");
  return `${body}.${sig}`;
}
function verifySessionToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto.createHmac("sha256", SESSION_SECRET).update(body).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf-8"));
    if (!payload.uid || !payload.role || Date.now() > payload.exp) return null;
    if (revokedTokens.has(payload.jti)) return null;
    return payload;
  } catch {
    return null;
  }
}
function revokeSessionToken(token) {
  const parsed = verifySessionToken(token);
  if (parsed) {
    revokedTokens.add(parsed.jti);
  }
}
function sweepDueFollowUpReminders() {
  const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const emitted = [];
  for (const reminder of dbState.followUpReminders) {
    if (!reminder.notified && !reminder.completed && reminder.dueDate <= today) {
      reminder.notified = true;
      for (const recipientId of reminder.recipientIds) {
        const isWorker = dbState.healthWorkers.some((w) => w.userId === recipientId || w.id === recipientId);
        const ntf = pushNotification({
          recipientId,
          recipientRole: isWorker ? "health_worker" : "patient",
          type: "follow_up",
          title: "Follow-up Reminder",
          body: `Patient Name: ${reminder.patientName} \xB7 Patient ID: ${reminder.patientCode}. Dr. ${reminder.doctorName} recommended a follow-up consultation today.`,
          patientName: reminder.patientName,
          patientCode: reminder.patientCode,
          doctorName: reminder.doctorName,
          consultationId: reminder.consultationId,
          link: isWorker ? `/health-worker/patient/${reminder.patientId}` : "/patient/consult"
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
function loadHackathonSampleData() {
  const now = /* @__PURE__ */ new Date();
  const today = now.toISOString().slice(0, 10);
  const tomorrowDate = new Date(now);
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrow = tomorrowDate.toISOString().slice(0, 10);
  if (dbState.doctors.some((d) => d.registrationNumber === "APMC-88241")) {
    return { seeded: false, message: "Sample hackathon doctors are already loaded." };
  }
  const doc1UserId = "usr_sample_doc1";
  const doc1Id = "doc_sample_1";
  const doc2UserId = "usr_sample_doc2";
  const doc2Id = "doc_sample_2";
  const ashaUserId = "usr_sample_asha1";
  const ashaId = "hw_sample_1";
  const iso = now.toISOString();
  dbState.users.push(
    { id: doc1UserId, role: "doctor", fullName: "Dr. Kavitha Reddy", mobile: "+919848011223", email: "kavitha.reddy@aarogya-sample.in", createdAt: iso, updatedAt: iso },
    { id: doc2UserId, role: "doctor", fullName: "Dr. Ramesh Naidu", mobile: "+919848044556", email: "ramesh.naidu@aarogya-sample.in", createdAt: iso, updatedAt: iso },
    { id: ashaUserId, role: "health_worker", fullName: "Lakshmi Devi", mobile: "+919848077889", createdAt: iso, updatedAt: iso }
  );
  const doc1 = {
    id: doc1Id,
    userId: doc1UserId,
    fullName: "Dr. Kavitha Reddy",
    mobile: "+919848011223",
    email: "kavitha.reddy@aarogya-sample.in",
    registrationNumber: "APMC-88241",
    medicalCouncil: "Andhra Pradesh Medical Council",
    specialization: "General Medicine",
    department: "General Medicine",
    qualifications: "MBBS, MD (Internal Medicine)",
    experienceYears: 9,
    hospitalId: "hosp_guntur_rural_telehealth",
    hospitalName: "Guntur Rural Telehealth Clinic (Sample)",
    hospitalAddress: "Main Road, Mangalagiri, Guntur District",
    hospitalType: "Government",
    city: "Mangalagiri",
    district: "Guntur",
    state: "Andhra Pradesh",
    pincode: "522503",
    latitude: 16.4307,
    longitude: 80.552,
    consultationMode: "both",
    opConsultationFee: 0,
    onlineConsultationFee: 0,
    opConsultationDurationMin: 15,
    maxDailyOpAppointments: 30,
    opWorkingDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    opStartTime: "09:00",
    opEndTime: "18:00",
    opBreakStart: "13:00",
    opBreakEnd: "14:00",
    languages: ["Telugu", "English"],
    verificationDocs: ["Sample verification record"],
    verificationStatus: "verified",
    available: true,
    consultationDurationMin: 15,
    createdAt: iso,
    updatedAt: iso
  };
  const doc2 = {
    id: doc2Id,
    userId: doc2UserId,
    fullName: "Dr. Ramesh Naidu",
    mobile: "+919848044556",
    email: "ramesh.naidu@aarogya-sample.in",
    registrationNumber: "TSMC-73190",
    medicalCouncil: "Telangana State Medical Council",
    specialization: "Pediatrics",
    department: "Pediatrics",
    qualifications: "MBBS, DCH",
    experienceYears: 12,
    hospitalId: "hosp_warangal_community_care",
    hospitalName: "Warangal Community Care (Sample)",
    hospitalAddress: "Hanamkonda Main Road, Warangal",
    hospitalType: "Private",
    city: "Warangal",
    district: "Warangal",
    state: "Telangana",
    pincode: "506001",
    latitude: 17.9689,
    longitude: 79.5941,
    consultationMode: "both",
    opConsultationFee: 250,
    onlineConsultationFee: 200,
    opConsultationDurationMin: 15,
    maxDailyOpAppointments: 25,
    opWorkingDays: ["Mon", "Tue", "Wed", "Thu", "Fri"],
    opStartTime: "10:00",
    opEndTime: "18:30",
    opBreakStart: "13:30",
    opBreakEnd: "14:30",
    languages: ["Telugu", "English", "Hindi"],
    verificationDocs: ["Sample verification record"],
    verificationStatus: "verified",
    available: true,
    consultationDurationMin: 15,
    createdAt: iso,
    updatedAt: iso
  };
  dbState.doctors.push(doc1, doc2);
  syncHospitalForDoctor(doc1);
  syncHospitalForDoctor(doc2);
  dbState.doctorAvailability.push(
    {
      id: newId("avail"),
      doctorId: doc1Id,
      workingDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
      startTime: "09:00",
      endTime: "17:00",
      breakStart: "13:00",
      breakEnd: "14:00",
      slotDurationMin: 15,
      blockedDates: [],
      timezone: "Asia/Kolkata",
      updatedAt: iso
    },
    {
      id: newId("avail"),
      doctorId: doc2Id,
      workingDays: ["Mon", "Tue", "Wed", "Thu", "Fri"],
      startTime: "10:00",
      endTime: "18:00",
      breakStart: "13:30",
      breakEnd: "14:30",
      slotDurationMin: 15,
      blockedDates: [],
      timezone: "Asia/Kolkata",
      updatedAt: iso
    }
  );
  const times = ["09:30", "10:00", "10:30", "11:00", "15:00", "16:00"];
  for (const date of [today, tomorrow]) {
    for (const time of times) {
      dbState.appointmentSlots.push({
        id: newId("slot"),
        doctorId: doc1Id,
        date,
        time,
        durationMin: 15,
        booked: false,
        createdAt: iso
      });
      dbState.appointmentSlots.push({
        id: newId("slot"),
        doctorId: doc2Id,
        date,
        time,
        durationMin: 15,
        booked: false,
        createdAt: iso
      });
    }
  }
  dbState.healthWorkers.push({
    id: ashaId,
    userId: ashaUserId,
    workerCode: "ASHA-GNT-042",
    fullName: "Lakshmi Devi",
    mobile: "+919848077889",
    village: "Mangalagiri",
    district: "Guntur",
    state: "Andhra Pradesh",
    verificationStatus: "verified",
    createdAt: iso,
    updatedAt: iso
  });
  logAudit("system", "system", "LOAD_SAMPLE_DATA", "database", "aarogya", "Explicitly loaded hackathon sample records");
  saveDb();
  return { seeded: true, message: "Sample verified doctors, slots, and ASHA worker loaded for hackathon testing." };
}

// server/ai.ts
import { GoogleGenAI } from "@google/genai";
function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    throw new Error("GEMINI_API_KEY is not configured in server environment secrets.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
}
async function analyzeSymptomsWithGemini(input) {
  const ai = getGeminiClient();
  const prompt = [
    `Patient-reported symptoms: ${input.symptoms}`,
    input.duration ? `Duration: ${input.duration}` : "",
    input.severity ? `Self-reported severity: ${input.severity}` : "",
    input.language ? `Reported language hint: ${input.language}` : "",
    input.additionalInfo ? `Additional notes: ${input.additionalInfo}` : ""
  ].filter(Boolean).join("\n");
  const interaction = await ai.interactions.create({
    model: "gemini-helium",
    input: prompt,
    store: false,
    system_instruction: "You are a careful clinical intake assistant for Aarogya, a rural telemedicine platform in India supporting Telugu and English. Extract symptoms, identify the language, summarize clearly in plain English (and keep original Telugu terms in parentheses when helpful), recommend relevant medical specialties for routing (e.g., General Medicine, Pediatrics, Cardiology, Gynecology, Dermatology, Orthopedics, ENT), classify advisory triage priority as one of: emergency, high, moderate, routine, unclassified. Set redFlagDetected to true for potential emergency warning signs (chest pain, difficulty breathing, unconsciousness, seizure, stroke signs, severe bleeding, poisoning, severe acute distress). CRITICAL: Never diagnose a disease, never prescribe medications, always set requiresClinicalReview to true, and list 2-4 helpful clarifying questions for the doctor.",
    generation_config: {
      thinking_level: "low"
    },
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          language: { type: "string" },
          symptoms: { type: "array", items: { type: "string" } },
          symptomSummary: { type: "string" },
          recommendedSpecialties: { type: "array", items: { type: "string" } },
          priority: {
            type: "string",
            enum: ["emergency", "high", "moderate", "routine", "unclassified"]
          },
          redFlagDetected: { type: "boolean" },
          requiresClinicalReview: { type: "boolean" },
          additionalQuestions: { type: "array", items: { type: "string" } }
        },
        required: [
          "language",
          "symptoms",
          "symptomSummary",
          "recommendedSpecialties",
          "priority",
          "redFlagDetected",
          "requiresClinicalReview",
          "additionalQuestions"
        ]
      }
    }
  });
  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error("Gemini returned an empty response for symptom analysis.");
  }
  const parsed = JSON.parse(text);
  return {
    language: parsed.language || input.language || "en",
    symptoms: Array.isArray(parsed.symptoms) ? parsed.symptoms : [],
    symptomSummary: parsed.symptomSummary || "",
    recommendedSpecialties: Array.isArray(parsed.recommendedSpecialties) ? parsed.recommendedSpecialties : ["General Medicine"],
    priority: ["emergency", "high", "moderate", "routine", "unclassified"].includes(parsed.priority) ? parsed.priority : "unclassified",
    redFlagDetected: Boolean(parsed.redFlagDetected),
    requiresClinicalReview: true,
    additionalQuestions: Array.isArray(parsed.additionalQuestions) ? parsed.additionalQuestions : []
  };
}
async function generateConsultationDraftWithGemini(input) {
  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: "gemini-helium",
    input: [
      `Patient: ${input.patientName} (${input.patientCode})`,
      `Doctor: ${input.doctorName}`,
      `Pre-call symptoms: ${input.initialSymptoms}`,
      `Consent-based consultation transcript (Telugu/English):
${input.transcript}`
    ].join("\n\n"),
    store: false,
    system_instruction: 'You create structured draft clinical documentation for a doctor to review and edit after a telemedicine consultation. NEVER invent facts, observations, diagnoses, or medications not explicitly stated in the transcript or pre-call notes. If a field was not discussed, write "Not discussed \u2014 confirm with doctor". List anything ambiguous or missing in needsConfirmation.',
    generation_config: {
      thinking_level: "low"
    },
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          symptoms: { type: "string" },
          duration: { type: "string" },
          medicalHistory: { type: "string" },
          doctorObservations: { type: "string" },
          discussionSummary: { type: "string" },
          medicalSuggestions: { type: "string" },
          medicationInstructions: { type: "string" },
          recommendedFollowUpDate: { type: "string" },
          needsConfirmation: { type: "array", items: { type: "string" } }
        },
        required: [
          "symptoms",
          "duration",
          "medicalHistory",
          "doctorObservations",
          "discussionSummary",
          "medicalSuggestions",
          "medicationInstructions",
          "recommendedFollowUpDate",
          "needsConfirmation"
        ]
      }
    }
  });
  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error("Gemini returned an empty response for consultation summary.");
  }
  return JSON.parse(text);
}

// server.ts
var app = express();
var PORT = Number(process.env.PORT || 3e3);
app.use(express.json({ limit: "10mb" }));
function parseCookies(req) {
  const header = req.headers.cookie;
  if (!header) return {};
  const result = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    result[k] = decodeURIComponent(v);
  }
  return result;
}
function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookies(req);
  return cookies.aarogya_session || null;
}
function setSessionCookie(res, token) {
  const isProd = process.env.NODE_ENV === "production";
  const attrs = [
    `aarogya_session=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    `Max-Age=${7 * 24 * 60 * 60}`,
    isProd ? "SameSite=None; Secure; Partitioned" : "SameSite=Lax"
  ];
  res.setHeader("Set-Cookie", attrs.join("; "));
}
function clearSessionCookie(res) {
  res.setHeader("Set-Cookie", "aarogya_session=; Path=/; HttpOnly; Max-Age=0; SameSite=Lax");
}
var adminApp = getAdminApps().length ? getAdminApp() : initAdminApp({ projectId: firebase_applet_config_default.projectId });
var adminAuth = getAdminAuth(adminApp);
async function requireAuth(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    res.status(401).json({ error: "Authentication required. Please sign in." });
    return;
  }
  const session = verifySessionToken(token);
  if (session) {
    req.session = session;
    req.authSource = "otp";
    next();
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.session = {
      uid: decoded.uid,
      role: "patient",
      iat: (decoded.iat || 0) * 1e3,
      exp: (decoded.exp || 0) * 1e3,
      jti: decoded.uid
    };
    req.authSource = "firebase";
    next();
  } catch {
    res.status(401).json({ error: "Authentication required. Please sign in." });
  }
}
function requireRole(roles) {
  return (req, res, next) => {
    if (!req.session || !roles.includes(req.session.role)) {
      res.status(403).json({ error: "You do not have permission to perform this action." });
      return;
    }
    next();
  };
}
function getProfileBundle(session) {
  const db = getDb();
  const user = db.users.find((u) => u.id === session.uid) || null;
  if (!user) return null;
  const patient = session.role === "patient" ? db.patients.find((p) => p.userId === user.id) || null : null;
  const healthWorker = session.role === "health_worker" ? db.healthWorkers.find((w) => w.userId === user.id) || null : null;
  const doctor = session.role === "doctor" ? db.doctors.find((d) => d.userId === user.id) || null : null;
  return { user, patient, healthWorker, doctor };
}
function canAccessPatient(session, patientId) {
  const db = getDb();
  const patient = db.patients.find((p) => p.id === patientId);
  if (!patient) return false;
  if (session.role === "patient") {
    return patient.userId === session.uid;
  }
  if (session.role === "health_worker") {
    const hw = db.healthWorkers.find((w) => w.userId === session.uid);
    if (!hw) return false;
    return patient.assignedWorkerId === hw.id || db.workerPatientAssignments.some((a) => a.workerId === hw.id && a.patientId === patient.id && a.active);
  }
  if (session.role === "doctor") {
    const doc = db.doctors.find((d) => d.userId === session.uid);
    if (!doc) return false;
    return db.consultations.some((c) => c.doctorId === doc.id && c.patientId === patient.id);
  }
  return false;
}
var server = http.createServer(app);
var wss = new WebSocketServer({ server, path: "/ws" });
var clients = /* @__PURE__ */ new Set();
function broadcastEvent(event, data, recipientIds) {
  const message = JSON.stringify({ event, data, ts: Date.now() });
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (recipientIds && (!client.uid || !recipientIds.includes(client.uid))) continue;
    client.ws.send(message);
  }
}
function broadcastRoom(roomId, event, data, excludeWs) {
  const message = JSON.stringify({ event, data, roomId, ts: Date.now() });
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (client.roomId !== roomId) continue;
    if (excludeWs && client.ws === excludeWs) continue;
    client.ws.send(message);
  }
}
wss.on("connection", (ws) => {
  const meta = { ws };
  clients.add(meta);
  ws.on("message", (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.event === "auth") {
        const session = verifySessionToken(msg.token);
        if (session) {
          meta.uid = session.uid;
          meta.role = session.role;
          ws.send(JSON.stringify({ event: "auth:ok", data: { uid: session.uid, role: session.role } }));
        } else {
          ws.send(JSON.stringify({ event: "auth:error", data: { error: "Invalid session" } }));
        }
        return;
      }
      if (!meta.uid) return;
      if (msg.event === "room:join" && msg.roomId) {
        const db = getDb();
        const room = db.consultationRooms.find((r) => r.id === msg.roomId);
        if (!room) {
          ws.send(JSON.stringify({ event: "room:error", data: { error: "Consultation room not found" } }));
          return;
        }
        const doc = db.doctors.find((d) => d.id === room.doctorId);
        const patient = db.patients.find((p) => p.id === room.patientId);
        const hw = room.workerId ? db.healthWorkers.find((w) => w.id === room.workerId) : null;
        const allowed = doc?.userId === meta.uid || patient?.userId === meta.uid || hw?.userId === meta.uid;
        if (!allowed) {
          ws.send(JSON.stringify({ event: "room:error", data: { error: "Unauthorized room access" } }));
          return;
        }
        meta.roomId = msg.roomId;
        room.status = "active";
        saveDb();
        const peerCount = Array.from(clients).filter((c) => c.roomId === msg.roomId).length;
        ws.send(JSON.stringify({ event: "room:joined", data: { roomId: msg.roomId, peerCount } }));
        broadcastRoom(msg.roomId, "room:peer_joined", { uid: meta.uid, role: meta.role, peerCount }, ws);
        if (meta.role !== "doctor" && doc) {
          const ntf = pushNotification({
            recipientId: doc.userId,
            recipientRole: "doctor",
            type: "patient_joined",
            title: "Patient joined consultation",
            body: `${patient?.fullName || "Patient"} (${patient?.patientCode || ""}) is waiting in the video room.`,
            patientName: patient?.fullName,
            patientCode: patient?.patientCode,
            consultationId: room.consultationId,
            link: `/consultation/${room.consultationId}`
          });
          saveDb();
          broadcastEvent("notification:new", ntf, [doc.userId]);
        }
        return;
      }
      if (msg.event === "room:leave" && meta.roomId) {
        const rid = meta.roomId;
        meta.roomId = void 0;
        broadcastRoom(rid, "room:peer_left", { uid: meta.uid, role: meta.role }, ws);
        return;
      }
      if (meta.roomId && ["webrtc:offer", "webrtc:answer", "webrtc:ice", "room:transcript", "room:audio_only", "room:consent"].includes(msg.event)) {
        broadcastRoom(meta.roomId, msg.event, { from: meta.uid, role: meta.role, payload: msg.payload }, ws);
      }
    } catch {
    }
  });
  ws.on("close", () => {
    if (meta.roomId) {
      broadcastRoom(meta.roomId, "room:peer_left", { uid: meta.uid, role: meta.role }, ws);
    }
    clients.delete(meta);
  });
});
setInterval(() => {
  const emitted = sweepDueFollowUpReminders();
  for (const ntf of emitted) {
    broadcastEvent("notification:new", ntf, [ntf.recipientId]);
  }
}, 6e4);
function isDemoOtpEnabled() {
  if (process.env.DEMO_OTP_MODE === "false") return false;
  if (process.env.DEMO_OTP_MODE === "true") return true;
  return process.env.NODE_ENV !== "production";
}
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== "MY_GEMINI_API_KEY"),
    smsConfigured: Boolean(process.env.SMS_API_KEY),
    demoOtpEnabled: isDemoOtpEnabled(),
    timezone: "Asia/Kolkata"
  });
});
var sendOtpSchema = z.object({
  role: z.enum(["patient", "health_worker", "doctor"]),
  mode: z.enum(["register", "login"]),
  fullName: z.string().trim().max(120).optional().or(z.literal("")),
  mobile: z.string().trim().min(10).max(15),
  email: z.string().trim().email().optional().or(z.literal("")),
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
  consultationMode: z.enum(["online_only", "op_only", "both"]).optional(),
  opConsultationFee: z.coerce.number().min(0).max(5e4).optional(),
  onlineConsultationFee: z.coerce.number().min(0).max(5e4).optional(),
  opConsultationDurationMin: z.coerce.number().min(10).max(60).optional(),
  maxDailyOpAppointments: z.coerce.number().min(1).max(200).optional(),
  opWorkingDays: z.array(z.string()).max(7).optional(),
  opStartTime: z.string().trim().max(10).optional(),
  opEndTime: z.string().trim().max(10).optional(),
  languages: z.array(z.string()).optional(),
  verificationDocName: z.string().trim().max(200).optional()
});
app.post("/api/auth/send-otp", (req, res) => {
  const parsed = sendOtpSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || "Please complete all required fields." });
    return;
  }
  const data = parsed.data;
  if (!isValidIndianMobile(data.mobile)) {
    res.status(400).json({ error: "Enter a valid 10-digit Indian mobile number starting with 6\u20139." });
    return;
  }
  const mobile = normalizeIndianMobile(data.mobile);
  const db = getDb();
  if (data.mode === "login") {
    const existing = db.users.find((u) => u.mobile === mobile && u.role === data.role);
    if (!existing) {
      res.status(404).json({ error: "No account found with this mobile number for the selected role. Please register first." });
      return;
    }
  } else {
    if (!data.fullName || data.fullName.trim().length < 2) {
      res.status(400).json({ error: "Please enter your full name." });
      return;
    }
    if (data.role === "health_worker" && (!data.workerCode || !data.village || !data.district || !data.state)) {
      res.status(400).json({ error: "ASHA Worker ID, Village, District, and State are required." });
      return;
    }
    if (data.role === "doctor" && (!data.email || !data.registrationNumber || !data.medicalCouncil || !data.specialization || !data.qualifications || !data.hospitalName)) {
      res.status(400).json({ error: "Please complete all required doctor registration details." });
      return;
    }
  }
  const demoOtp = isDemoOtpEnabled();
  if (!demoOtp && !process.env.SMS_API_KEY) {
    res.status(503).json({ error: "Live SMS OTP gateway is not configured in production." });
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
    smsMode: demoOtp ? "demo" : "live",
    demoOtp,
    ...demoOtp ? { devOtp: challenge.devOtp } : {}
  });
});
app.post("/api/auth/verify-otp", (req, res) => {
  const schema = z.object({
    role: z.enum(["patient", "health_worker", "doctor"]),
    mobile: z.string().trim().min(10).max(15),
    otp: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit OTP code.")
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid OTP input." });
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
  const payload = challenge.payload || {};
  const iso = (/* @__PURE__ */ new Date()).toISOString();
  let user = db.users.find((u) => u.mobile === mobile && u.role === parsed.data.role);
  if (!user && challenge.mode === "register") {
    const userId = newId("usr");
    user = {
      id: userId,
      role: parsed.data.role,
      fullName: payload.fullName || "User",
      mobile,
      email: payload.email || void 0,
      createdAt: iso,
      updatedAt: iso
    };
    db.users.push(user);
    if (parsed.data.role === "patient") {
      const patientId = newId("pat");
      db.patients.push({
        id: patientId,
        patientCode: nextPatientCode(),
        userId,
        fullName: user.fullName,
        mobile,
        email: user.email,
        assisted: false,
        createdAt: iso,
        updatedAt: iso
      });
    } else if (parsed.data.role === "health_worker") {
      db.healthWorkers.push({
        id: newId("hw"),
        userId,
        workerCode: payload.workerCode || `ASHA-${Date.now().toString().slice(-4)}`,
        fullName: user.fullName,
        mobile,
        village: payload.village || "",
        district: payload.district || "",
        state: payload.state || "",
        verificationStatus: "pending_review",
        createdAt: iso,
        updatedAt: iso
      });
    } else if (parsed.data.role === "doctor") {
      const doctorId = newId("doc");
      const docsList = payload.verificationDocName ? [payload.verificationDocName] : [];
      const newDoc = {
        id: doctorId,
        userId,
        fullName: user.fullName,
        mobile,
        email: payload.email || "",
        registrationNumber: payload.registrationNumber || "",
        medicalCouncil: payload.medicalCouncil || "",
        specialization: payload.specialization || "General Medicine",
        department: payload.department || payload.specialization || "General Medicine",
        qualifications: payload.qualifications || "MBBS",
        experienceYears: Number(payload.experienceYears || 0),
        hospitalId: normalizeHospitalKey(payload.hospitalName || "Clinic", payload.city || payload.district),
        hospitalName: payload.hospitalName || "",
        hospitalAddress: payload.hospitalAddress || payload.hospitalName || "",
        hospitalType: payload.hospitalType || "Private",
        city: payload.city || "",
        district: payload.district || "",
        state: payload.state || "Andhra Pradesh",
        pincode: payload.pincode || "",
        latitude: typeof payload.latitude === "number" ? payload.latitude : void 0,
        longitude: typeof payload.longitude === "number" ? payload.longitude : void 0,
        consultationMode: payload.consultationMode || "both",
        opConsultationFee: typeof payload.opConsultationFee === "number" ? payload.opConsultationFee : 0,
        onlineConsultationFee: typeof payload.onlineConsultationFee === "number" ? payload.onlineConsultationFee : 0,
        opConsultationDurationMin: Number(payload.opConsultationDurationMin || 15),
        maxDailyOpAppointments: Number(payload.maxDailyOpAppointments || 30),
        opWorkingDays: payload.opWorkingDays?.length ? payload.opWorkingDays : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
        opStartTime: payload.opStartTime || "09:00",
        opEndTime: payload.opEndTime || "17:00",
        opBreakStart: "13:00",
        opBreakEnd: "14:00",
        languages: payload.languages?.length ? payload.languages : ["English", "Telugu"],
        verificationDocs: docsList,
        verificationStatus: "pending_review",
        available: true,
        consultationDurationMin: Number(payload.opConsultationDurationMin || 15),
        createdAt: iso,
        updatedAt: iso
      };
      db.doctors.push(newDoc);
      syncHospitalForDoctor(newDoc);
      db.doctorVerification.push({
        id: newId("dver"),
        doctorId,
        registrationNumber: payload.registrationNumber || "",
        medicalCouncil: payload.medicalCouncil || "",
        documents: docsList,
        status: "pending_review",
        notes: "Submitted during registration \u2014 awaiting council verification.",
        createdAt: iso,
        updatedAt: iso
      });
      db.doctorAvailability.push({
        id: newId("avail"),
        doctorId,
        workingDays: ["Mon", "Tue", "Wed", "Thu", "Fri"],
        startTime: "09:00",
        endTime: "17:00",
        breakStart: "13:00",
        breakEnd: "14:00",
        slotDurationMin: 15,
        blockedDates: [],
        timezone: "Asia/Kolkata",
        updatedAt: iso
      });
    }
    logAudit(user.id, user.role, "REGISTER", "user", user.id, `Registered ${user.role}`);
    saveDb();
  }
  if (!user) {
    res.status(404).json({ error: "Account not found. Please register first." });
    return;
  }
  const token = issueSessionToken(user.id, user.role);
  setSessionCookie(res, token);
  const bundle = getProfileBundle({ uid: user.id, role: user.role, iat: Date.now(), exp: Date.now() + 1e3, jti: "" });
  logAudit(user.id, user.role, "LOGIN", "user", user.id);
  saveDb();
  res.json({ ok: true, token, ...bundle });
});
app.get("/api/auth/me", requireAuth, (req, res) => {
  const bundle = getProfileBundle(req.session);
  if (!bundle) {
    res.status(401).json({ error: "Session user no longer exists." });
    return;
  }
  res.json({ ok: true, token: extractToken(req), ...bundle });
});
app.post("/api/auth/logout", (req, res) => {
  const token = extractToken(req);
  if (token) revokeSessionToken(token);
  clearSessionCookie(res);
  res.json({ ok: true });
});
app.patch("/api/profile", requireAuth, (req, res) => {
  const db = getDb();
  const session = req.session;
  const iso = (/* @__PURE__ */ new Date()).toISOString();
  const user = db.users.find((u) => u.id === session.uid);
  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  if (typeof req.body.fullName === "string" && req.body.fullName.trim().length >= 2) {
    user.fullName = req.body.fullName.trim().slice(0, 120);
  }
  if (typeof req.body.email === "string") {
    user.email = req.body.email.trim().slice(0, 160) || void 0;
  }
  user.updatedAt = iso;
  if (session.role === "patient") {
    const p = db.patients.find((x) => x.userId === user.id);
    if (p) {
      p.fullName = user.fullName;
      p.email = user.email;
      if (req.body.age !== void 0) p.age = Number(req.body.age) || void 0;
      if (typeof req.body.gender === "string") p.gender = req.body.gender.trim().slice(0, 24);
      if (typeof req.body.address === "string") p.address = req.body.address.trim().slice(0, 300);
      if (typeof req.body.emergencyContact === "string") p.emergencyContact = req.body.emergencyContact.trim().slice(0, 40);
      p.updatedAt = iso;
    }
  } else if (session.role === "doctor") {
    const d = db.doctors.find((x) => x.userId === user.id);
    if (d) {
      d.fullName = user.fullName;
      if (typeof req.body.hospitalName === "string" && req.body.hospitalName.trim()) {
        d.hospitalName = req.body.hospitalName.trim().slice(0, 160);
      }
      if (typeof req.body.hospitalAddress === "string") d.hospitalAddress = req.body.hospitalAddress.trim().slice(0, 300);
      if (typeof req.body.hospitalType === "string") d.hospitalType = req.body.hospitalType.trim().slice(0, 60);
      if (typeof req.body.city === "string") d.city = req.body.city.trim().slice(0, 100);
      if (typeof req.body.district === "string") d.district = req.body.district.trim().slice(0, 100);
      if (typeof req.body.state === "string") d.state = req.body.state.trim().slice(0, 100);
      if (typeof req.body.pincode === "string") d.pincode = req.body.pincode.trim().slice(0, 12);
      if (req.body.latitude !== void 0 && req.body.latitude !== "") {
        const lat = Number(req.body.latitude);
        if (Number.isFinite(lat) && lat >= -90 && lat <= 90) d.latitude = lat;
      }
      if (req.body.longitude !== void 0 && req.body.longitude !== "") {
        const lng = Number(req.body.longitude);
        if (Number.isFinite(lng) && lng >= -180 && lng <= 180) d.longitude = lng;
      }
      if (typeof req.body.department === "string") d.department = req.body.department.trim().slice(0, 80);
      if (typeof req.body.specialization === "string" && req.body.specialization.trim()) {
        d.specialization = req.body.specialization.trim().slice(0, 80);
      }
      if (typeof req.body.qualifications === "string" && req.body.qualifications.trim()) {
        d.qualifications = req.body.qualifications.trim().slice(0, 160);
      }
      if (["online_only", "op_only", "both"].includes(req.body.consultationMode)) {
        d.consultationMode = req.body.consultationMode;
      }
      if (req.body.opConsultationFee !== void 0 && req.body.opConsultationFee !== "") {
        const fee = Number(req.body.opConsultationFee);
        if (Number.isFinite(fee) && fee >= 0 && fee <= 5e4) d.opConsultationFee = Math.round(fee);
      }
      if (req.body.onlineConsultationFee !== void 0 && req.body.onlineConsultationFee !== "") {
        const fee = Number(req.body.onlineConsultationFee);
        if (Number.isFinite(fee) && fee >= 0 && fee <= 5e4) d.onlineConsultationFee = Math.round(fee);
      }
      if (req.body.opConsultationDurationMin !== void 0) {
        const dur = Number(req.body.opConsultationDurationMin);
        if (Number.isFinite(dur)) d.opConsultationDurationMin = Math.max(10, Math.min(60, Math.round(dur)));
      }
      if (req.body.maxDailyOpAppointments !== void 0) {
        const mx = Number(req.body.maxDailyOpAppointments);
        if (Number.isFinite(mx)) d.maxDailyOpAppointments = Math.max(1, Math.min(200, Math.round(mx)));
      }
      if (Array.isArray(req.body.opWorkingDays)) d.opWorkingDays = req.body.opWorkingDays.slice(0, 7);
      if (typeof req.body.opStartTime === "string") d.opStartTime = req.body.opStartTime.trim().slice(0, 10);
      if (typeof req.body.opEndTime === "string") d.opEndTime = req.body.opEndTime.trim().slice(0, 10);
      if (typeof req.body.opBreakStart === "string") d.opBreakStart = req.body.opBreakStart.trim().slice(0, 10);
      if (typeof req.body.opBreakEnd === "string") d.opBreakEnd = req.body.opBreakEnd.trim().slice(0, 10);
      if (typeof req.body.available === "boolean") d.available = req.body.available;
      if (Array.isArray(req.body.languages)) d.languages = req.body.languages.slice(0, 6);
      d.hospitalId = normalizeHospitalKey(d.hospitalName, d.city || d.district);
      syncHospitalForDoctor(d);
      d.updatedAt = iso;
    }
  }
  saveDb();
  res.json({ ok: true, ...getProfileBundle(session) });
});
app.post("/api/ai/analyze-symptoms", requireAuth, async (req, res) => {
  const schema = z.object({
    symptoms: z.string().trim().min(3, "Please describe your symptoms in more detail.").max(4e3),
    duration: z.string().trim().max(120).optional(),
    severity: z.string().trim().max(60).optional(),
    language: z.string().trim().max(20).optional(),
    additionalInfo: z.string().trim().max(1e3).optional(),
    patientId: z.string().trim().max(128).optional()
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid symptoms payload." });
    return;
  }
  try {
    const analysis = await analyzeSymptomsWithGemini(parsed.data);
    const localRedFlag = detectRedFlagsLocally(parsed.data.symptoms);
    const mergedRedFlag = analysis.redFlagDetected || localRedFlag;
    const priority = mergedRedFlag ? "emergency" : analysis.priority;
    const db = getDb();
    const record = {
      id: newId("sym"),
      patientId: parsed.data.patientId || req.session.uid,
      rawSymptoms: parsed.data.symptoms,
      language: analysis.language,
      symptoms: analysis.symptoms,
      symptomSummary: analysis.symptomSummary,
      recommendedSpecialties: analysis.recommendedSpecialties,
      priority,
      redFlagDetected: mergedRedFlag,
      requiresClinicalReview: true,
      additionalQuestions: analysis.additionalQuestions,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    db.symptomAssessments.push(record);
    saveDb();
    res.json({ ok: true, assessment: record });
  } catch (err) {
    const message = err instanceof Error ? err.message : "AI analysis failed.";
    res.status(502).json({
      error: message,
      localRedFlagDetected: detectRedFlagsLocally(parsed.data.symptoms)
    });
  }
});
app.post("/api/ai/consultation-summary", requireAuth, async (req, res) => {
  if (req.authSource !== "firebase" && req.session?.role !== "doctor") {
    res.status(403).json({ error: "Only doctors can generate consultation summaries." });
    return;
  }
  const schema = z.object({
    consultationId: z.string().trim().min(1),
    transcript: z.string().trim().min(5, "Transcript is empty. Record conversation or enter clinical notes first.").max(12e3),
    patientName: z.string().trim().max(120).optional(),
    patientCode: z.string().trim().max(20).optional(),
    doctorName: z.string().trim().max(120).optional(),
    initialSymptoms: z.string().trim().max(4e3).optional()
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid transcript." });
    return;
  }
  const db = getDb();
  const c = db.consultations.find((x) => x.id === parsed.data.consultationId);
  const doc = db.doctors.find((d) => d.userId === req.session.uid);
  if (req.authSource !== "firebase" && (!c || !doc || c.doctorId !== doc.id)) {
    res.status(403).json({ error: "Unauthorized consultation access." });
    return;
  }
  try {
    const draft = await generateConsultationDraftWithGemini({
      transcript: parsed.data.transcript,
      patientName: c?.patientName || parsed.data.patientName || "Patient",
      patientCode: c?.patientCode || parsed.data.patientCode || "",
      doctorName: c?.doctorName || parsed.data.doctorName || "Doctor",
      initialSymptoms: c?.symptoms || parsed.data.initialSymptoms || ""
    });
    const iso = (/* @__PURE__ */ new Date()).toISOString();
    const existing = c ? db.consultationSummaries.find((s) => s.consultationId === c.id) : void 0;
    const summaryRecord = {
      id: existing?.id || newId("csum"),
      consultationId: parsed.data.consultationId,
      patientId: c?.patientId || "",
      patientName: c?.patientName || parsed.data.patientName || "Patient",
      patientCode: c?.patientCode || parsed.data.patientCode || "",
      doctorId: doc?.id || req.session.uid,
      doctorName: doc?.fullName || parsed.data.doctorName || "Doctor",
      dateTime: c ? `${c.slotDate} ${c.slotTime}` : iso,
      ...draft,
      transcript: parsed.data.transcript,
      approved: false,
      createdAt: existing?.createdAt || iso,
      updatedAt: iso
    };
    if (c && req.authSource !== "firebase") {
      if (existing) {
        Object.assign(existing, summaryRecord);
      } else {
        db.consultationSummaries.push(summaryRecord);
      }
      saveDb();
    }
    res.json({ ok: true, summary: summaryRecord });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Summary generation failed.";
    res.status(502).json({ error: message });
  }
});
app.get("/api/doctors", requireAuth, (req, res) => {
  const db = getDb();
  const specialty = typeof req.query.specialty === "string" ? req.query.specialty.toLowerCase() : "";
  const hospitalId = typeof req.query.hospitalId === "string" ? req.query.hospitalId : "";
  const mode = typeof req.query.mode === "string" ? req.query.mode.toUpperCase() : "";
  const today = getTodayIST();
  const list = db.doctors.filter((d) => {
    if (hospitalId && d.hospitalId !== hospitalId && normalizeHospitalKey(d.hospitalName, d.city || d.district) !== hospitalId) {
      return false;
    }
    const pref = d.consultationMode || "both";
    if (mode === "OP" && pref === "online_only") return false;
    if (mode === "ONLINE" && pref === "op_only") return false;
    return true;
  }).map((d) => {
    const slots = db.appointmentSlots.filter((s) => s.doctorId === d.id && !s.booked && !isSlotInPastIST(s.date, s.time)).sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
    const bookedDates = db.consultations.filter((c) => c.doctorId === d.id && c.status !== "rejected" && c.status !== "cancelled" && c.slotDate >= today).map((c) => `${c.slotDate} ${c.slotTime}`);
    return {
      id: d.id,
      fullName: d.fullName,
      specialization: d.specialization,
      department: d.department || d.specialization,
      qualifications: d.qualifications,
      experienceYears: d.experienceYears,
      hospitalId: d.hospitalId || normalizeHospitalKey(d.hospitalName, d.city || d.district),
      hospitalName: d.hospitalName,
      hospitalAddress: d.hospitalAddress || d.hospitalName,
      hospitalType: d.hospitalType || "Private",
      city: d.city || "",
      district: d.district || "",
      state: d.state || "",
      pincode: d.pincode || "",
      latitude: d.latitude,
      longitude: d.longitude,
      consultationMode: d.consultationMode || "both",
      opConsultationFee: typeof d.opConsultationFee === "number" ? d.opConsultationFee : 0,
      onlineConsultationFee: typeof d.onlineConsultationFee === "number" ? d.onlineConsultationFee : 0,
      opConsultationDurationMin: d.opConsultationDurationMin || d.consultationDurationMin || 15,
      maxDailyOpAppointments: d.maxDailyOpAppointments || 30,
      opWorkingDays: d.opWorkingDays || ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
      opStartTime: d.opStartTime || "09:00",
      opEndTime: d.opEndTime || "17:00",
      languages: d.languages,
      verificationStatus: d.verificationStatus,
      available: d.available,
      consultationDurationMin: d.consultationDurationMin,
      availableSlots: slots.slice(0, 60),
      bookedDateTimes: bookedDates,
      matchesSpecialty: specialty ? `${d.specialization} ${d.department || ""}`.toLowerCase().includes(specialty) : true
    };
  });
  list.sort((a, b) => Number(b.matchesSpecialty) - Number(a.matchesSpecialty) || Number(b.available) - Number(a.available));
  res.json({ ok: true, doctors: list });
});
app.get("/api/hospitals", requireAuth, (req, res) => {
  const db = getDb();
  const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";
  const typeFilter = typeof req.query.type === "string" ? req.query.type.trim().toLowerCase() : "";
  const specialty = typeof req.query.specialty === "string" ? req.query.specialty.trim().toLowerCase() : "";
  const availableToday = req.query.availableToday === "true";
  const userLat = req.query.lat !== void 0 ? Number(req.query.lat) : NaN;
  const userLng = req.query.lng !== void 0 ? Number(req.query.lng) : NaN;
  const hasCoords = Number.isFinite(userLat) && Number.isFinite(userLng);
  const today = getTodayIST();
  for (const d of db.doctors) {
    if ((d.consultationMode || "both") !== "online_only" && d.hospitalName) {
      syncHospitalForDoctor(d);
    }
  }
  const results = db.hospitals.filter((h) => h.participating).map((h) => {
    const docs = db.doctors.filter(
      (d) => (d.consultationMode || "both") !== "online_only" && (d.hospitalId === h.id || normalizeHospitalKey(d.hospitalName, d.city || d.district) === h.id)
    );
    if (docs.length === 0) return null;
    const openSlotsToday = db.appointmentSlots.filter(
      (s) => docs.some((d) => d.id === s.doctorId) && !s.booked && s.date === today && !isSlotInPastIST(s.date, s.time)
    );
    const fees = docs.map((d) => typeof d.opConsultationFee === "number" ? d.opConsultationFee : null).filter((f) => f !== null);
    const specialties = Array.from(
      new Set(docs.map((d) => d.department || d.specialization).filter(Boolean))
    );
    const distanceKm = hasCoords && typeof h.latitude === "number" && typeof h.longitude === "number" ? calculateDistanceKm(userLat, userLng, h.latitude, h.longitude) : null;
    return {
      ...h,
      specialties,
      doctorCount: docs.length,
      availableDoctors: docs.filter((d) => d.available).length,
      openSlotsToday: openSlotsToday.length,
      minFee: fees.length ? Math.min(...fees) : null,
      maxFee: fees.length ? Math.max(...fees) : null,
      distanceKm
    };
  }).filter((h) => h !== null).filter((h) => {
    if (q) {
      const hay = `${h.name} ${h.address} ${h.city} ${h.district} ${h.state} ${h.pincode} ${h.specialties.join(" ")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (typeFilter && typeFilter !== "all" && h.hospitalType.toLowerCase() !== typeFilter) {
      return false;
    }
    if (specialty && specialty !== "all" && !h.specialties.some((s) => s.toLowerCase().includes(specialty))) {
      return false;
    }
    if (availableToday && h.availableDoctors === 0 && h.openSlotsToday === 0) {
      return false;
    }
    return true;
  });
  results.sort((a, b) => {
    if (a.distanceKm !== null && b.distanceKm !== null) return a.distanceKm - b.distanceKm;
    if (a.distanceKm !== null) return -1;
    if (b.distanceKm !== null) return 1;
    return b.openSlotsToday - a.openSlotsToday || b.availableDoctors - a.availableDoctors;
  });
  res.json({ ok: true, hospitals: results });
});
app.get("/api/doctor/availability", requireAuth, requireRole(["doctor"]), (req, res) => {
  const db = getDb();
  const doc = db.doctors.find((d) => d.userId === req.session.uid);
  if (!doc) {
    res.status(404).json({ error: "Doctor profile not found" });
    return;
  }
  const availability = db.doctorAvailability.find((a) => a.doctorId === doc.id) || null;
  const slots = db.appointmentSlots.filter((s) => s.doctorId === doc.id).sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  res.json({ ok: true, available: doc.available, availability, slots });
});
app.put("/api/doctor/availability", requireAuth, requireRole(["doctor"]), (req, res) => {
  const db = getDb();
  const doc = db.doctors.find((d) => d.userId === req.session.uid);
  if (!doc) {
    res.status(404).json({ error: "Doctor profile not found" });
    return;
  }
  const iso = (/* @__PURE__ */ new Date()).toISOString();
  if (typeof req.body.available === "boolean") {
    doc.available = req.body.available;
  }
  if (typeof req.body.slotDurationMin === "number") {
    doc.consultationDurationMin = Math.max(10, Math.min(60, req.body.slotDurationMin));
  }
  let avail = db.doctorAvailability.find((a) => a.doctorId === doc.id);
  if (!avail) {
    avail = {
      id: newId("avail"),
      doctorId: doc.id,
      workingDays: ["Mon", "Tue", "Wed", "Thu", "Fri"],
      startTime: "09:00",
      endTime: "17:00",
      slotDurationMin: doc.consultationDurationMin,
      blockedDates: [],
      timezone: "Asia/Kolkata",
      updatedAt: iso
    };
    db.doctorAvailability.push(avail);
  }
  if (Array.isArray(req.body.workingDays)) avail.workingDays = req.body.workingDays;
  if (typeof req.body.startTime === "string") avail.startTime = req.body.startTime;
  if (typeof req.body.endTime === "string") avail.endTime = req.body.endTime;
  if (typeof req.body.breakStart === "string") avail.breakStart = req.body.breakStart;
  if (typeof req.body.breakEnd === "string") avail.breakEnd = req.body.breakEnd;
  if (typeof req.body.slotDurationMin === "number") avail.slotDurationMin = doc.consultationDurationMin;
  if (Array.isArray(req.body.blockedDates)) avail.blockedDates = req.body.blockedDates;
  avail.updatedAt = iso;
  saveDb();
  broadcastEvent("availability:updated", { doctorId: doc.id, available: doc.available });
  res.json({ ok: true, available: doc.available, availability: avail });
});
app.post("/api/doctor/slots", requireAuth, requireRole(["doctor"]), (req, res) => {
  const schema = z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    time: z.string().regex(/^\d{2}:\d{2}$/),
    durationMin: z.coerce.number().min(10).max(60).optional()
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Provide a valid date (YYYY-MM-DD) and time (HH:mm)." });
    return;
  }
  const db = getDb();
  const doc = db.doctors.find((d) => d.userId === req.session.uid);
  if (!doc) {
    res.status(404).json({ error: "Doctor profile not found" });
    return;
  }
  const duplicate = db.appointmentSlots.find(
    (s) => s.doctorId === doc.id && s.date === parsed.data.date && s.time === parsed.data.time
  );
  if (duplicate) {
    res.status(409).json({ error: "This appointment slot already exists." });
    return;
  }
  const slot = {
    id: newId("slot"),
    doctorId: doc.id,
    date: parsed.data.date,
    time: parsed.data.time,
    durationMin: parsed.data.durationMin || doc.consultationDurationMin || 15,
    booked: false,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  db.appointmentSlots.push(slot);
  saveDb();
  broadcastEvent("availability:updated", { doctorId: doc.id, slotAdded: slot });
  res.json({ ok: true, slot });
});
app.delete("/api/doctor/slots/:slotId", requireAuth, requireRole(["doctor"]), (req, res) => {
  const db = getDb();
  const doc = db.doctors.find((d) => d.userId === req.session.uid);
  const idx = db.appointmentSlots.findIndex((s) => s.id === req.params.slotId && s.doctorId === doc?.id);
  if (idx === -1) {
    res.status(404).json({ error: "Slot not found." });
    return;
  }
  if (db.appointmentSlots[idx].booked) {
    res.status(400).json({ error: "Booked slots cannot be removed." });
    return;
  }
  db.appointmentSlots.splice(idx, 1);
  saveDb();
  broadcastEvent("availability:updated", { doctorId: doc?.id, slotRemoved: req.params.slotId });
  res.json({ ok: true });
});
app.get("/api/worker/patients", requireAuth, requireRole(["health_worker"]), (req, res) => {
  const db = getDb();
  const hw = db.healthWorkers.find((w) => w.userId === req.session.uid);
  if (!hw) {
    res.status(404).json({ error: "Health worker profile not found" });
    return;
  }
  const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";
  const patients = db.patients.filter((p) => p.assignedWorkerId === hw.id).filter((p) => !q || p.fullName.toLowerCase().includes(q) || p.patientCode.toLowerCase().includes(q)).map((p) => {
    const pConsults = db.consultations.filter((c) => c.patientId === p.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const nextFollow = db.followUpReminders.filter((f) => f.patientId === p.id && !f.completed).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
    return {
      ...p,
      lastConsultation: pConsults[0]?.slotDate || null,
      nextFollowUp: nextFollow?.dueDate || null,
      totalConsultations: pConsults.length
    };
  });
  res.json({ ok: true, patients });
});
app.post("/api/worker/patients", requireAuth, requireRole(["health_worker"]), (req, res) => {
  const schema = z.object({
    fullName: z.string().trim().min(2, "Patient name is required.").max(120),
    age: z.coerce.number().min(0).max(125),
    address: z.string().trim().min(3, "Address is required.").max(300),
    gender: z.string().trim().max(24).optional(),
    emergencyContact: z.string().trim().max(40).optional(),
    mobile: z.string().trim().max(15).optional()
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid patient details." });
    return;
  }
  const db = getDb();
  const hw = db.healthWorkers.find((w) => w.userId === req.session.uid);
  if (!hw) {
    res.status(404).json({ error: "Health worker profile not found" });
    return;
  }
  const iso = (/* @__PURE__ */ new Date()).toISOString();
  const patientId = newId("pat");
  const patientCode = nextPatientCode();
  const patient = {
    id: patientId,
    patientCode,
    assignedWorkerId: hw.id,
    fullName: parsed.data.fullName,
    age: parsed.data.age,
    address: parsed.data.address,
    gender: parsed.data.gender || void 0,
    emergencyContact: parsed.data.emergencyContact || void 0,
    mobile: parsed.data.mobile || void 0,
    assisted: true,
    createdAt: iso,
    updatedAt: iso
  };
  db.patients.unshift(patient);
  db.workerPatientAssignments.push({
    id: newId("wpa"),
    workerId: hw.id,
    patientId,
    patientCode,
    assignedAt: iso,
    active: true
  });
  logAudit(req.session.uid, "health_worker", "REGISTER_ASSISTED_PATIENT", "patient", patientId, patientCode);
  saveDb();
  res.json({ ok: true, patient });
});
app.post("/api/worker/patients/verify", requireAuth, requireRole(["health_worker"]), (req, res) => {
  const schema = z.object({
    patientCode: z.string().trim().min(4),
    fullName: z.string().trim().min(2)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter both Patient ID and Patient Name." });
    return;
  }
  const db = getDb();
  const hw = db.healthWorkers.find((w) => w.userId === req.session.uid);
  const patient = db.patients.find(
    (p) => p.assignedWorkerId === hw?.id && p.patientCode.toLowerCase() === parsed.data.patientCode.toLowerCase() && p.fullName.toLowerCase() === parsed.data.fullName.toLowerCase()
  );
  if (!patient) {
    res.status(404).json({ error: "No authorized patient matches that Patient ID and Name under your account." });
    return;
  }
  res.json({ ok: true, patient });
});
app.post("/api/consultations", requireAuth, requireRole(["patient", "health_worker"]), (req, res) => {
  const schema = z.object({
    patientId: z.string().trim().min(1),
    doctorId: z.string().trim().min(1),
    slotId: z.string().trim().optional(),
    slotDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    slotTime: z.string().regex(/^\d{2}:\d{2}$/),
    symptoms: z.string().trim().min(3).max(4e3),
    duration: z.string().trim().max(120).optional(),
    severity: z.string().trim().max(60).optional(),
    additionalInfo: z.string().trim().max(1e3).optional(),
    language: z.string().trim().max(20).default("en"),
    symptomAssessmentId: z.string().trim().optional(),
    symptomSummary: z.string().trim().max(2e3).optional(),
    priority: z.enum(["emergency", "high", "moderate", "routine", "unclassified"]).default("unclassified"),
    redFlagDetected: z.boolean().default(false),
    attachedReportIds: z.array(z.string()).max(10).default([])
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || "Incomplete consultation details." });
    return;
  }
  const session = req.session;
  if (!canAccessPatient(session, parsed.data.patientId)) {
    res.status(403).json({ error: "You are not authorized to submit a consultation for this patient." });
    return;
  }
  const db = getDb();
  const patient = db.patients.find((p) => p.id === parsed.data.patientId);
  const doctor = db.doctors.find((d) => d.id === parsed.data.doctorId);
  if (!doctor) {
    res.status(404).json({ error: "Selected doctor not found." });
    return;
  }
  let slot;
  if (parsed.data.slotId) {
    slot = db.appointmentSlots.find((s) => s.id === parsed.data.slotId && s.doctorId === doctor.id);
    if (!slot) {
      res.status(404).json({ error: "Selected appointment slot no longer exists." });
      return;
    }
    if (slot.booked) {
      res.status(409).json({ error: "This slot was just booked by another patient. Please pick another time." });
      return;
    }
  }
  const iso = (/* @__PURE__ */ new Date()).toISOString();
  const hw = session.role === "health_worker" ? db.healthWorkers.find((w) => w.userId === session.uid) : null;
  const redFlag = parsed.data.redFlagDetected || detectRedFlagsLocally(parsed.data.symptoms);
  const priority = redFlag ? "emergency" : parsed.data.priority;
  const consultationId = newId("con");
  const consultation = {
    id: consultationId,
    consultationCode: nextConsultationCode(),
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
    status: "pending",
    attachedReportIds: parsed.data.attachedReportIds.filter(
      (id) => db.medicalReports.some((r) => r.id === id && r.patientId === patient.id)
    ),
    createdAt: iso,
    updatedAt: iso
  };
  if (slot) {
    slot.booked = true;
    slot.consultationId = consultationId;
  }
  db.consultations.unshift(consultation);
  db.consultationRequests.unshift(consultation);
  const docNtf = pushNotification({
    recipientId: doctor.userId,
    recipientRole: "doctor",
    type: redFlag ? "emergency_flag" : "consultation_request",
    title: redFlag ? "Priority Emergency Flag Request" : "New consultation request",
    body: `${patient.fullName} (${patient.patientCode}) requested ${parsed.data.slotDate} at ${parsed.data.slotTime}.`,
    patientName: patient.fullName,
    patientCode: patient.patientCode,
    doctorName: doctor.fullName,
    consultationId,
    link: "/doctor/requests"
  });
  const requesterNtf = pushNotification({
    recipientId: session.uid,
    recipientRole: session.role,
    type: "consultation_request",
    title: "Consultation request submitted",
    body: `Patient: ${patient.fullName} (${patient.patientCode}) \xB7 Sent to ${doctor.fullName} for ${parsed.data.slotDate} at ${parsed.data.slotTime}.`,
    patientName: patient.fullName,
    patientCode: patient.patientCode,
    doctorName: doctor.fullName,
    consultationId,
    link: session.role === "health_worker" ? `/health-worker/patient/${patient.id}` : "/patient/history"
  });
  logAudit(session.uid, session.role, "CREATE_CONSULTATION", "consultation", consultationId, consultation.consultationCode);
  saveDb();
  broadcastEvent("consultation:updated", consultation, [doctor.userId, session.uid, patient.userId || ""].filter(Boolean));
  broadcastEvent("notification:new", docNtf, [doctor.userId]);
  broadcastEvent("notification:new", requesterNtf, [session.uid]);
  broadcastEvent("availability:updated", { doctorId: doctor.id });
  res.json({ ok: true, consultation });
});
app.get("/api/consultations", requireAuth, (req, res) => {
  const db = getDb();
  const session = req.session;
  const patientFilter = typeof req.query.patientId === "string" ? req.query.patientId : "";
  let list = [];
  if (session.role === "patient") {
    const p = db.patients.find((x) => x.userId === session.uid);
    list = p ? db.consultations.filter((c) => c.patientId === p.id) : [];
  } else if (session.role === "health_worker") {
    const hw = db.healthWorkers.find((w) => w.userId === session.uid);
    list = hw ? db.consultations.filter((c) => c.workerId === hw.id) : [];
    if (patientFilter) list = list.filter((c) => c.patientId === patientFilter);
  } else if (session.role === "doctor") {
    const doc = db.doctors.find((d) => d.userId === session.uid);
    list = doc ? sortConsultationQueue(db.consultations.filter((c) => c.doctorId === doc.id)) : [];
  }
  res.json({ ok: true, consultations: list });
});
app.get("/api/consultations/:id", requireAuth, (req, res) => {
  const db = getDb();
  const c = db.consultations.find((x) => x.id === req.params.id);
  if (!c) {
    res.status(404).json({ error: "Consultation not found." });
    return;
  }
  const session = req.session;
  const doc = db.doctors.find((d) => d.id === c.doctorId);
  const authorized = canAccessPatient(session, c.patientId) || session.role === "doctor" && doc?.userId === session.uid;
  if (!authorized) {
    res.status(403).json({ error: "Unauthorized access to consultation." });
    return;
  }
  const reports = db.medicalReports.filter((r) => c.attachedReportIds.includes(r.id));
  const summary = db.consultationSummaries.find((s) => s.consultationId === c.id) || null;
  const prescription = db.prescriptions.find((p) => p.consultationId === c.id) || null;
  const room = c.roomId ? db.consultationRooms.find((r) => r.id === c.roomId) || null : null;
  res.json({ ok: true, consultation: c, reports, summary, prescription, room });
});
app.patch("/api/consultations/:id/decision", requireAuth, requireRole(["doctor"]), (req, res) => {
  const schema = z.object({
    decision: z.enum(["accept", "reject"]),
    reason: z.string().trim().max(400).optional(),
    priorityOverride: z.enum(["emergency", "high", "moderate", "routine", "unclassified"]).optional()
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid decision payload." });
    return;
  }
  const db = getDb();
  const doc = db.doctors.find((d) => d.userId === req.session.uid);
  const c = db.consultations.find((x) => x.id === req.params.id);
  if (!c || !doc || c.doctorId !== doc.id) {
    res.status(403).json({ error: "Unauthorized consultation access." });
    return;
  }
  const iso = (/* @__PURE__ */ new Date()).toISOString();
  if (parsed.data.priorityOverride) {
    c.priority = parsed.data.priorityOverride;
  }
  const patient = db.patients.find((p) => p.id === c.patientId);
  const worker = c.workerId ? db.healthWorkers.find((w) => w.id === c.workerId) : null;
  const recipients = [patient?.userId, worker?.userId].filter(Boolean);
  if (parsed.data.decision === "accept") {
    c.status = "accepted";
    if (!c.roomId) {
      const roomId = newId("room");
      c.roomId = roomId;
      db.consultationRooms.push({
        id: roomId,
        consultationId: c.id,
        doctorId: doc.id,
        patientId: c.patientId,
        workerId: c.workerId,
        status: "ready",
        createdAt: iso
      });
    }
    for (const rid of recipients) {
      const isWorker = worker?.userId === rid;
      const ntf = pushNotification({
        recipientId: rid,
        recipientRole: isWorker ? "health_worker" : "patient",
        type: "accepted",
        title: "Consultation accepted",
        body: `Patient: ${c.patientName} (${c.patientCode}) \xB7 ${doc.fullName} confirmed ${c.slotDate} at ${c.slotTime}. Join video room when ready.`,
        patientName: c.patientName,
        patientCode: c.patientCode,
        doctorName: doc.fullName,
        consultationId: c.id,
        link: `/consultation/${c.id}`
      });
      broadcastEvent("notification:new", ntf, [rid]);
    }
  } else {
    c.status = "rejected";
    c.rejectionReason = parsed.data.reason || "Doctor unavailable for this time slot.";
    if (c.slotId) {
      const slot = db.appointmentSlots.find((s) => s.id === c.slotId);
      if (slot) {
        slot.booked = false;
        slot.consultationId = void 0;
      }
    }
    for (const rid of recipients) {
      const isWorker = worker?.userId === rid;
      const ntf = pushNotification({
        recipientId: rid,
        recipientRole: isWorker ? "health_worker" : "patient",
        type: "rejected",
        title: "Consultation declined \u2014 please rebook",
        body: `Patient: ${c.patientName} (${c.patientCode}) \xB7 ${doc.fullName} could not accept this slot. Your symptoms and reports are preserved for rebooking.`,
        patientName: c.patientName,
        patientCode: c.patientCode,
        doctorName: doc.fullName,
        consultationId: c.id,
        link: isWorker ? `/health-worker/patient/${c.patientId}` : `/patient/consult?rebook=${c.id}`
      });
      broadcastEvent("notification:new", ntf, [rid]);
    }
  }
  c.updatedAt = iso;
  logAudit(req.session.uid, "doctor", `CONSULTATION_${parsed.data.decision.toUpperCase()}`, "consultation", c.id);
  saveDb();
  broadcastEvent("consultation:updated", c, [doc.userId, ...recipients]);
  res.json({ ok: true, consultation: c });
});
app.post("/api/consultations/:id/summary/approve", requireAuth, requireRole(["doctor"]), (req, res) => {
  const db = getDb();
  const doc = db.doctors.find((d) => d.userId === req.session.uid);
  const c = db.consultations.find((x) => x.id === req.params.id);
  if (!c || !doc || c.doctorId !== doc.id) {
    res.status(403).json({ error: "Unauthorized consultation access." });
    return;
  }
  const iso = (/* @__PURE__ */ new Date()).toISOString();
  let s = db.consultationSummaries.find((x) => x.consultationId === c.id);
  if (!s) {
    s = {
      id: newId("csum"),
      consultationId: c.id,
      patientId: c.patientId,
      patientName: c.patientName,
      patientCode: c.patientCode,
      doctorId: doc.id,
      doctorName: doc.fullName,
      dateTime: `${c.slotDate} ${c.slotTime}`,
      symptoms: req.body.symptoms || c.symptoms,
      duration: req.body.duration || c.duration || "",
      medicalHistory: req.body.medicalHistory || "",
      doctorObservations: req.body.doctorObservations || "",
      discussionSummary: req.body.discussionSummary || "",
      medicalSuggestions: req.body.medicalSuggestions || "",
      medicationInstructions: req.body.medicationInstructions || "",
      recommendedFollowUpDate: req.body.recommendedFollowUpDate || "",
      needsConfirmation: [],
      approved: true,
      createdAt: iso,
      updatedAt: iso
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
  c.status = "completed";
  c.updatedAt = iso;
  if (c.roomId) {
    const room = db.consultationRooms.find((r) => r.id === c.roomId);
    if (room) {
      room.status = "ended";
      room.endedAt = iso;
    }
  }
  const patient = db.patients.find((p) => p.id === c.patientId);
  const worker = c.workerId ? db.healthWorkers.find((w) => w.id === c.workerId) : null;
  const recipients = [patient?.userId, worker?.userId].filter(Boolean);
  for (const rid of recipients) {
    const ntf = pushNotification({
      recipientId: rid,
      recipientRole: worker?.userId === rid ? "health_worker" : "patient",
      type: "summary_ready",
      title: "Consultation summary approved",
      body: `Patient: ${c.patientName} (${c.patientCode}) \xB7 Dr. ${doc.fullName} shared the approved consultation summary.`,
      patientName: c.patientName,
      patientCode: c.patientCode,
      doctorName: doc.fullName,
      consultationId: c.id,
      link: worker?.userId === rid ? `/health-worker/patient/${c.patientId}` : "/patient/history"
    });
    broadcastEvent("notification:new", ntf, [rid]);
  }
  saveDb();
  broadcastEvent("consultation:updated", c, [doc.userId, ...recipients]);
  res.json({ ok: true, summary: s, consultation: c });
});
app.post("/api/consultations/:id/consent", requireAuth, (req, res) => {
  const db = getDb();
  const c = db.consultations.find((x) => x.id === req.params.id);
  if (!c) {
    res.status(404).json({ error: "Consultation not found" });
    return;
  }
  if (req.authSource !== "firebase") {
    const patient = db.patients.find((p) => p.id === c.patientId);
    const worker = c.workerId ? db.healthWorkers.find((w) => w.id === c.workerId) : null;
    const doctor = db.doctors.find((d) => d.id === c.doctorId);
    const uid = req.session.uid;
    const isParticipant = patient?.userId === uid || worker?.userId === uid || doctor?.userId === uid;
    if (!isParticipant) {
      res.status(403).json({ error: "Unauthorized: only consultation participants can record consent." });
      return;
    }
  }
  const record = {
    id: newId("cns"),
    consultationId: c.id,
    participantId: req.session.uid,
    participantRole: req.session.role,
    type: "transcription",
    granted: Boolean(req.body.granted),
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  };
  db.consentRecords.push(record);
  logAudit(req.session.uid, req.session.role, record.granted ? "CONSENT_GRANTED" : "CONSENT_DECLINED", "consultation", c.id);
  saveDb();
  res.json({ ok: true, consent: record });
});
var ALLOWED_MIME_EXT = {
  "application/pdf": ".pdf",
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp"
};
app.post("/api/reports/upload", requireAuth, (req, res) => {
  const schema = z.object({
    patientId: z.string().trim().min(1),
    name: z.string().trim().min(1).max(200),
    category: z.enum([
      "Blood Test",
      "ECG",
      "X-Ray",
      "MRI",
      "CT Scan",
      "Laboratory Report",
      "Previous Prescription",
      "Other Documents"
    ]),
    mimeType: z.string().trim(),
    dataBase64: z.string().min(10),
    consultationId: z.string().trim().optional(),
    source: z.enum(["uploaded", "external_prescription"]).default("uploaded")
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid document payload." });
    return;
  }
  if (req.authSource !== "firebase" && !canAccessPatient(req.session, parsed.data.patientId)) {
    res.status(403).json({ error: "Unauthorized report upload." });
    return;
  }
  const ext = ALLOWED_MIME_EXT[parsed.data.mimeType];
  if (!ext) {
    res.status(400).json({ error: "Only PDF, JPEG, PNG, or WebP documents are supported." });
    return;
  }
  const base64Body = parsed.data.dataBase64.includes(",") ? parsed.data.dataBase64.split(",")[1] : parsed.data.dataBase64;
  const buffer = Buffer.from(base64Body, "base64");
  if (buffer.byteLength > 5 * 1024 * 1024) {
    res.status(400).json({ error: "Maximum file size is 5 MB." });
    return;
  }
  const safeName = `${crypto2.randomUUID()}${ext}`;
  const fullPath = path2.resolve(UPLOADS_DIR, safeName);
  if (!fullPath.startsWith(UPLOADS_DIR + path2.sep)) {
    res.status(400).json({ error: "Invalid storage path." });
    return;
  }
  fs2.writeFileSync(fullPath, buffer);
  const db = getDb();
  const patient = db.patients.find((p) => p.id === parsed.data.patientId);
  const report = {
    id: newId("rep"),
    reportCode: nextReportCode(),
    patientId: patient?.id || parsed.data.patientId,
    patientCode: patient?.patientCode || "",
    name: parsed.data.name,
    category: parsed.data.category,
    mimeType: parsed.data.mimeType,
    sizeBytes: buffer.byteLength,
    storageKey: safeName,
    uploadedById: req.session.uid,
    uploadedByRole: req.session.role,
    consultationId: parsed.data.consultationId,
    source: parsed.data.source,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  db.medicalReports.unshift(report);
  logAudit(req.session.uid, req.session.role, "UPLOAD_REPORT", "report", report.id, report.category);
  saveDb();
  res.json({ ok: true, report });
});
app.get("/api/reports", requireAuth, (req, res) => {
  const db = getDb();
  const session = req.session;
  const patientFilter = typeof req.query.patientId === "string" ? req.query.patientId : "";
  let list = [];
  if (session.role === "patient") {
    const p = db.patients.find((x) => x.userId === session.uid);
    list = p ? db.medicalReports.filter((r) => r.patientId === p.id) : [];
  } else if (session.role === "health_worker") {
    const hw = db.healthWorkers.find((w) => w.userId === session.uid);
    const ownedIds = new Set(db.patients.filter((p) => p.assignedWorkerId === hw?.id).map((p) => p.id));
    list = db.medicalReports.filter((r) => ownedIds.has(r.patientId));
    if (patientFilter) list = list.filter((r) => r.patientId === patientFilter);
  } else if (session.role === "doctor") {
    const doc = db.doctors.find((d) => d.userId === session.uid);
    const patientIds = new Set(db.consultations.filter((c) => c.doctorId === doc?.id).map((c) => c.patientId));
    list = db.medicalReports.filter((r) => patientIds.has(r.patientId));
    if (patientFilter) list = list.filter((r) => r.patientId === patientFilter);
  }
  res.json({ ok: true, reports: list });
});
app.get("/api/reports/:id/download", requireAuth, (req, res) => {
  const db = getDb();
  const report = db.medicalReports.find((r) => r.id === req.params.id);
  if (!report) {
    res.status(404).json({ error: "Report not found." });
    return;
  }
  const isFirebaseOwner = req.authSource === "firebase" && report.uploadedById === req.session.uid;
  if (!isFirebaseOwner && !canAccessPatient(req.session, report.patientId)) {
    res.status(403).json({ error: "Unauthorized report access." });
    return;
  }
  const resolved = path2.resolve(UPLOADS_DIR, path2.basename(report.storageKey));
  if (!resolved.startsWith(UPLOADS_DIR + path2.sep) || !fs2.existsSync(resolved)) {
    res.status(404).json({ error: "Document file missing on server." });
    return;
  }
  res.setHeader("Content-Type", report.mimeType);
  res.setHeader("Content-Disposition", `inline; filename="${report.name.replace(/[^a-zA-Z0-9._-]/g, "_")}"`);
  fs2.createReadStream(resolved).pipe(res);
});
app.post("/api/prescriptions", requireAuth, requireRole(["doctor"]), (req, res) => {
  const medSchema = z.object({
    name: z.string().trim().min(1),
    dosage: z.string().trim().min(1),
    frequency: z.string().trim().min(1),
    duration: z.string().trim().min(1),
    timing: z.string().trim().default("After food"),
    instructions: z.string().trim().default("")
  });
  const schema = z.object({
    consultationId: z.string().trim().min(1),
    medications: z.array(medSchema).min(1, "Add at least one medicine row."),
    suggestions: z.string().trim().max(2e3).default(""),
    lifestyle: z.string().trim().max(1e3).default(""),
    recommendedTests: z.string().trim().max(1e3).default(""),
    followUpRequired: z.boolean().default(false),
    followUpDays: z.coerce.number().min(1).max(180).optional(),
    approve: z.boolean().default(false)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid prescription." });
    return;
  }
  const db = getDb();
  const doc = db.doctors.find((d) => d.userId === req.session.uid);
  const c = db.consultations.find((x) => x.id === parsed.data.consultationId);
  if (!c || !doc || c.doctorId !== doc.id) {
    res.status(403).json({ error: "Only the treating doctor can issue this prescription." });
    return;
  }
  const iso = (/* @__PURE__ */ new Date()).toISOString();
  const existing = db.prescriptions.find((p) => p.consultationId === c.id);
  const rxId = existing?.id || newId("rx");
  const meds = parsed.data.medications.map((m) => ({
    id: newId("med"),
    prescriptionId: rxId,
    ...m
  }));
  const followUpDate = parsed.data.followUpRequired && parsed.data.followUpDays ? computeFollowUpDate(iso, parsed.data.followUpDays) : void 0;
  const rx = {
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
    status: parsed.data.approve ? "approved" : "draft",
    source: "aarogya",
    issuedAt: parsed.data.approve ? iso : existing?.issuedAt,
    createdAt: existing?.createdAt || iso,
    updatedAt: iso
  };
  if (existing) {
    Object.assign(existing, rx);
  } else {
    db.prescriptions.unshift(rx);
  }
  db.medications = db.medications.filter((m) => m.prescriptionId !== rxId).concat(meds);
  if (parsed.data.approve) {
    c.status = parsed.data.followUpRequired ? "follow_up_required" : "completed";
    c.updatedAt = iso;
    const patient = db.patients.find((p) => p.id === c.patientId);
    const worker = c.workerId ? db.healthWorkers.find((w) => w.id === c.workerId) : null;
    const recipients = [patient?.userId, worker?.userId].filter(Boolean);
    if (followUpDate && !db.followUpReminders.some((f) => f.consultationId === c.id && f.dueDate === followUpDate)) {
      db.followUpReminders.unshift({
        id: newId("fup"),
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
        createdAt: iso
      });
    }
    for (const rid of recipients) {
      const ntf = pushNotification({
        recipientId: rid,
        recipientRole: worker?.userId === rid ? "health_worker" : "patient",
        type: "prescription",
        title: "Prescription received",
        body: `Patient Name: ${c.patientName} \xB7 Patient ID: ${c.patientCode} \xB7 Dr. ${doc.fullName} issued a digital prescription${followUpDate ? ` (follow-up on ${followUpDate})` : ""}.`,
        patientName: c.patientName,
        patientCode: c.patientCode,
        doctorName: doc.fullName,
        consultationId: c.id,
        link: worker?.userId === rid ? `/health-worker/patient/${c.patientId}` : "/patient/prescriptions"
      });
      broadcastEvent("notification:new", ntf, [rid]);
    }
    broadcastEvent("consultation:updated", c, [doc.userId, ...recipients]);
  }
  logAudit(req.session.uid, "doctor", parsed.data.approve ? "APPROVE_PRESCRIPTION" : "SAVE_PRESCRIPTION_DRAFT", "prescription", rxId);
  saveDb();
  res.json({ ok: true, prescription: rx });
});
app.get("/api/prescriptions", requireAuth, (req, res) => {
  const db = getDb();
  const session = req.session;
  const patientFilter = typeof req.query.patientId === "string" ? req.query.patientId : "";
  let list = [];
  if (session.role === "patient") {
    const p = db.patients.find((x) => x.userId === session.uid);
    list = p ? db.prescriptions.filter((r) => r.patientId === p.id && r.status === "approved") : [];
  } else if (session.role === "health_worker") {
    const hw = db.healthWorkers.find((w) => w.userId === session.uid);
    const ownedIds = new Set(db.patients.filter((p) => p.assignedWorkerId === hw?.id).map((p) => p.id));
    list = db.prescriptions.filter((r) => ownedIds.has(r.patientId) && r.status === "approved");
    if (patientFilter) list = list.filter((r) => r.patientId === patientFilter);
  } else if (session.role === "doctor") {
    const doc = db.doctors.find((d) => d.userId === session.uid);
    list = doc ? db.prescriptions.filter((r) => r.doctorId === doc.id) : [];
  }
  res.json({ ok: true, prescriptions: list });
});
app.get("/api/follow-ups", requireAuth, (req, res) => {
  const db = getDb();
  const session = req.session;
  let list = db.followUpReminders;
  if (session.role === "patient") {
    const p = db.patients.find((x) => x.userId === session.uid);
    list = p ? list.filter((f) => f.patientId === p.id) : [];
  } else if (session.role === "health_worker") {
    const hw = db.healthWorkers.find((w) => w.userId === session.uid);
    list = hw ? list.filter((f) => f.workerId === hw.id) : [];
  } else if (session.role === "doctor") {
    const doc = db.doctors.find((d) => d.userId === session.uid);
    list = doc ? list.filter((f) => f.doctorId === doc.id) : [];
  }
  res.json({ ok: true, followUps: list });
});
app.get("/api/notifications", requireAuth, (req, res) => {
  const db = getDb();
  const list = db.notifications.filter((n) => n.recipientId === req.session.uid);
  const unreadCount = list.filter((n) => !n.read).length;
  res.json({ ok: true, notifications: list, unreadCount });
});
app.patch("/api/notifications/:id/read", requireAuth, (req, res) => {
  const db = getDb();
  const n = db.notifications.find((x) => x.id === req.params.id && x.recipientId === req.session.uid);
  if (n) {
    n.read = true;
    saveDb();
  }
  res.json({ ok: true });
});
app.post("/api/notifications/read-all", requireAuth, (req, res) => {
  const db = getDb();
  for (const n of db.notifications) {
    if (n.recipientId === req.session.uid) n.read = true;
  }
  saveDb();
  res.json({ ok: true });
});
app.post("/api/doctor/slots/generate", requireAuth, requireRole(["doctor"]), (req, res) => {
  const schema = z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    breakStart: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    breakEnd: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    durationMin: z.coerce.number().min(10).max(60).optional(),
    maxSlots: z.coerce.number().min(1).max(60).optional()
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Provide a valid date (YYYY-MM-DD) and time schedule." });
    return;
  }
  const db = getDb();
  const doc = db.doctors.find((d) => d.userId === req.session.uid);
  if (!doc) {
    res.status(404).json({ error: "Doctor profile not found." });
    return;
  }
  const durationMin = parsed.data.durationMin || doc.opConsultationDurationMin || doc.consultationDurationMin || 15;
  const times = generateDailySlotTimes({
    startTime: parsed.data.startTime || doc.opStartTime || "09:00",
    endTime: parsed.data.endTime || doc.opEndTime || "17:00",
    breakStart: parsed.data.breakStart || doc.opBreakStart,
    breakEnd: parsed.data.breakEnd || doc.opBreakEnd,
    durationMin,
    maxSlots: parsed.data.maxSlots || doc.maxDailyOpAppointments || 30
  });
  const created = [];
  for (const time of times) {
    const exists = db.appointmentSlots.some(
      (s) => s.doctorId === doc.id && s.date === parsed.data.date && s.time === time
    );
    if (exists) continue;
    const slot = {
      id: newId("slot"),
      doctorId: doc.id,
      hospitalId: doc.hospitalId,
      consultationType: "BOTH",
      date: parsed.data.date,
      time,
      durationMin,
      booked: false,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    db.appointmentSlots.push(slot);
    created.push(slot);
  }
  saveDb();
  broadcastEvent("availability:updated", { doctorId: doc.id, generated: created.length });
  res.json({ ok: true, createdCount: created.length, slots: created });
});
function syncOpArray(c) {
  const db = getDb();
  const idx = db.opAppointments.findIndex((x) => x.id === c.id);
  if (idx >= 0) db.opAppointments[idx] = c;
  else db.opAppointments.unshift(c);
}
app.post("/api/op/appointments", requireAuth, requireRole(["patient", "health_worker"]), (req, res) => {
  const schema = z.object({
    patientId: z.string().trim().min(1),
    doctorId: z.string().trim().min(1),
    hospitalId: z.string().trim().optional(),
    slotId: z.string().trim().optional(),
    slotDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    slotTime: z.string().regex(/^\d{2}:\d{2}$/),
    symptoms: z.string().trim().min(3).max(4e3),
    duration: z.string().trim().max(120).optional(),
    severity: z.string().trim().max(60).optional(),
    additionalInfo: z.string().trim().max(1e3).optional(),
    language: z.string().trim().max(20).default("en"),
    department: z.string().trim().max(80).optional(),
    symptomAssessmentId: z.string().trim().optional(),
    symptomSummary: z.string().trim().max(2e3).optional(),
    priority: z.enum(["emergency", "high", "moderate", "routine", "unclassified"]).default("unclassified"),
    redFlagDetected: z.boolean().default(false),
    attachedReportIds: z.array(z.string()).max(10).default([]),
    patientAge: z.coerce.number().min(0).max(125).optional(),
    patientGender: z.string().trim().max(24).optional(),
    patientAddress: z.string().trim().max(300).optional()
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || "Incomplete OP booking details." });
    return;
  }
  const session = req.session;
  if (!canAccessPatient(session, parsed.data.patientId)) {
    res.status(403).json({ error: "Not authorized to book OP appointment for this patient." });
    return;
  }
  if (isSlotInPastIST(parsed.data.slotDate, parsed.data.slotTime)) {
    res.status(400).json({ error: "Selected date and time is in the past (IST). Please choose an upcoming slot." });
    return;
  }
  const db = getDb();
  const patient = db.patients.find((p) => p.id === parsed.data.patientId);
  const doctor = db.doctors.find((d) => d.id === parsed.data.doctorId);
  if (!doctor) {
    res.status(404).json({ error: "Selected doctor not found." });
    return;
  }
  if ((doctor.consultationMode || "both") === "online_only") {
    res.status(400).json({ error: "This doctor currently offers online consultations only." });
    return;
  }
  if (typeof parsed.data.patientAge === "number" && !patient.age) patient.age = parsed.data.patientAge;
  if (parsed.data.patientGender && !patient.gender) patient.gender = parsed.data.patientGender;
  if (parsed.data.patientAddress && !patient.address) patient.address = parsed.data.patientAddress;
  const dailyActiveCount = db.consultations.filter(
    (c) => c.doctorId === doctor.id && c.consultationType === "OP" && c.slotDate === parsed.data.slotDate && c.status !== "rejected" && c.status !== "cancelled"
  ).length;
  if (doctor.maxDailyOpAppointments && dailyActiveCount >= doctor.maxDailyOpAppointments) {
    res.status(409).json({ error: `This doctor has reached the maximum daily OP limit (${doctor.maxDailyOpAppointments}) for ${parsed.data.slotDate}.` });
    return;
  }
  let slot;
  if (parsed.data.slotId) {
    slot = db.appointmentSlots.find((s) => s.id === parsed.data.slotId && s.doctorId === doctor.id);
    if (!slot) {
      res.status(404).json({ error: "Selected slot no longer exists." });
      return;
    }
    if (slot.booked) {
      res.status(409).json({ error: "This slot was just booked by another patient. Please pick another slot." });
      return;
    }
  } else {
    const slotMatch = db.appointmentSlots.find(
      (s) => s.doctorId === doctor.id && s.date === parsed.data.slotDate && s.time === parsed.data.slotTime
    );
    if (slotMatch?.booked) {
      res.status(409).json({ error: "This slot is already reserved. Please select another time." });
      return;
    }
    slot = slotMatch;
  }
  const activeOverlap = db.consultations.find(
    (c) => c.doctorId === doctor.id && c.slotDate === parsed.data.slotDate && c.slotTime === parsed.data.slotTime && c.status !== "rejected" && c.status !== "cancelled"
  );
  if (activeOverlap) {
    res.status(409).json({ error: "This doctor already has an appointment (online or OP) at that date and time. Please choose another slot." });
    return;
  }
  const hospital = syncHospitalForDoctor(doctor);
  const iso = (/* @__PURE__ */ new Date()).toISOString();
  const hw = session.role === "health_worker" ? db.healthWorkers.find((w) => w.userId === session.uid) : null;
  const redFlag = parsed.data.redFlagDetected || detectRedFlagsLocally(parsed.data.symptoms);
  const priority = redFlag ? "emergency" : parsed.data.priority;
  const paymentFields = defaultPaymentFields(doctor.opConsultationFee);
  const consultationId = newId("op");
  const bookingId = nextBookingId();
  const record = {
    id: consultationId,
    consultationCode: bookingId,
    consultationType: "OP",
    bookingId,
    patientId: patient.id,
    patientName: patient.fullName,
    patientCode: patient.patientCode,
    patientAge: patient.age,
    patientGender: patient.gender,
    workerId: hw?.id || patient.assignedWorkerId,
    ashaWorkerId: hw?.id || patient.assignedWorkerId,
    doctorId: doctor.id,
    doctorName: doctor.fullName,
    doctorSpecialization: doctor.specialization,
    department: parsed.data.department || doctor.department || doctor.specialization,
    hospitalId: hospital.id,
    hospitalName: hospital.name,
    hospitalAddress: hospital.address || doctor.hospitalAddress || hospital.name,
    hospitalLatitude: hospital.latitude ?? doctor.latitude,
    hospitalLongitude: hospital.longitude ?? doctor.longitude,
    slotId: slot?.id,
    slotDate: parsed.data.slotDate,
    slotTime: parsed.data.slotTime,
    reportingTime: parsed.data.slotTime,
    durationMin: doctor.opConsultationDurationMin || doctor.consultationDurationMin || 15,
    symptoms: parsed.data.symptoms,
    duration: parsed.data.duration,
    severity: parsed.data.severity,
    additionalInfo: parsed.data.additionalInfo,
    language: parsed.data.language,
    symptomAssessmentId: parsed.data.symptomAssessmentId,
    symptomSummary: parsed.data.symptomSummary,
    priority,
    redFlagDetected: redFlag,
    status: "pending",
    bookingStatus: "pending",
    queueStatus: "not_checked_in",
    attachedReportIds: parsed.data.attachedReportIds.filter(
      (id) => db.medicalReports.some((r) => r.id === id && r.patientId === patient.id)
    ),
    ...paymentFields,
    createdAt: iso,
    updatedAt: iso
  };
  if (slot) {
    slot.booked = true;
    slot.consultationId = consultationId;
  }
  db.consultations.unshift(record);
  db.consultationRequests.unshift(record);
  syncOpArray(record);
  const docNtf = pushNotification({
    recipientId: doctor.userId,
    recipientRole: "doctor",
    type: redFlag ? "emergency_flag" : "op_request",
    title: redFlag ? `Emergency Flag OP Request (${bookingId})` : `New Hospital OP Request (${bookingId})`,
    body: `Patient: ${patient.fullName} (${patient.patientCode}) \xB7 ${hospital.name} \xB7 ${parsed.data.slotDate} at ${parsed.data.slotTime}.`,
    patientName: patient.fullName,
    patientCode: patient.patientCode,
    doctorName: doctor.fullName,
    consultationId,
    link: "/doctor/requests"
  });
  const requesterNtf = pushNotification({
    recipientId: session.uid,
    recipientRole: session.role,
    type: "op_request",
    title: `OP Request Submitted (${bookingId})`,
    body: `Patient: ${patient.fullName} (${patient.patientCode}) \xB7 ${hospital.name} with ${doctor.fullName} on ${parsed.data.slotDate} at ${parsed.data.slotTime}. Awaiting doctor approval.`,
    patientName: patient.fullName,
    patientCode: patient.patientCode,
    doctorName: doctor.fullName,
    consultationId,
    link: session.role === "health_worker" ? `/health-worker/patient/${patient.id}` : "/patient/history"
  });
  logAudit(session.uid, session.role, "CREATE_OP_BOOKING", "op_appointment", consultationId, bookingId);
  saveDb();
  const notifyIds = [doctor.userId, session.uid, patient.userId || ""].filter(Boolean);
  broadcastEvent("consultation:updated", record, notifyIds);
  broadcastEvent("op:updated", record, notifyIds);
  broadcastEvent("notification:new", docNtf, [doctor.userId]);
  broadcastEvent("notification:new", requesterNtf, [session.uid]);
  broadcastEvent("availability:updated", { doctorId: doctor.id });
  res.json({ ok: true, appointment: record });
});
app.get("/api/op/appointments", requireAuth, (req, res) => {
  const db = getDb();
  const session = req.session;
  const patientFilter = typeof req.query.patientId === "string" ? req.query.patientId : "";
  let list = db.consultations.filter((c) => c.consultationType === "OP");
  if (session.role === "patient") {
    const p = db.patients.find((x) => x.userId === session.uid);
    list = p ? list.filter((c) => c.patientId === p.id) : [];
  } else if (session.role === "health_worker") {
    const hw = db.healthWorkers.find((w) => w.userId === session.uid);
    list = hw ? list.filter((c) => c.workerId === hw.id || c.ashaWorkerId === hw.id) : [];
    if (patientFilter) list = list.filter((c) => c.patientId === patientFilter);
  } else if (session.role === "doctor") {
    const doc = db.doctors.find((d) => d.userId === session.uid);
    list = doc ? sortConsultationQueue(list.filter((c) => c.doctorId === doc.id)) : [];
  }
  res.json({ ok: true, appointments: list });
});
app.patch("/api/op/appointments/:id/decision", requireAuth, requireRole(["doctor"]), (req, res) => {
  const schema = z.object({
    decision: z.enum(["accept", "reject", "suggest_slot"]),
    reason: z.string().trim().max(400).optional(),
    suggestedSlotNote: z.string().trim().max(300).optional(),
    priorityOverride: z.enum(["emergency", "high", "moderate", "routine", "unclassified"]).optional()
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid OP decision payload." });
    return;
  }
  const db = getDb();
  const doc = db.doctors.find((d) => d.userId === req.session.uid);
  const c = db.consultations.find((x) => x.id === req.params.id && x.consultationType === "OP");
  if (!c || !doc || c.doctorId !== doc.id) {
    res.status(403).json({ error: "Unauthorized OP appointment access." });
    return;
  }
  const iso = (/* @__PURE__ */ new Date()).toISOString();
  if (parsed.data.priorityOverride) c.priority = parsed.data.priorityOverride;
  const patient = db.patients.find((p) => p.id === c.patientId);
  const worker = c.workerId ? db.healthWorkers.find((w) => w.id === c.workerId) : null;
  const recipients = Array.from(new Set([patient?.userId, worker?.userId].filter(Boolean)));
  if (parsed.data.decision === "accept") {
    const hospitalId = c.hospitalId || doc.hospitalId || normalizeHospitalKey(doc.hospitalName, doc.city);
    if (!c.opNumber) c.opNumber = nextOpNumber();
    if (!c.tokenNumber) {
      const tok = nextDailyToken(doc.id, hospitalId, c.slotDate);
      c.tokenSeq = tok.tokenSeq;
      c.tokenNumber = tok.tokenNumber;
    }
    if (!c.qrReference) c.qrReference = generateOpaqueQrReference();
    if (!c.bookingId) c.bookingId = c.consultationCode;
    c.status = "accepted";
    c.bookingStatus = "confirmed";
    c.queueStatus = c.queueStatus || "not_checked_in";
    c.reportingTime = c.reportingTime || c.slotTime;
    c.roomId = void 0;
    if (c.slotId) {
      const slot = db.appointmentSlots.find((s) => s.id === c.slotId);
      if (slot) {
        slot.booked = true;
        slot.consultationId = c.id;
      }
    }
    for (const rid of recipients) {
      const isWorker = worker?.userId === rid;
      const ntf = pushNotification({
        recipientId: rid,
        recipientRole: isWorker ? "health_worker" : "patient",
        type: "op_accepted",
        title: `OP Confirmed \xB7 Token ${c.tokenNumber} (${c.opNumber})`,
        body: `Patient: ${c.patientName} (${c.patientCode}) \xB7 ${c.hospitalName} with ${doc.fullName} on ${c.slotDate} at ${c.slotTime}. Digital OP slip is ready.`,
        patientName: c.patientName,
        patientCode: c.patientCode,
        doctorName: doc.fullName,
        consultationId: c.id,
        link: isWorker ? `/health-worker/patient/${c.patientId}` : "/patient"
      });
      broadcastEvent("notification:new", ntf, [rid]);
    }
  } else if (parsed.data.decision === "reject") {
    c.status = "rejected";
    c.bookingStatus = "rejected";
    c.rejectionReason = parsed.data.reason || "Doctor unavailable for this OP slot.";
    if (c.slotId) {
      const slot = db.appointmentSlots.find((s) => s.id === c.slotId);
      if (slot) {
        slot.booked = false;
        slot.consultationId = void 0;
      }
    }
    for (const rid of recipients) {
      const isWorker = worker?.userId === rid;
      const ntf = pushNotification({
        recipientId: rid,
        recipientRole: isWorker ? "health_worker" : "patient",
        type: "op_rejected",
        title: `OP Request Declined \u2014 Rebook (${c.bookingId || c.consultationCode})`,
        body: `Patient: ${c.patientName} (${c.patientCode}) \xB7 ${doc.fullName} declined this slot. Your symptoms and reports are saved for rebooking.`,
        patientName: c.patientName,
        patientCode: c.patientCode,
        doctorName: doc.fullName,
        consultationId: c.id,
        link: isWorker ? `/health-worker/patient/${c.patientId}` : `/patient/consult?rebook=${c.id}`
      });
      broadcastEvent("notification:new", ntf, [rid]);
    }
  } else {
    c.suggestedSlotNote = parsed.data.suggestedSlotNote || parsed.data.reason || "Doctor suggested choosing another available time slot.";
    for (const rid of recipients) {
      const isWorker = worker?.userId === rid;
      const ntf = pushNotification({
        recipientId: rid,
        recipientRole: isWorker ? "health_worker" : "patient",
        type: "op_rescheduled",
        title: `Doctor Suggested Another OP Slot (${c.bookingId || c.consultationCode})`,
        body: `Patient: ${c.patientName} (${c.patientCode}) \xB7 ${c.suggestedSlotNote}`,
        patientName: c.patientName,
        patientCode: c.patientCode,
        doctorName: doc.fullName,
        consultationId: c.id,
        link: isWorker ? `/health-worker/patient/${c.patientId}` : `/patient/consult?rebook=${c.id}`
      });
      broadcastEvent("notification:new", ntf, [rid]);
    }
  }
  c.updatedAt = iso;
  syncOpArray(c);
  logAudit(req.session.uid, "doctor", `OP_${parsed.data.decision.toUpperCase()}`, "op_appointment", c.id, c.opNumber);
  saveDb();
  broadcastEvent("consultation:updated", c, [doc.userId, ...recipients]);
  broadcastEvent("op:updated", c, [doc.userId, ...recipients]);
  broadcastEvent("op:queue_updated", { doctorId: doc.id, hospitalId: c.hospitalId, date: c.slotDate });
  res.json({ ok: true, appointment: c });
});
app.post("/api/op/appointments/:id/cancel", requireAuth, (req, res) => {
  const db = getDb();
  const c = db.consultations.find((x) => x.id === req.params.id && x.consultationType === "OP");
  if (!c) {
    res.status(404).json({ error: "OP appointment not found." });
    return;
  }
  const session = req.session;
  const doc = db.doctors.find((d) => d.id === c.doctorId);
  const authorized = canAccessPatient(session, c.patientId) || session.role === "doctor" && doc?.userId === session.uid;
  if (!authorized) {
    res.status(403).json({ error: "Unauthorized to cancel this OP appointment." });
    return;
  }
  if (c.bookingStatus === "completed") {
    res.status(400).json({ error: "Completed OP appointments cannot be cancelled." });
    return;
  }
  const iso = (/* @__PURE__ */ new Date()).toISOString();
  c.status = "cancelled";
  c.bookingStatus = "cancelled";
  c.queueStatus = "absent";
  c.rejectionReason = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 300) : "Cancelled by user.";
  c.updatedAt = iso;
  if (c.slotId) {
    const slot = db.appointmentSlots.find((s) => s.id === c.slotId);
    if (slot) {
      slot.booked = false;
      slot.consultationId = void 0;
    }
  }
  syncOpArray(c);
  const patient = db.patients.find((p) => p.id === c.patientId);
  const worker = c.workerId ? db.healthWorkers.find((w) => w.id === c.workerId) : null;
  const targets = Array.from(new Set([doc?.userId, patient?.userId, worker?.userId].filter(Boolean)));
  for (const rid of targets) {
    if (rid === session.uid) continue;
    const isWorker = worker?.userId === rid;
    const ntf = pushNotification({
      recipientId: rid,
      recipientRole: doc?.userId === rid ? "doctor" : isWorker ? "health_worker" : "patient",
      type: "op_cancelled",
      title: `OP Appointment Cancelled (${c.opNumber || c.bookingId})`,
      body: `Patient: ${c.patientName} (${c.patientCode}) \xB7 ${c.slotDate} at ${c.slotTime} has been cancelled.`,
      patientName: c.patientName,
      patientCode: c.patientCode,
      doctorName: c.doctorName,
      consultationId: c.id,
      link: doc?.userId === rid ? "/doctor" : "/patient/history"
    });
    broadcastEvent("notification:new", ntf, [rid]);
  }
  saveDb();
  broadcastEvent("consultation:updated", c, targets);
  broadcastEvent("op:updated", c, targets);
  broadcastEvent("op:queue_updated", { doctorId: c.doctorId, hospitalId: c.hospitalId, date: c.slotDate });
  res.json({ ok: true, appointment: c });
});
app.post("/api/op/appointments/:id/reschedule", requireAuth, requireRole(["patient", "health_worker"]), (req, res) => {
  const schema = z.object({
    slotId: z.string().trim().optional(),
    slotDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    slotTime: z.string().regex(/^\d{2}:\d{2}$/)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Provide a valid new date and time." });
    return;
  }
  const db = getDb();
  const c = db.consultations.find((x) => x.id === req.params.id && x.consultationType === "OP");
  if (!c || !canAccessPatient(req.session, c.patientId)) {
    res.status(403).json({ error: "Unauthorized to reschedule this appointment." });
    return;
  }
  if (isSlotInPastIST(parsed.data.slotDate, parsed.data.slotTime)) {
    res.status(400).json({ error: "New appointment time must be in the future (IST)." });
    return;
  }
  const conflict = db.consultations.find(
    (other) => other.id !== c.id && other.doctorId === c.doctorId && other.slotDate === parsed.data.slotDate && other.slotTime === parsed.data.slotTime && other.status !== "rejected" && other.status !== "cancelled"
  );
  if (conflict) {
    res.status(409).json({ error: "That time slot is already taken. Please select another slot." });
    return;
  }
  if (c.slotId) {
    const oldSlot = db.appointmentSlots.find((s) => s.id === c.slotId);
    if (oldSlot) {
      oldSlot.booked = false;
      oldSlot.consultationId = void 0;
    }
  }
  let newSlot;
  if (parsed.data.slotId) {
    newSlot = db.appointmentSlots.find((s) => s.id === parsed.data.slotId && s.doctorId === c.doctorId);
    if (!newSlot || newSlot.booked) {
      res.status(409).json({ error: "Selected new slot is no longer available." });
      return;
    }
    newSlot.booked = true;
    newSlot.consultationId = c.id;
  }
  const iso = (/* @__PURE__ */ new Date()).toISOString();
  c.slotId = newSlot?.id;
  c.slotDate = parsed.data.slotDate;
  c.slotTime = parsed.data.slotTime;
  c.reportingTime = parsed.data.slotTime;
  c.status = "pending";
  c.bookingStatus = "rescheduled";
  c.updatedAt = iso;
  syncOpArray(c);
  const doc = db.doctors.find((d) => d.id === c.doctorId);
  if (doc) {
    const ntf = pushNotification({
      recipientId: doc.userId,
      recipientRole: "doctor",
      type: "op_rescheduled",
      title: `OP Rescheduled (${c.opNumber || c.bookingId})`,
      body: `Patient: ${c.patientName} (${c.patientCode}) requested ${c.slotDate} at ${c.slotTime}. Please review and confirm.`,
      patientName: c.patientName,
      patientCode: c.patientCode,
      doctorName: doc.fullName,
      consultationId: c.id,
      link: "/doctor/requests"
    });
    broadcastEvent("notification:new", ntf, [doc.userId]);
  }
  saveDb();
  broadcastEvent("op:updated", c, [doc?.userId || "", req.session.uid].filter(Boolean));
  res.json({ ok: true, appointment: c });
});
app.post("/api/op/checkin/lookup", requireAuth, requireRole(["doctor"]), (req, res) => {
  const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
  if (!code) {
    res.status(400).json({ error: "Scan a valid QR code or enter an OP number." });
    return;
  }
  const db = getDb();
  const doc = db.doctors.find((d) => d.userId === req.session.uid);
  const c = db.consultations.find(
    (x) => x.consultationType === "OP" && (x.qrReference === code || x.opNumber?.toLowerCase() === code.toLowerCase() || x.bookingId?.toLowerCase() === code.toLowerCase())
  );
  if (!c) {
    res.status(404).json({ error: "No OP appointment found for this QR code or OP number." });
    return;
  }
  if (!doc || c.doctorId !== doc.id) {
    res.status(403).json({ error: "This OP slip belongs to a different doctor or hospital." });
    return;
  }
  const alreadyCheckedIn = db.opCheckIns.some((ci) => ci.appointmentId === c.id);
  res.json({
    ok: true,
    appointment: {
      id: c.id,
      opNumber: c.opNumber,
      bookingId: c.bookingId,
      tokenNumber: c.tokenNumber,
      patientName: c.patientName,
      patientCode: c.patientCode,
      patientAge: c.patientAge,
      hospitalName: c.hospitalName,
      department: c.department,
      slotDate: c.slotDate,
      slotTime: c.slotTime,
      bookingStatus: c.bookingStatus,
      queueStatus: c.queueStatus,
      alreadyCheckedIn,
      isToday: c.slotDate === getTodayIST()
    }
  });
});
app.post("/api/op/checkin/confirm", requireAuth, requireRole(["doctor"]), (req, res) => {
  const appointmentId = typeof req.body?.appointmentId === "string" ? req.body.appointmentId : "";
  const method = req.body?.method === "qr_scan" ? "qr_scan" : "manual_op_number";
  const db = getDb();
  const doc = db.doctors.find((d) => d.userId === req.session.uid);
  const c = db.consultations.find((x) => x.id === appointmentId && x.consultationType === "OP");
  if (!c || !doc || c.doctorId !== doc.id) {
    res.status(403).json({ error: "Unauthorized check-in attempt." });
    return;
  }
  if (c.bookingStatus === "cancelled" || c.bookingStatus === "rejected") {
    res.status(400).json({ error: "Cancelled or rejected appointments cannot be checked in." });
    return;
  }
  if (c.bookingStatus === "pending") {
    res.status(400).json({ error: "Accept this OP request before checking the patient in." });
    return;
  }
  if (db.opCheckIns.some((ci) => ci.appointmentId === c.id)) {
    res.status(409).json({ error: "Patient is already checked in for this OP appointment." });
    return;
  }
  const iso = (/* @__PURE__ */ new Date()).toISOString();
  c.bookingStatus = "checked_in";
  c.queueStatus = "waiting";
  c.checkedInAt = iso;
  c.updatedAt = iso;
  syncOpArray(c);
  const checkIn = {
    id: newId("ci"),
    appointmentId: c.id,
    opNumber: c.opNumber || "",
    tokenNumber: c.tokenNumber || "",
    hospitalId: c.hospitalId || "",
    doctorId: doc.id,
    checkedInById: req.session.uid,
    checkedInByRole: "doctor",
    method,
    checkedInAt: iso
  };
  db.opCheckIns.unshift(checkIn);
  const patient = db.patients.find((p) => p.id === c.patientId);
  const worker = c.workerId ? db.healthWorkers.find((w) => w.id === c.workerId) : null;
  const recipients = Array.from(new Set([patient?.userId, worker?.userId].filter(Boolean)));
  for (const rid of recipients) {
    const ntf = pushNotification({
      recipientId: rid,
      recipientRole: worker?.userId === rid ? "health_worker" : "patient",
      type: "op_checked_in",
      title: `Checked In \xB7 Token ${c.tokenNumber}`,
      body: `Patient: ${c.patientName} (${c.patientCode}) is checked in at ${c.hospitalName} and placed in the live queue.`,
      patientName: c.patientName,
      patientCode: c.patientCode,
      doctorName: doc.fullName,
      consultationId: c.id,
      link: worker?.userId === rid ? `/health-worker/patient/${c.patientId}` : "/patient"
    });
    broadcastEvent("notification:new", ntf, [rid]);
  }
  logAudit(req.session.uid, "doctor", "OP_CHECK_IN", "op_appointment", c.id, `${c.opNumber} (${method})`);
  saveDb();
  broadcastEvent("op:updated", c, [doc.userId, ...recipients]);
  broadcastEvent("op:queue_updated", { doctorId: doc.id, hospitalId: c.hospitalId, date: c.slotDate });
  res.json({ ok: true, appointment: c, checkIn });
});
app.get("/api/op/queue", requireAuth, (req, res) => {
  const db = getDb();
  const session = req.session;
  const appointmentId = typeof req.query.appointmentId === "string" ? req.query.appointmentId : "";
  const date = typeof req.query.date === "string" ? req.query.date : getTodayIST();
  if (appointmentId) {
    const target = db.consultations.find((c) => c.id === appointmentId && c.consultationType === "OP");
    if (!target) {
      res.status(404).json({ error: "OP appointment not found." });
      return;
    }
    const doc = db.doctors.find((d) => d.id === target.doctorId);
    const authorized = canAccessPatient(session, target.patientId) || session.role === "doctor" && doc?.userId === session.uid;
    if (!authorized) {
      res.status(403).json({ error: "Unauthorized queue access." });
      return;
    }
    const sameQueue = db.consultations.filter(
      (c) => c.consultationType === "OP" && c.doctorId === target.doctorId && c.slotDate === target.slotDate && c.status !== "rejected" && c.status !== "cancelled"
    );
    const stats = computeQueueStats(sameQueue, target.id, doc?.opConsultationDurationMin || target.durationMin || 15);
    res.json({
      ok: true,
      queue: {
        ...stats,
        hospitalName: target.hospitalName,
        doctorName: target.doctorName,
        slotDate: target.slotDate,
        slotTime: target.slotTime,
        bookingStatus: target.bookingStatus
      }
    });
    return;
  }
  if (session.role === "doctor") {
    const doc = db.doctors.find((d) => d.userId === session.uid);
    const list = doc ? db.consultations.filter(
      (c) => c.consultationType === "OP" && c.doctorId === doc.id && c.slotDate === date && c.status !== "rejected" && c.status !== "cancelled"
    ).sort((a, b) => (a.tokenSeq || 999999) - (b.tokenSeq || 999999)) : [];
    const current = list.find((c) => c.queueStatus === "in_consultation" || c.queueStatus === "called") || null;
    res.json({ ok: true, date, current, queue: list });
    return;
  }
  res.status(400).json({ error: "appointmentId is required for patient/ASHA queue tracking." });
});
app.post("/api/op/queue/:id/action", requireAuth, requireRole(["doctor"]), (req, res) => {
  const schema = z.object({
    action: z.enum(["call", "start", "complete", "mark_absent", "skip", "recall"])
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid queue action." });
    return;
  }
  const db = getDb();
  const doc = db.doctors.find((d) => d.userId === req.session.uid);
  const c = db.consultations.find((x) => x.id === req.params.id && x.consultationType === "OP");
  if (!c || !doc || c.doctorId !== doc.id) {
    res.status(403).json({ error: "Unauthorized queue action." });
    return;
  }
  const iso = (/* @__PURE__ */ new Date()).toISOString();
  const action = parsed.data.action;
  if (action === "call" || action === "recall") {
    c.queueStatus = "called";
    c.bookingStatus = "checked_in";
  } else if (action === "start") {
    c.queueStatus = "in_consultation";
    c.bookingStatus = "in_consultation";
    c.consultationStartedAt = c.consultationStartedAt || iso;
  } else if (action === "complete") {
    c.queueStatus = "completed";
    c.bookingStatus = "completed";
    c.status = "completed";
    c.consultationCompletedAt = iso;
  } else if (action === "mark_absent") {
    c.queueStatus = "absent";
    c.bookingStatus = "absent";
  } else if (action === "skip") {
    c.queueStatus = "skipped";
    c.bookingStatus = "skipped";
  }
  c.updatedAt = iso;
  syncOpArray(c);
  const hospitalId = c.hospitalId || doc.hospitalId || "";
  const queueId = `${doc.id}_${hospitalId}_${c.slotDate}`;
  let queue = db.opQueues.find((q) => q.id === queueId);
  if (!queue) {
    queue = { id: queueId, doctorId: doc.id, hospitalId, date: c.slotDate, lastTokenSeq: c.tokenSeq || 0, updatedAt: iso };
    db.opQueues.push(queue);
  }
  if (action === "call" || action === "start" || action === "recall") {
    queue.currentToken = c.tokenNumber || null;
    queue.currentAppointmentId = c.id;
  } else if (queue.currentAppointmentId === c.id) {
    queue.currentToken = null;
    queue.currentAppointmentId = null;
  }
  queue.updatedAt = iso;
  const patient = db.patients.find((p) => p.id === c.patientId);
  const worker = c.workerId ? db.healthWorkers.find((w) => w.id === c.workerId) : null;
  const recipients = Array.from(new Set([patient?.userId, worker?.userId].filter(Boolean)));
  if (action === "call" || action === "recall" || action === "complete") {
    for (const rid of recipients) {
      const ntf = pushNotification({
        recipientId: rid,
        recipientRole: worker?.userId === rid ? "health_worker" : "patient",
        type: action === "complete" ? "op_completed" : "op_turn_arrived",
        title: action === "complete" ? `OP Consultation Completed (${c.opNumber})` : `Your Turn Has Arrived \xB7 Token ${c.tokenNumber}`,
        body: action === "complete" ? `Patient: ${c.patientName} (${c.patientCode}) \xB7 OP consultation completed by ${doc.fullName}.` : `Patient: ${c.patientName} (${c.patientCode}) \xB7 Please proceed to ${doc.fullName}'s room at ${c.hospitalName}.`,
        patientName: c.patientName,
        patientCode: c.patientCode,
        doctorName: doc.fullName,
        consultationId: c.id,
        link: worker?.userId === rid ? `/health-worker/patient/${c.patientId}` : "/patient"
      });
      broadcastEvent("notification:new", ntf, [rid]);
    }
  }
  if (action === "call" || action === "start" || action === "complete") {
    const waitingNext = db.consultations.filter(
      (w) => w.consultationType === "OP" && w.doctorId === doc.id && w.slotDate === c.slotDate && w.queueStatus === "waiting" && w.id !== c.id
    ).sort((a, b) => (a.tokenSeq || 999999) - (b.tokenSeq || 999999))[0];
    if (waitingNext && !db.notifications.some((n) => n.consultationId === waitingNext.id && n.type === "op_token_approaching")) {
      const wp = db.patients.find((p) => p.id === waitingNext.patientId);
      const ww = waitingNext.workerId ? db.healthWorkers.find((w) => w.id === waitingNext.workerId) : null;
      const wRecipients = Array.from(new Set([wp?.userId, ww?.userId].filter(Boolean)));
      for (const rid of wRecipients) {
        const ntf = pushNotification({
          recipientId: rid,
          recipientRole: ww?.userId === rid ? "health_worker" : "patient",
          type: "op_token_approaching",
          title: `Token ${waitingNext.tokenNumber} Approaching`,
          body: `Patient: ${waitingNext.patientName} (${waitingNext.patientCode}) \xB7 You are next in line at ${waitingNext.hospitalName}.`,
          patientName: waitingNext.patientName,
          patientCode: waitingNext.patientCode,
          doctorName: doc.fullName,
          consultationId: waitingNext.id,
          link: ww?.userId === rid ? `/health-worker/patient/${waitingNext.patientId}` : "/patient"
        });
        broadcastEvent("notification:new", ntf, [rid]);
      }
    }
  }
  saveDb();
  broadcastEvent("op:updated", c, [doc.userId, ...recipients]);
  broadcastEvent("op:queue_updated", { doctorId: doc.id, hospitalId, date: c.slotDate });
  res.json({ ok: true, appointment: c, queue });
});
app.post("/api/dev/load-sample-data", requireAuth, (_req, res) => {
  const result = loadHackathonSampleData();
  res.json({ ok: true, ...result });
});
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path2.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path2.join(distDir, "index.html"));
    });
  }
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Aarogya full-stack server running on http://localhost:${PORT}`);
  });
}
startServer().catch((err) => {
  console.error("Failed to start Aarogya server:", err);
  process.exit(1);
});
