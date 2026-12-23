import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isDoctorEligibleForListing,
  filterOpenFutureSlots,
  sortDoctorsForConsultation,
} from './doctors.ts';

test('isDoctorEligibleForListing allows listed verified and pending_review doctors', () => {
  assert.equal(
    isDoctorEligibleForListing({ id: 'd1', listed: true, verificationStatus: 'verified' }),
    true
  );
  assert.equal(
    isDoctorEligibleForListing({ id: 'd2', listed: true, verificationStatus: 'pending_review' }),
    true
  );
  // Legacy Express records without `listed` remain visible unless explicitly delisted
  assert.equal(
    isDoctorEligibleForListing({ id: 'd3', verificationStatus: 'pending_review' }),
    true
  );
});

test('isDoctorEligibleForListing hides explicitly delisted or rejected doctors', () => {
  assert.equal(
    isDoctorEligibleForListing({ id: 'd4', listed: false, verificationStatus: 'verified' }),
    false
  );
  assert.equal(
    isDoctorEligibleForListing({ id: 'd5', listed: true, verificationStatus: 'rejected' }),
    false
  );
  assert.equal(isDoctorEligibleForListing(null), false);
});

test('filterOpenFutureSlots excludes booked, other-doctor, and past IST slots', () => {
  const fixedNow = new Date('2026-12-22T06:00:00Z'); // 11:30 IST
  const slots = [
    { id: 's1', doctorId: 'docA', date: '2026-12-22', time: '10:00', booked: false }, // past
    { id: 's2', doctorId: 'docA', date: '2026-12-22', time: '12:00', booked: true }, // booked
    { id: 's3', doctorId: 'docB', date: '2026-12-22', time: '14:00', booked: false }, // other doc
    { id: 's4', doctorId: 'docA', date: '2026-12-23', time: '09:30', booked: false }, // future
    { id: 's5', doctorId: 'docA', date: '2026-12-22', time: '16:00', booked: false }, // future today
  ];

  const open = filterOpenFutureSlots(slots, 'docA', fixedNow);
  assert.deepEqual(
    open.map((s) => s.id),
    ['s5', 's4']
  );
});

test('sortDoctorsForConsultation keeps 0-slot available doctors and sorts predictably', () => {
  const docs = [
    {
      id: 'away',
      fullName: 'Dr. Away',
      specialization: 'Cardiology',
      available: false,
      verificationStatus: 'verified',
      availableSlots: [{ id: 's1', doctorId: 'away', date: '2026-12-24', time: '10:00' }],
    },
    {
      id: 'pendingNoSlots',
      fullName: 'Dr. Arun',
      specialization: 'Cardiology',
      available: true,
      verificationStatus: 'pending_review',
      availableSlots: [],
    },
    {
      id: 'verifiedWithSlots',
      fullName: 'Dr. Kavitha',
      specialization: 'General Medicine',
      available: true,
      verificationStatus: 'verified',
      availableSlots: [{ id: 's2', doctorId: 'verifiedWithSlots', date: '2026-12-24', time: '11:00' }],
    },
  ];

  // Without specialty filter: available & verified first, then available pending_review (0 slots still included!), then away
  assert.deepEqual(
    sortDoctorsForConsultation(docs).map((d) => d.id),
    ['verifiedWithSlots', 'pendingNoSlots', 'away']
  );

  // With Cardiology filter: Cardiology doctors come first, available before away
  assert.deepEqual(
    sortDoctorsForConsultation(docs, 'cardiology').map((d) => d.id),
    ['pendingNoSlots', 'away', 'verifiedWithSlots']
  );
});
