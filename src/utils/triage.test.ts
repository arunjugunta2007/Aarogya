import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sortConsultationQueue,
  isValidIndianMobile,
  generatePatientCodeFromSeq,
  computeFollowUpDate,
  getGreetingForHour,
  detectRedFlagsLocally,
  formatSlotTime12h,
} from './triage';

test('sortConsultationQueue orders emergency first, then high, moderate, routine, unclassified', () => {
  const sorted = sortConsultationQueue([
    { id: 'c1', priority: 'routine', createdAt: '2026-12-22T09:00:00Z' },
    { id: 'c2', priority: 'emergency', createdAt: '2026-12-22T10:00:00Z' },
    { id: 'c3', priority: 'high', createdAt: '2026-12-22T08:00:00Z' },
    { id: 'c4', priority: 'unclassified', createdAt: '2026-12-22T07:00:00Z' },
    { id: 'c5', priority: 'moderate', createdAt: '2026-12-22T09:30:00Z' },
  ]);
  assert.deepEqual(
    sorted.map((x) => x.id),
    ['c2', 'c3', 'c5', 'c1', 'c4']
  );
});

test('isValidIndianMobile validates 10-digit numbers starting with 6-9', () => {
  assert.equal(isValidIndianMobile('9876543210'), true);
  assert.equal(isValidIndianMobile('6000011111'), true);
  assert.equal(isValidIndianMobile('5876543210'), false);
  assert.equal(isValidIndianMobile('987654321'), false);
  assert.equal(isValidIndianMobile('98765432101'), false);
});

test('generatePatientCodeFromSeq formats human-readable AR IDs', () => {
  assert.equal(generatePatientCodeFromSeq(10001), 'AR-10001');
  assert.equal(generatePatientCodeFromSeq(10042), 'AR-10042');
  assert.equal(generatePatientCodeFromSeq(5), 'AR-10001');
});

test('computeFollowUpDate adds days accurately', () => {
  assert.equal(computeFollowUpDate('2026-12-22T00:00:00.000Z', 3), '2026-12-25');
  assert.equal(computeFollowUpDate('2026-12-30T00:00:00.000Z', 5), '2027-01-04');
});

test('getGreetingForHour returns English and Telugu greetings', () => {
  assert.equal(getGreetingForHour(9, 'en'), 'Good Morning');
  assert.equal(getGreetingForHour(14, 'en'), 'Good Afternoon');
  assert.equal(getGreetingForHour(19, 'en'), 'Good Evening');
  assert.equal(getGreetingForHour(9, 'te'), 'శుభోదయం');
});

test('detectRedFlagsLocally flags English and Telugu emergency keywords', () => {
  assert.equal(detectRedFlagsLocally('Severe chest pain for 20 minutes'), true);
  assert.equal(detectRedFlagsLocally('ఛాతీ నొప్పి మరియు ఊపిరి ఆడటం లేదు'), true);
  assert.equal(detectRedFlagsLocally('Mild cold and sneezing for two days'), false);
});

test('formatSlotTime12h converts 24h strings cleanly', () => {
  assert.equal(formatSlotTime12h('09:30'), '9:30 AM');
  assert.equal(formatSlotTime12h('14:15'), '2:15 PM');
  assert.equal(formatSlotTime12h('00:05'), '12:05 AM');
});
