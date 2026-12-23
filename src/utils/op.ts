export type PaymentStatus =
  | 'NOT_REQUIRED'
  | 'PENDING'
  | 'PAID'
  | 'FAILED'
  | 'REFUNDED';

export type PaymentMode = 'FREE' | 'DEV_SIMULATED' | 'RAZORPAY';

export interface ConsultationPaymentFields {
  consultationFee: number;
  currency: 'INR';
  paymentStatus: PaymentStatus;
  paymentAmount: number | null;
  paymentId: string | null;
  paymentOrderId: string | null;
  paidAt: string | null;
  paymentMode: PaymentMode | null;
  isSimulatedPayment: boolean;
}

export function normalizeConsultationFee(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0;
  const num = typeof value === 'string' ? Number(value.trim()) : Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(100000, Math.round(num));
}

export function parseValidConsultationFee(value: unknown): { ok: true; value: number } | { ok: false; error: string } {
  if (value === null || value === undefined || value === '') {
    return { ok: false, error: 'Please enter a valid consultation fee (0 or more).' };
  }
  const raw = typeof value === 'string' ? value.trim() : value;
  const num = Number(raw);
  if (!Number.isFinite(num) || Number.isNaN(num)) {
    return { ok: false, error: 'Consultation fee must be a valid number.' };
  }
  if (num < 0) {
    return { ok: false, error: 'Consultation fee cannot be negative. Enter 0 for free consultations.' };
  }
  if (num > 100000) {
    return { ok: false, error: 'Consultation fee cannot exceed ₹1,00,000.' };
  }
  return { ok: true, value: Math.round(num) };
}

export function resolveDoctorFee(doctor?: {
  consultationFee?: number | null;
  onlineConsultationFee?: number | null;
  opConsultationFee?: number | null;
} | null): number {
  if (!doctor) return 0;
  if (typeof doctor.consultationFee === 'number' && Number.isFinite(doctor.consultationFee) && doctor.consultationFee >= 0) {
    return Math.round(doctor.consultationFee);
  }
  if (typeof doctor.onlineConsultationFee === 'number' && Number.isFinite(doctor.onlineConsultationFee) && doctor.onlineConsultationFee >= 0) {
    return Math.round(doctor.onlineConsultationFee);
  }
  if (typeof doctor.opConsultationFee === 'number' && Number.isFinite(doctor.opConsultationFee) && doctor.opConsultationFee >= 0) {
    return Math.round(doctor.opConsultationFee);
  }
  return 0;
}

export function formatInrFee(fee?: number | null): string {
  const safeFee = normalizeConsultationFee(fee);
  if (safeFee === 0) return 'Free (₹0)';
  return `₹${safeFee.toLocaleString('en-IN')}`;
}

export function getInitialPaymentFields(fee?: number | null): ConsultationPaymentFields {
  const safeFee = normalizeConsultationFee(fee);
  return {
    consultationFee: safeFee,
    currency: 'INR',
    paymentStatus: safeFee === 0 ? 'NOT_REQUIRED' : 'PENDING',
    paymentAmount: safeFee === 0 ? 0 : null,
    paymentId: null,
    paymentOrderId: null,
    paidAt: null,
    paymentMode: safeFee === 0 ? 'FREE' : null,
    isSimulatedPayment: false,
  };
}

export interface VideoAccessCheckLike {
  status?: string | null;
  consultationFee?: number | null;
  paymentStatus?: string | null;
}

export function isVideoRoomUnlocked(consultation?: VideoAccessCheckLike | null): boolean {
  if (!consultation) return false;
  const status = String(consultation.status || '');
  if (!['accepted', 'completed', 'follow_up_required'].includes(status)) {
    return false;
  }
  const fee = normalizeConsultationFee(consultation.consultationFee);
  if (fee === 0) return true;
  const payStatus = String(consultation.paymentStatus || '');
  return payStatus === 'PAID' || payStatus === 'NOT_REQUIRED';
}

export function needsConsultationPayment(consultation?: VideoAccessCheckLike | null): boolean {
  if (!consultation) return false;
  if (String(consultation.status || '') !== 'accepted') return false;
  const fee = normalizeConsultationFee(consultation.consultationFee);
  if (fee <= 0) return false;
  const payStatus = String(consultation.paymentStatus || 'PENDING');
  return payStatus !== 'PAID' && payStatus !== 'NOT_REQUIRED';
}

export function buildAcceptedFeeNotificationBody(opts: {
  doctorName: string;
  patientName: string;
  patientCode: string;
  consultationFee: number;
  isWorker?: boolean;
}): string {
  const safeFee = normalizeConsultationFee(opts.consultationFee);
  const docLabel = opts.doctorName.startsWith('Dr.') ? opts.doctorName : `Dr. ${opts.doctorName}`;
  const prefix = opts.isWorker ? `Patient: ${opts.patientName} (${opts.patientCode}) · ` : '';
  if (safeFee > 0) {
    return `${prefix}Your consultation with ${docLabel} has been accepted. Please pay ₹${safeFee} to join the consultation.`;
  }
  return `${prefix}Your consultation with ${docLabel} has been accepted. No consultation fee is required — join the video room when ready.`;
}

export function getPaymentStatusLabel(status?: string | null, isSimulated?: boolean, fee?: number | null): string {
  const safeFee = normalizeConsultationFee(fee);
  const s = String(status || (safeFee === 0 ? 'NOT_REQUIRED' : 'PENDING')).toUpperCase();
  if (s === 'PAID') return isSimulated ? 'Paid (Dev Simulated)' : 'Paid';
  if (s === 'NOT_REQUIRED' || s === 'FREE') return 'No Fee Required';
  if (s === 'FAILED') return 'Payment Failed';
  if (s === 'REFUNDED') return 'Refunded';
  return safeFee > 0 ? `Payment Pending (₹${safeFee})` : 'No Fee Required';
}

export function getTodayIST(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value || '2026';
  const month = parts.find((p) => p.type === 'month')?.value || '01';
  const day = parts.find((p) => p.type === 'day')?.value || '01';
  return `${year}-${month}-${day}`;
}

export function getCurrentTimeIST(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const hour = parts.find((p) => p.type === 'hour')?.value || '00';
  const minute = parts.find((p) => p.type === 'minute')?.value || '00';
  return `${hour === '24' ? '00' : hour}:${minute}`;
}

export function isSlotInPastIST(date: string, time: string, now: Date = new Date()): boolean {
  const today = getTodayIST(now);
  if (date < today) return true;
  if (date > today) return false;
  const nowTime = getCurrentTimeIST(now);
  return time <= nowTime;
}

export type SlotPeriod = 'morning' | 'afternoon' | 'evening';

export function getSlotPeriod(time24: string): SlotPeriod {
  const [hStr] = String(time24 || '09:00').split(':');
  const h = Number(hStr);
  if (Number.isNaN(h) || h < 12) return 'morning';
  if (h < 17) return 'afternoon';
  return 'evening';
}

export function groupSlotsByPeriod<T extends { time: string }>(slots: T[]): Record<SlotPeriod, T[]> {
  const grouped: Record<SlotPeriod, T[]> = { morning: [], afternoon: [], evening: [] };
  const sorted = [...slots].sort((a, b) => a.time.localeCompare(b.time));
  for (const s of sorted) {
    grouped[getSlotPeriod(s.time)].push(s);
  }
  return grouped;
}

export function timeToMinutes(hhmm: string): number {
  const [h, m] = String(hhmm || '00:00').split(':').map((x) => Number(x));
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

export function minutesToTime(total: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.floor(total)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function generateDailySlotTimes(opts: {
  startTime: string;
  endTime: string;
  breakStart?: string;
  breakEnd?: string;
  durationMin: number;
  maxSlots?: number;
}): string[] {
  const start = timeToMinutes(opts.startTime);
  const end = timeToMinutes(opts.endTime);
  const step = Math.max(10, Math.min(60, Math.round(opts.durationMin || 15)));
  const brkStart = opts.breakStart ? timeToMinutes(opts.breakStart) : -1;
  const brkEnd = opts.breakEnd ? timeToMinutes(opts.breakEnd) : -1;
  const max = opts.maxSlots && opts.maxSlots > 0 ? Math.min(60, Math.floor(opts.maxSlots)) : 40;

  const times: string[] = [];
  for (let cur = start; cur + step <= end && times.length < max; cur += step) {
    if (brkStart >= 0 && brkEnd > brkStart && cur < brkEnd && cur + step > brkStart) {
      continue;
    }
    times.push(minutesToTime(cur));
  }
  return times;
}
