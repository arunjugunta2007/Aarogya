import { isSlotInPastIST } from './op.ts';

export interface DoctorListingLike {
  id: string;
  fullName?: string;
  specialization?: string;
  department?: string;
  available?: boolean;
  listed?: boolean;
  verificationStatus?: string;
  availableSlots?: SlotLike[];
}

export interface SlotLike {
  id: string;
  doctorId: string;
  date: string;
  time: string;
  booked?: boolean;
}

/**
 * Determines whether a doctor record is eligible to appear in the patient / ASHA
 * consultation directory. Preserves professional verification:
 * - Explicitly delisted doctors (`listed === false`) are excluded.
 * - Rejected doctors (`verificationStatus === 'rejected'`) are excluded.
 * - Both `verified` and `pending_review` listed doctors remain visible so newly
 *   registered doctors can be discovered while clearly displaying their status.
 */
export function isDoctorEligibleForListing(doctor?: DoctorListingLike | null): boolean {
  if (!doctor || !doctor.id) return false;
  if (doctor.listed === false) return false;
  if (doctor.verificationStatus === 'rejected') return false;
  return true;
}

/**
 * Filters unbooked, non-past (IST) appointment slots for a specific doctor
 * and sorts them chronologically.
 */
export function filterOpenFutureSlots<T extends SlotLike>(
  slots: T[],
  doctorId: string,
  now: Date = new Date()
): T[] {
  return slots
    .filter((s) => s.doctorId === doctorId && !s.booked && !isSlotInPastIST(s.date, s.time, now))
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
}

/**
 * Sorts eligible doctors consistently across Express and Firestore:
 * 1. Specialty match (if a recommended specialty is supplied)
 * 2. Currently marked `available: true`
 * 3. Professionally `verified` before `pending_review`
 * 4. Has open slots before 0 slots
 * 5. Alphabetical by full name
 */
export function sortDoctorsForConsultation<T extends DoctorListingLike>(
  doctors: T[],
  specialty?: string
): T[] {
  const spec = (specialty || '').trim().toLowerCase();
  return [...doctors].sort((a, b) => {
    if (spec) {
      const aMatch = `${a.specialization || ''} ${a.department || ''}`.toLowerCase().includes(spec) ? 1 : 0;
      const bMatch = `${b.specialization || ''} ${b.department || ''}`.toLowerCase().includes(spec) ? 1 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
    }

    const aAvail = Boolean(a.available) ? 1 : 0;
    const bAvail = Boolean(b.available) ? 1 : 0;
    if (aAvail !== bAvail) return bAvail - aAvail;

    const aVer = a.verificationStatus === 'verified' ? 1 : 0;
    const bVer = b.verificationStatus === 'verified' ? 1 : 0;
    if (aVer !== bVer) return bVer - aVer;

    const aSlots = (a.availableSlots?.length || 0) > 0 ? 1 : 0;
    const bSlots = (b.availableSlots?.length || 0) > 0 ? 1 : 0;
    if (aSlots !== bSlots) return bSlots - aSlots;

    return String(a.fullName || '').localeCompare(String(b.fullName || ''));
  });
}
