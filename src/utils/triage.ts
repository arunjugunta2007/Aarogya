export type PriorityLevel = 'emergency' | 'high' | 'moderate' | 'routine' | 'unclassified';

export const PRIORITY_RANK: Record<PriorityLevel, number> = {
  emergency: 0,
  high: 1,
  moderate: 2,
  routine: 3,
  unclassified: 4,
};

export interface QueueItemLike {
  id: string;
  priority: PriorityLevel;
  createdAt: string;
  slotDate?: string;
  slotTime?: string;
}

export function sortConsultationQueue<T extends QueueItemLike>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const pa = PRIORITY_RANK[a.priority] ?? 4;
    const pb = PRIORITY_RANK[b.priority] ?? 4;
    if (pa !== pb) return pa - pb;
    const slotA = `${a.slotDate || '9999-99-99'} ${a.slotTime || '99:99'}`;
    const slotB = `${b.slotDate || '9999-99-99'} ${b.slotTime || '99:99'}`;
    if (slotA !== slotB) return slotA.localeCompare(slotB);
    return a.createdAt.localeCompare(b.createdAt);
  });
}

export function isValidIndianMobile(digits: string): boolean {
  const cleaned = digits.replace(/\D/g, '');
  return /^[6-9]\d{9}$/.test(cleaned);
}

export function normalizeIndianMobile(input: string): string {
  const cleaned = input.replace(/\D/g, '');
  const ten = cleaned.length === 12 && cleaned.startsWith('91') ? cleaned.slice(2) : cleaned;
  return ten.length === 10 ? `+91${ten}` : `+91${ten}`;
}

export function generatePatientCodeFromSeq(seq: number): string {
  const padded = String(Math.max(10001, seq));
  return `AR-${padded}`;
}

export function computeFollowUpDate(consultationDateIso: string, daysAfter: number): string {
  const base = new Date(consultationDateIso);
  if (Number.isNaN(base.getTime())) {
    const today = new Date();
    today.setDate(today.getDate() + Math.max(1, Math.floor(daysAfter)));
    return today.toISOString().slice(0, 10);
  }
  const target = new Date(base);
  target.setDate(target.getDate() + Math.max(1, Math.floor(daysAfter)));
  return target.toISOString().slice(0, 10);
}

export function getGreetingForHour(hour: number, lang: 'en' | 'te'): string {
  if (lang === 'te') {
    if (hour < 12) return 'శుభోదయం';
    if (hour < 17) return 'శుభ మధ్యాహ్నం';
    return 'శుభ సాయంత్రం';
  }
  if (hour < 12) return 'Good Morning';
  if (hour < 17) return 'Good Afternoon';
  return 'Good Evening';
}

export function detectRedFlagsLocally(text: string): boolean {
  const lower = text.toLowerCase();
  const terms = [
    'chest pain', 'difficulty breathing', 'shortness of breath', 'can\'t breathe',
    'unconscious', 'seizure', 'stroke', 'paralysis', 'severe bleeding', 'heavy bleeding',
    'suicidal', 'poison', 'heart attack', 'choking', 'slurred speech',
    'ఛాతీ నొప్పి', 'ఊపిరి ఆడటం లేదు', 'స్పృహ తప్పడం', 'తీవ్ర రక్తస్రావం', 'ఫిట్స్', 'పక్షవాతం'
  ];
  return terms.some((term) => lower.includes(term));
}

export function formatSlotTime12h(time24: string): string {
  const [hStr, mStr] = time24.split(':');
  const h = Number(hStr);
  const m = Number(mStr || '0');
  if (Number.isNaN(h) || Number.isNaN(m)) return time24;
  const period = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${period}`;
}
