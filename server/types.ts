export type UserRole = 'patient' | 'health_worker' | 'doctor';

export type VerificationStatus = 'pending_review' | 'verified' | 'rejected';

export type ConsultationStatus =
  | 'pending'
  | 'accepted'
  | 'completed'
  | 'rejected'
  | 'cancelled'
  | 'follow_up_required';

export type PriorityLevel = 'emergency' | 'high' | 'moderate' | 'routine' | 'unclassified';

export interface UserRecord {
  id: string;
  role: UserRole;
  fullName: string;
  mobile: string;
  email?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PatientRecord {
  id: string;
  patientCode: string; // e.g., AR-10001
  userId?: string; // linked if direct patient account exists
  assignedWorkerId?: string; // linked if ASHA-assisted
  fullName: string;
  age?: number;
  gender?: string;
  mobile?: string;
  email?: string;
  emergencyContact?: string;
  address?: string;
  assisted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HealthWorkerRecord {
  id: string;
  userId: string;
  workerCode: string;
  fullName: string;
  mobile: string;
  village: string;
  district: string;
  state: string;
  verificationStatus: VerificationStatus;
  createdAt: string;
  updatedAt: string;
}

export type ConsultationType = 'ONLINE' | 'OP';

export type ConsultationModePreference = 'online_only' | 'op_only' | 'both';

export type OpBookingStatus =
  | 'pending'
  | 'confirmed'
  | 'checked_in'
  | 'in_consultation'
  | 'completed'
  | 'rejected'
  | 'cancelled'
  | 'absent'
  | 'skipped'
  | 'rescheduled';

export type OpQueueStatus =
  | 'not_checked_in'
  | 'waiting'
  | 'called'
  | 'in_consultation'
  | 'completed'
  | 'skipped'
  | 'absent';

export type PaymentStatus = 'NOT_REQUIRED' | 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED';

export type PaymentMode = 'FREE' | 'DEV_SIMULATED' | 'RAZORPAY';

export interface SimulatedPaymentRecord {
  id: string;
  consultationId: string;
  consultationCode?: string;
  patientId: string;
  patientName: string;
  patientCode: string;
  doctorId: string;
  doctorName: string;
  initiatedById: string;
  initiatedByRole: UserRole;
  amount: number;
  currency: 'INR';
  outcome: 'success' | 'failed';
  paymentId: string;
  paymentOrderId: string;
  paymentMode: 'DEV_SIMULATED';
  isSimulatedPayment: true;
  createdAt: string;
}

export interface HospitalRecord {
  id: string;
  name: string;
  hospitalType: string;
  address: string;
  city: string;
  district: string;
  state: string;
  pincode: string;
  latitude?: number;
  longitude?: number;
  workingHours?: string;
  specialties: string[];
  registeredDoctorIds: string[];
  participating: boolean;
  isSample?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DoctorRecord {
  id: string;
  userId: string;
  fullName: string;
  mobile: string;
  email: string;
  registrationNumber: string;
  medicalCouncil: string;
  specialization: string;
  department?: string;
  qualifications: string;
  experienceYears: number;
  hospitalId?: string;
  hospitalName: string;
  hospitalAddress?: string;
  hospitalType?: string;
  city?: string;
  district?: string;
  state?: string;
  pincode?: string;
  latitude?: number;
  longitude?: number;
  consultationFee?: number;
  consultationMode?: ConsultationModePreference;
  opConsultationFee?: number;
  onlineConsultationFee?: number;
  opConsultationDurationMin?: number;
  maxDailyOpAppointments?: number;
  opWorkingDays?: string[];
  opStartTime?: string;
  opEndTime?: string;
  opBreakStart?: string;
  opBreakEnd?: string;
  languages: string[];
  profilePhotoUrl?: string;
  verificationDocs: string[];
  verificationStatus: VerificationStatus;
  available: boolean;
  listed?: boolean;
  consultationDurationMin: number;
  createdAt: string;
  updatedAt: string;
}

export interface DoctorVerificationRecord {
  id: string;
  doctorId: string;
  registrationNumber: string;
  medicalCouncil: string;
  documents: string[];
  status: VerificationStatus;
  reviewedAt?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkerPatientAssignment {
  id: string;
  workerId: string;
  patientId: string;
  patientCode: string;
  assignedAt: string;
  active: boolean;
}

export interface DoctorAvailabilityRecord {
  id: string;
  doctorId: string;
  workingDays: string[];
  startTime: string;
  endTime: string;
  breakStart?: string;
  breakEnd?: string;
  slotDurationMin: number;
  blockedDates: string[];
  timezone: string;
  updatedAt: string;
}

export interface AppointmentSlot {
  id: string;
  doctorId: string;
  hospitalId?: string;
  consultationType?: ConsultationType | 'BOTH';
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  durationMin: number;
  booked: boolean;
  consultationId?: string;
  createdAt: string;
}

export interface SymptomAssessment {
  id: string;
  patientId: string;
  rawSymptoms: string;
  language: string;
  symptoms: string[];
  symptomSummary: string;
  recommendedSpecialties: string[];
  priority: PriorityLevel;
  redFlagDetected: boolean;
  requiresClinicalReview: boolean;
  additionalQuestions: string[];
  createdAt: string;
}

export interface ConsultationRecord {
  id: string;
  consultationCode: string;
  consultationType?: ConsultationType;
  bookingId?: string;
  opNumber?: string;
  tokenNumber?: string;
  tokenSeq?: number;
  patientId: string;
  patientName: string;
  patientCode: string;
  patientAge?: number;
  patientGender?: string;
  workerId?: string;
  ashaWorkerId?: string;
  doctorId: string;
  doctorName: string;
  doctorSpecialization: string;
  department?: string;
  hospitalId?: string;
  hospitalName?: string;
  hospitalAddress?: string;
  hospitalLatitude?: number;
  hospitalLongitude?: number;
  slotId?: string;
  slotDate: string;
  slotTime: string;
  reportingTime?: string;
  durationMin?: number;
  symptoms: string;
  duration?: string;
  severity?: string;
  additionalInfo?: string;
  language: string;
  symptomAssessmentId?: string;
  symptomSummary?: string;
  priority: PriorityLevel;
  redFlagDetected: boolean;
  status: ConsultationStatus;
  bookingStatus?: OpBookingStatus;
  queueStatus?: OpQueueStatus;
  qrReference?: string;
  attachedReportIds: string[];
  roomId?: string;
  rejectionReason?: string;
  suggestedSlotNote?: string;
  checkedInAt?: string;
  consultationStartedAt?: string;
  consultationCompletedAt?: string;
  // Razorpay-ready payment schema
  consultationFee?: number;
  currency?: 'INR';
  paymentStatus?: PaymentStatus;
  paymentAmount?: number | null;
  paymentId?: string | null;
  paymentOrderId?: string | null;
  paymentMethod?: string | null;
  paymentTransactionId?: string | null;
  paidAt?: string | null;
  paymentMode?: PaymentMode | null;
  isSimulatedPayment?: boolean;
  refundStatus?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OpQueueRecord {
  id: string; // `${doctorId}_${hospitalId}_${date}`
  doctorId: string;
  hospitalId: string;
  date: string;
  currentToken?: string | null;
  currentAppointmentId?: string | null;
  lastTokenSeq: number;
  updatedAt: string;
}

export interface OpTokenCounterRecord {
  id: string; // `${doctorId}_${hospitalId}_${date}`
  doctorId: string;
  hospitalId: string;
  date: string;
  value: number;
  updatedAt: string;
}

export interface OpCheckInRecord {
  id: string;
  appointmentId: string;
  opNumber: string;
  tokenNumber: string;
  hospitalId: string;
  doctorId: string;
  checkedInById: string;
  checkedInByRole: UserRole;
  method: 'qr_scan' | 'manual_op_number';
  checkedInAt: string;
}

export interface ConsultationRoom {
  id: string;
  consultationId: string;
  doctorId: string;
  patientId: string;
  workerId?: string;
  status: 'ready' | 'active' | 'ended';
  createdAt: string;
  endedAt?: string;
}

export interface ConsultationSummary {
  id: string;
  consultationId: string;
  patientId: string;
  patientName: string;
  patientCode: string;
  doctorId: string;
  doctorName: string;
  dateTime: string;
  symptoms: string;
  duration: string;
  medicalHistory: string;
  doctorObservations: string;
  discussionSummary: string;
  medicalSuggestions: string;
  medicationInstructions: string;
  recommendedFollowUpDate: string;
  needsConfirmation: string[];
  transcript?: string;
  approved: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MedicalReportRecord {
  id: string;
  reportCode: string;
  patientId: string;
  patientCode: string;
  name: string;
  category:
    | 'Blood Test'
    | 'ECG'
    | 'X-Ray'
    | 'MRI'
    | 'CT Scan'
    | 'Laboratory Report'
    | 'Previous Prescription'
    | 'Other Documents';
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  uploadedById: string;
  uploadedByRole: UserRole;
  consultationId?: string;
  source: 'uploaded' | 'external_prescription';
  createdAt: string;
}

export interface MedicationItem {
  id: string;
  prescriptionId: string;
  name: string;
  dosage: string;
  frequency: string;
  duration: string;
  timing: string;
  instructions: string;
}

export interface PrescriptionRecord {
  id: string;
  prescriptionCode: string;
  consultationId: string;
  patientId: string;
  patientName: string;
  patientCode: string;
  doctorId: string;
  doctorName: string;
  doctorSpecialization: string;
  workerId?: string;
  medications: MedicationItem[];
  suggestions: string;
  lifestyle: string;
  recommendedTests: string;
  followUpRequired: boolean;
  followUpDays?: number;
  followUpDate?: string;
  status: 'draft' | 'approved';
  source: 'aarogya' | 'external';
  issuedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationRecord {
  id: string;
  recipientId: string;
  recipientRole: UserRole;
  type:
    | 'consultation_request'
    | 'emergency_flag'
    | 'accepted'
    | 'rejected'
    | 'room_ready'
    | 'prescription'
    | 'report'
    | 'follow_up'
    | 'patient_joined'
    | 'summary_ready'
    | 'op_request'
    | 'op_accepted'
    | 'op_rejected'
    | 'op_slip_ready'
    | 'op_rescheduled'
    | 'op_cancelled'
    | 'op_checked_in'
    | 'op_token_approaching'
    | 'op_turn_arrived'
    | 'op_completed'
    | 'payment_required'
    | 'payment_received'
    | 'payment_failed';
  title: string;
  body: string;
  patientName?: string;
  patientCode?: string;
  doctorName?: string;
  consultationId?: string;
  link?: string;
  read: boolean;
  createdAt: string;
}

export interface FollowUpReminderRecord {
  id: string;
  consultationId: string;
  prescriptionId?: string;
  patientId: string;
  patientName: string;
  patientCode: string;
  doctorId: string;
  doctorName: string;
  workerId?: string;
  recipientIds: string[];
  dueDate: string; // YYYY-MM-DD
  reason: string;
  notified: boolean;
  completed: boolean;
  createdAt: string;
}

export interface ConsentRecord {
  id: string;
  consultationId: string;
  participantId: string;
  participantRole: UserRole;
  type: 'transcription';
  granted: boolean;
  timestamp: string;
}

export interface AuditLogRecord {
  id: string;
  actorId: string;
  actorRole: UserRole | 'system';
  action: string;
  entityType: string;
  entityId: string;
  detail?: string;
  createdAt: string;
}

export interface DatabaseSchema {
  seq: {
    patient: number;
    consultation: number;
    report: number;
    prescription: number;
    op: number;
    booking: number;
  };
  users: UserRecord[];
  patients: PatientRecord[];
  healthWorkers: HealthWorkerRecord[];
  doctors: DoctorRecord[];
  hospitals: HospitalRecord[];
  doctorVerification: DoctorVerificationRecord[];
  workerPatientAssignments: WorkerPatientAssignment[];
  doctorAvailability: DoctorAvailabilityRecord[];
  appointmentSlots: AppointmentSlot[];
  symptomAssessments: SymptomAssessment[];
  consultations: ConsultationRecord[];
  consultationRequests: ConsultationRecord[];
  opAppointments: ConsultationRecord[];
  opQueues: OpQueueRecord[];
  opTokenCounters: OpTokenCounterRecord[];
  opCheckIns: OpCheckInRecord[];
  consultationRooms: ConsultationRoom[];
  consultationSummaries: ConsultationSummary[];
  medicalReports: MedicalReportRecord[];
  prescriptions: PrescriptionRecord[];
  medications: MedicationItem[];
  notifications: NotificationRecord[];
  followUpReminders: FollowUpReminderRecord[];
  consentRecords: ConsentRecord[];
  auditLogs: AuditLogRecord[];
  simulatedPayments: SimulatedPaymentRecord[];
}
