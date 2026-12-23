/**
 * Aarogya — Safe, Idempotent Legacy JSON -> Cloud Firestore Migration Utility
 *
 * Preserves `data/aarogya-db.json` untouched as a read-only backup.
 * Supports:
 *   node scripts/migrate-json-to-firestore.mjs --dry-run
 *   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json node scripts/migrate-json-to-firestore.mjs --apply
 *
 * NOTE: On Firebase Starter Tier inside AI Studio preview, Admin SDK IAM permissions
 * are unavailable. Run `--apply` only from an authorized local environment with
 * project Owner credentials, or export/recreate records via Google Sign-In.
 */
import fs from 'node:fs';
import path from 'node:path';

const DRY_RUN = !process.argv.includes('--apply');
const DB_PATH = path.resolve('data/aarogya-db.json');
const CONFIG_PATH = path.resolve('firebase-applet-config.json');

if (!fs.existsSync(DB_PATH)) {
  console.error('Source JSON backup not found at:', DB_PATH);
  process.exit(1);
}
if (!fs.existsSync(CONFIG_PATH)) {
  console.error('Firebase config not found at:', CONFIG_PATH);
  process.exit(1);
}

const raw = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));

function safeDate(iso) {
  const d = iso ? new Date(iso) : new Date();
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

const userById = new Map((raw.users || []).map((u) => [u.id, u]));
const hwById = new Map((raw.healthWorkers || []).map((h) => [h.id, h]));
const patientById = new Map((raw.patients || []).map((p) => [p.id, p]));

const operations = [];

for (const u of raw.users || []) {
  operations.push({
    collection: 'users',
    id: u.id,
    data: {
      id: u.id,
      role: u.role,
      fullName: String(u.fullName || 'Aarogya User').slice(0, 120),
      mobile: String(u.mobile || '').slice(0, 15),
      ...(u.email ? { email: String(u.email).slice(0, 160) } : {}),
      authProvider: 'otp',
      isDemo: false,
      createdAt: safeDate(u.createdAt),
      updatedAt: safeDate(u.updatedAt || u.createdAt),
    },
  });
}

for (const hw of raw.healthWorkers || []) {
  const uid = hw.userId || hw.id;
  operations.push({
    collection: 'healthWorkers',
    id: uid,
    data: {
      id: uid,
      workerCode: String(hw.workerCode || 'ASHA-001').slice(0, 40),
      fullName: String(hw.fullName || userById.get(uid)?.fullName || 'ASHA Worker').slice(0, 120),
      village: String(hw.village || 'Village').slice(0, 120),
      district: String(hw.district || 'District').slice(0, 120),
      state: String(hw.state || 'Andhra Pradesh').slice(0, 120),
      verificationStatus: hw.verificationStatus || 'pending_review',
      createdAt: safeDate(hw.createdAt),
      updatedAt: safeDate(hw.updatedAt || hw.createdAt),
    },
  });
}

for (const d of raw.doctors || []) {
  const uid = d.userId || d.id;
  operations.push({
    collection: 'doctors',
    id: uid,
    data: {
      id: uid,
      fullName: String(d.fullName || userById.get(uid)?.fullName || 'Doctor').slice(0, 120),
      registrationNumber: String(d.registrationNumber || 'MC-00000').slice(0, 64),
      medicalCouncil: String(d.medicalCouncil || 'State Medical Council').slice(0, 120),
      specialization: String(d.specialization || 'General Medicine').slice(0, 80),
      qualifications: String(d.qualifications || 'MBBS').slice(0, 160),
      experienceYears: Number(d.experienceYears || 0),
      hospitalName: String(d.hospitalName || 'Primary Health Centre').slice(0, 160),
      languages: Array.isArray(d.languages) ? d.languages.slice(0, 10) : ['Telugu', 'English'],
      verificationStatus: d.verificationStatus || 'pending_review',
      available: Boolean(d.available ?? true),
      listed: true,
      isSample: false,
      consultationDurationMin: Number(d.consultationDurationMin || 15),
      createdAt: safeDate(d.createdAt),
      updatedAt: safeDate(d.updatedAt || d.createdAt),
    },
  });
}

for (const av of raw.doctorAvailability || []) {
  const docRecord = (raw.doctors || []).find((d) => d.id === av.doctorId);
  const uid = docRecord?.userId || av.doctorId;
  operations.push({
    collection: 'doctorAvailability',
    id: uid,
    data: {
      doctorId: uid,
      workingDays: Array.isArray(av.workingDays) ? av.workingDays.slice(0, 7) : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      startTime: av.startTime || '09:00',
      endTime: av.endTime || '17:00',
      breakStart: av.breakStart || '13:00',
      breakEnd: av.breakEnd || '14:00',
      slotDurationMin: Number(av.slotDurationMin || 15),
      timezone: av.timezone || 'Asia/Kolkata',
      updatedAt: safeDate(av.updatedAt),
    },
  });
}

const assignmentByPatient = new Map();
for (const a of raw.workerPatientAssignments || []) {
  assignmentByPatient.set(a.patientId, a);
}

for (const p of raw.patients || []) {
  const assignment = assignmentByPatient.get(p.id);
  const workerUid = assignment ? hwById.get(assignment.workerId)?.userId || assignment.workerId : undefined;
  const ownerUid = p.userId || workerUid || p.id;
  operations.push({
    collection: 'patients',
    id: p.id,
    data: {
      id: p.id,
      patientCode: String(p.patientCode || 'AR-10000').slice(0, 20),
      ownerUid,
      ...(workerUid ? { assignedWorkerId: workerUid } : {}),
      fullName: String(p.fullName || 'Patient').slice(0, 120),
      ...(typeof p.age === 'number' ? { age: p.age } : {}),
      ...(p.gender ? { gender: String(p.gender).slice(0, 24) } : {}),
      ...(p.mobile ? { mobile: String(p.mobile).slice(0, 15) } : {}),
      ...(p.email ? { email: String(p.email).slice(0, 160) } : {}),
      ...(p.address ? { address: String(p.address).slice(0, 300) } : {}),
      ...(p.emergencyContact ? { emergencyContact: String(p.emergencyContact).slice(0, 40) } : {}),
      assisted: Boolean(p.assisted),
      createdAt: safeDate(p.createdAt),
      updatedAt: safeDate(p.updatedAt || p.createdAt),
    },
  });
}

for (const a of raw.workerPatientAssignments || []) {
  const workerUid = hwById.get(a.workerId)?.userId || a.workerId;
  const pat = patientById.get(a.patientId);
  operations.push({
    collection: 'patientAssignments',
    id: a.id,
    data: {
      id: a.id,
      workerId: workerUid,
      patientId: a.patientId,
      ownerUid: pat?.userId || workerUid,
      patientCode: String(a.patientCode || pat?.patientCode || 'AR-10000').slice(0, 20),
      patientName: String(pat?.fullName || 'Patient').slice(0, 120),
      active: Boolean(a.active ?? true),
      assignedAt: safeDate(a.assignedAt),
      updatedAt: safeDate(a.updatedAt || a.assignedAt),
    },
  });
}

// Compute safe sequence counter above highest existing AR-* code
const maxSeq = Math.max(
  10004,
  ...(raw.patients || []).map((p) => {
    const m = String(p.patientCode || '').match(/^AR-(\d+)$/);
    return m ? Number(m[1]) : 10004;
  })
);
operations.push({
  collection: 'counters',
  id: 'patientSeq',
  data: {
    value: maxSeq,
    updatedAt: new Date(),
  },
});

const counts = {};
for (const op of operations) {
  counts[op.collection] = (counts[op.collection] || 0) + 1;
}

console.log('Target Firebase Project:', config.projectId);
console.log('Target Firestore Database:', config.firestoreDatabaseId);
console.log('Mode:', DRY_RUN ? 'DRY RUN (no writes)' : 'APPLY (writing to Firestore)');
console.log('Planned document imports by collection:', JSON.stringify(counts, null, 2));
console.log('Total documents:', operations.length);

if (DRY_RUN) {
  console.log('\nDry run complete. Original backup preserved at data/aarogya-db.json.');
  console.log('To apply with project Owner credentials: GOOGLE_APPLICATION_CREDENTIALS=./key.json node scripts/migrate-json-to-firestore.mjs --apply');
  process.exit(0);
}

// Dynamic import only when applying with authorized credentials
const { initializeApp, applicationDefault } = await import('firebase-admin/app');
const { getFirestore } = await import('firebase-admin/firestore');

const app = initializeApp({
  credential: applicationDefault(),
  projectId: config.projectId,
});
const db = getFirestore(app, config.firestoreDatabaseId);

let written = 0;
let skipped = 0;
for (const op of operations) {
  const ref = db.collection(op.collection).doc(op.id);
  const snap = await ref.get();
  if (snap.exists) {
    skipped += 1;
    continue;
  }
  await ref.set(op.data);
  written += 1;
}

console.log(`Migration finished. Written: ${written}, Skipped (already existed): ${skipped}.`);
