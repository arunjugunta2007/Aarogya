# Aarogya — Intelligent Rural Telemedicine Platform

Aarogya connects **Patients**, **ASHA Health Workers**, and **Doctors** in **Telugu** and **English** with voice-assisted symptom intake, Gemini AI routing, WebRTC video consultations, consent-based note drafting, real-time notifications, digital PDF prescriptions, and automated follow-up reminders.

## Architecture

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Framer Motion, React Router, Lucide Icons, jsPDF
- **Backend**: Express.js (`server.ts`), WebSocket signaling & real-time events (`/ws`), file uploads stored privately outside `public/`
- **AI Integration**: Server-side `@google/genai` Interactions API (`gemini-helium`) for structured Telugu/English symptom triage and post-call draft documentation
- **Firebase**: Firestore provisioned with blueprint (`firebase-blueprint.json`) and deployed security rules (`firestore.rules`)

## Environment Variables

See `.env.example`:
- `GEMINI_API_KEY`: Required for server-side symptom analysis and consultation summary drafting
- `SESSION_SECRET`: Optional HMAC signing secret for auth sessions
- `SMS_API_KEY`: Optional live SMS gateway key (when unset, registration & login screens explicitly display a clearly labeled **Development Mode OTP**)
- `VITE_TURN_URL` / `VITE_TURN_USERNAME` / `VITE_TURN_CREDENTIAL`: Optional TURN server for WebRTC across restrictive rural NATs

## Running & Building

```bash
npm install
npm run dev      # Runs Express + Vite + WebSocket on http://localhost:3000
npm run lint     # TypeScript check
npm run build    # Builds dist/ and bundles server.js
npm start        # Runs production server
```

## Testing

```bash
npx tsx --test src/utils/triage.test.ts
```

## Key Flows

1. **Patient**: `/patient/register` → +91 OTP verification → Dashboard → 6-step **Consult a Doctor** (Telugu/English voice, document upload, Gemini AI analysis, doctor match, slot booking) → Join video room → Receive PDF prescription & follow-up reminder.
2. **ASHA Health Worker**: `/health-worker/register` → Register rural patient **without phone/OTP** → Generates unique `AR-10001` ID → Verify & open assisted patient dashboard with `"Assisting [Name] — AR-10001"` banner → Submit consultations and join calls with the patient.
3. **Doctor**: `/doctor/register` → Manage IST appointment slots → Priority-sorted triage queue → Accept (creates video room) or Reject (preserves symptoms for patient rebooking) → Conduct video/audio-only call → Consent-based transcription → Gemini draft summary approval → Digital prescription editor & PDF download.
4. **Optional Hackathon Seed**: Newly registered users start with clean empty states. Inside the **Choose Doctor** step, click **Load Sample Hackathon Doctors** to populate two explicitly labeled sample verified doctors and slots.
