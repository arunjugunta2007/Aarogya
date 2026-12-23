import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAcceptedFeeNotificationBody,
  formatInrFee,
  getInitialPaymentFields,
  getPaymentStatusLabel,
  getSlotPeriod,
  groupSlotsByPeriod,
  isSlotInPastIST,
  isVideoRoomUnlocked,
  needsConsultationPayment,
  normalizeConsultationFee,
  parseValidConsultationFee,
  resolveDoctorFee,
} from './op';

test('normalizes and validates consultation fee (OP fee) including ₹0 free consultations', () => {
  assert.equal(normalizeConsultationFee(0), 0);
  assert.equal(normalizeConsultationFee(150), 150);
  assert.equal(normalizeConsultationFee('250.4'), 250);
  assert.equal(normalizeConsultationFee(-10), 0);
  assert.equal(normalizeConsultationFee(undefined), 0);

  assert.deepEqual(parseValidConsultationFee('0'), { ok: true, value: 0 });
  assert.deepEqual(parseValidConsultationFee(150), { ok: true, value: 150 });
  assert.equal(parseValidConsultationFee('-5').ok, false);
  assert.equal(parseValidConsultationFee('abc').ok, false);
  assert.equal(parseValidConsultationFee('').ok, false);
  assert.equal(parseValidConsultationFee(150000).ok, false);
});

test('resolves doctor fee from consultationFee with legacy fallback and formats INR', () => {
  assert.equal(resolveDoctorFee({ consultationFee: 150, onlineConsultationFee: 99 }), 150);
  assert.equal(resolveDoctorFee({ onlineConsultationFee: 200 }), 200);
  assert.equal(resolveDoctorFee({ opConsultationFee: 300 }), 300);
  assert.equal(resolveDoctorFee({}), 0);
  assert.equal(formatInrFee(0), 'Free (₹0)');
  assert.equal(formatInrFee(150), '₹150');
  assert.equal(formatInrFee(1200), '₹1,200');
});

test('builds Razorpay-ready initial payment fields for free and paid consultations', () => {
  const free = getInitialPaymentFields(0);
  assert.equal(free.consultationFee, 0);
  assert.equal(free.currency, 'INR');
  assert.equal(free.paymentStatus, 'NOT_REQUIRED');
  assert.equal(free.paymentAmount, 0);
  assert.equal(free.paymentId, null);
  assert.equal(free.paymentOrderId, null);
  assert.equal(free.paidAt, null);
  assert.equal(free.isSimulatedPayment, false);

  const paid = getInitialPaymentFields(150);
  assert.equal(paid.consultationFee, 150);
  assert.equal(paid.currency, 'INR');
  assert.equal(paid.paymentStatus, 'PENDING');
  assert.equal(paid.paymentAmount, null);
  assert.equal(paid.paidAt, null);
  assert.equal(paid.isSimulatedPayment, false);
});

test('enforces video room lock until paid for fee > 0 and unlocks immediately for ₹0', () => {
  assert.equal(isVideoRoomUnlocked({ status: 'pending', consultationFee: 0, paymentStatus: 'NOT_REQUIRED' }), false);
  assert.equal(isVideoRoomUnlocked({ status: 'rejected', consultationFee: 150, paymentStatus: 'NOT_REQUIRED' }), false);
  assert.equal(isVideoRoomUnlocked({ status: 'accepted', consultationFee: 0, paymentStatus: 'NOT_REQUIRED' }), true);
  assert.equal(isVideoRoomUnlocked({ status: 'accepted', consultationFee: 150, paymentStatus: 'PENDING' }), false);
  assert.equal(isVideoRoomUnlocked({ status: 'accepted', consultationFee: 150, paymentStatus: 'FAILED' }), false);
  assert.equal(isVideoRoomUnlocked({ status: 'accepted', consultationFee: 150, paymentStatus: 'PAID' }), true);

  assert.equal(needsConsultationPayment({ status: 'accepted', consultationFee: 150, paymentStatus: 'PENDING' }), true);
  assert.equal(needsConsultationPayment({ status: 'accepted', consultationFee: 150, paymentStatus: 'FAILED' }), true);
  assert.equal(needsConsultationPayment({ status: 'accepted', consultationFee: 150, paymentStatus: 'PAID' }), false);
  assert.equal(needsConsultationPayment({ status: 'accepted', consultationFee: 0, paymentStatus: 'NOT_REQUIRED' }), false);
  assert.equal(needsConsultationPayment({ status: 'pending', consultationFee: 150, paymentStatus: 'PENDING' }), false);
});

test('builds required acceptance notification copy for patient and ASHA-assisted bookings', () => {
  assert.equal(
    buildAcceptedFeeNotificationBody({
      doctorName: 'Ravi Kumar',
      patientName: 'Sita Devi',
      patientCode: 'AR-10001',
      consultationFee: 150,
    }),
    'Your consultation with Dr. Ravi Kumar has been accepted. Please pay ₹150 to join the consultation.'
  );
  assert.equal(
    buildAcceptedFeeNotificationBody({
      doctorName: 'Dr. Ravi Kumar',
      patientName: 'Sita Devi',
      patientCode: 'AR-10001',
      consultationFee: 150,
      isWorker: true,
    }),
    'Patient: Sita Devi (AR-10001) · Your consultation with Dr. Ravi Kumar has been accepted. Please pay ₹150 to join the consultation.'
  );
  assert.match(
    buildAcceptedFeeNotificationBody({
      doctorName: 'Dr. Kavitha Reddy',
      patientName: 'Sita Devi',
      patientCode: 'AR-10001',
      consultationFee: 0,
    }),
    /No consultation fee is required/
  );
  assert.equal(getPaymentStatusLabel('PAID', true, 150), 'Paid (Dev Simulated)');
  assert.equal(getPaymentStatusLabel('PAID', false, 150), 'Paid');
  assert.equal(getPaymentStatusLabel('PENDING', false, 150), 'Payment Pending (₹150)');
});

test('groups appointment slots into morning, afternoon, and evening and checks past slots in IST', () => {
  assert.equal(getSlotPeriod('09:30'), 'morning');
  assert.equal(getSlotPeriod('12:00'), 'afternoon');
  assert.equal(getSlotPeriod('17:00'), 'evening');
  const grouped = groupSlotsByPeriod([{ time: '18:00' }, { time: '10:30' }, { time: '14:15' }]);
  assert.deepEqual(grouped.morning.map((s) => s.time), ['10:30']);
  assert.deepEqual(grouped.afternoon.map((s) => s.time), ['14:15']);
  assert.deepEqual(grouped.evening.map((s) => s.time), ['18:00']);

  const now = new Date('2026-12-22T06:00:00Z'); // 11:30 IST
  assert.equal(isSlotInPastIST('2026-12-22', '10:00', now), true);
  assert.equal(isSlotInPastIST('2026-12-22', '12:00', now), false);
});
