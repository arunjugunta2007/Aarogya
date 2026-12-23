# Aarogya — Cloud Firestore Migration Plan

## Existing Firebase Target (Reused — No Duplicate Projects Created)

- **Firebase Project ID:** `leafy-edge-q2w8r`
- **Firestore Database ID:** `ai-studio-01c48a25-0861-47dd-8d7b-6819e475bda3`
- **Firebase Console:** https://console.firebase.google.com/project/leafy-edge-q2w8r/firestore/databases/ai-studio-01c48a25-0861-47dd-8d7b-6819e475bda3/data
- **Tier:** Starter / Free Tier (no paid billing enabled)

## Preserved Legacy Backup (`data/aarogya-db.json`)

The existing local JSON file is **preserved untouched** as a read-only backup. Current inventory:

- `users`: 3 records (1 patient, 1 ASHA health worker, 1 doctor)
- `patients`: 4 records (`AR-10001`–`AR-10004`, including 3 ASHA-assisted phoneless patients)
- `healthWorkers`: 1 record
- `doctors`: 1 record (+ 1 `doctorAvailability`)
- `workerPatientAssignments`: 3 records (mapped to `patientAssignments`)
- `auditLogs`: 9 records

New Firestore patient IDs start atomically at **`AR-10005`** via `/counters/patientSeq` so they never collide with migrated legacy codes.

## All 15 Cloud Firestore Collections

1. `users` — private authenticated account profiles (strict owner read/write, immutable `role`)
2. `patients` — direct & ASHA-assisted patient profiles (`ownerUid` / `assignedWorkerId` scoped)
3. `doctors` — non-PII doctor directory entries (contact details isolated in `users`)
4. `healthWorkers` — ASHA worker profiles (owner read/write, `verificationStatus` locked)
5. `patientAssignments` — explicit ASHA-to-patient assignments created atomically on registration
6. `consultations` — triage & consultation records (participant scoped, atomic booking, terminal-state locking)
7. `appointmentSlots` — deterministic IDs (`slot_<doc>_<YYYYMMDD>_<HHMM>`) prevent duplicate doctor slots; atomic `booked` transitions prevent double booking
8. `doctorAvailability` — doctor working-hours settings in IST
9. `medicalReports` (+ `/chunks` subcollection) — secure metadata & bounded base64 document chunks enforced by parent `ownerUid`, `workerId`, and `doctorIds` (avoids paid Storage activation)
10. `prescriptions` — doctor-issued digital prescriptions linked to consultations
11. `notifications` — real-time user notifications with patient name & ID
12. `followUpReminders` — scheduled follow-up reminders (in-app sweep runs automatically while dashboard is open; background Cloud Functions require Blaze billing so are intentionally not enabled)
13. `videoRooms` (+ `/candidates` & `/transcripts` subcollections) — authenticated WebRTC signaling rooms (legacy `consultationRooms` rules retained for backward compatibility)
14. `consultationMessages` — real-time participant-only consultation messages
15. `consultationSummaries` — doctor-reviewed & approved post-consultation summaries

Supporting collections retained: `consentRecords`, `auditLogs`, `counters/patientSeq`, and legacy `consultationRooms`.

## Safe Migration Procedure

1. **Dry-run preview (safe inside AI Studio — zero writes):**
   ```bash
   node scripts/migrate-json-to-firestore.mjs --dry-run
   ```
2. **Apply migration (local machine with project Owner credentials):**
   Because Firebase Starter Tier inside AI Studio preview does not grant IAM permissions for server-side Firebase Admin SDK writes, run `--apply` from your local computer only when ready:
   ```bash
   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json \
     node scripts/migrate-json-to-firestore.mjs --apply
   ```
   The script is **idempotent**: existing Firestore documents are skipped and `data/aarogya-db.json` is never modified or deleted.
3. **Verify in Firebase Console:** Confirm counts match in the console link above before archiving the local JSON backup.
4. **Authentication note for Demo OTP:**
   - **Continue with Google** is already enabled and saves directly to Cloud Firestore with full cross-device persistence.
   - **Firebase Anonymous Authentication** is currently **disabled** on `leafy-edge-q2w8r` (`ADMIN_ONLY_OPERATION`). To enable isolated Demo OTP Firestore sessions (with one-click **Link Google Account** upgrade), turn on **Authentication → Sign-in method → Anonymous** in the Firebase Console (free on Starter Tier). Demo OTP is never treated as verified Firebase phone authentication.
