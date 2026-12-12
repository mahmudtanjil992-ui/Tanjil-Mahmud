import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLoanDescription,
  computeLoanRemaining,
  computeSavingsTotalsByGoal,
  escapeCsvCell,
  getDhakaDaysAgoISO,
  parseCombinedDescription,
  parseLoanDescription,
} from './ledgerMappers';

test('parseCombinedDescription extracts category, business tag, reference, and memo without duplication', () => {
  const parsed = parseCombinedDescription(
    'Monthly Contribution — [Dhaka Agro] — April installment — Ref: TRX-8821'
  );
  assert.equal(parsed.category, 'Monthly Contribution');
  assert.equal(parsed.businessTag, 'Dhaka Agro');
  assert.equal(parsed.referenceNo, 'TRX-8821');
  assert.equal(parsed.displayDesc, 'April installment');
});

test('parseCombinedDescription handles category-only description without repeating it in displayDesc', () => {
  const parsed = parseCombinedDescription('Retail');
  assert.equal(parsed.category, 'Retail');
  assert.equal(parsed.displayDesc, '');
});

test('parseCombinedDescription preserves full memo when explicit category exists', () => {
  const parsed = parseCombinedDescription('Cash from customer — Ref: R-10', 'Sales');
  assert.equal(parsed.category, 'Sales');
  assert.equal(parsed.referenceNo, 'R-10');
  assert.equal(parsed.displayDesc, 'Cash from customer');
});

test('buildLoanDescription and parseLoanDescription round-trip without duplicating borrower name', () => {
  const encoded = buildLoanDescription({
    borrowerName: 'Karim Traders',
    direction: 'taken',
    notes: 'Working capital bridge',
  });
  assert.equal(encoded, 'Karim Traders — (Borrowed) — Working capital bridge');

  const decoded = parseLoanDescription(encoded);
  assert.equal(decoded.borrowerName, 'Karim Traders');
  assert.equal(decoded.direction, 'taken');
  assert.equal(decoded.notes, 'Working capital bridge');
});

test('getDhakaDaysAgoISO returns YYYY-MM-DD in Asia/Dhaka timezone', () => {
  const refDate = new Date('2026-04-10T20:00:00.000Z'); // 2026-04-11 02:00 Asia/Dhaka
  assert.equal(getDhakaDaysAgoISO(0, refDate), '2026-04-11');
  assert.equal(getDhakaDaysAgoISO(10, refDate), '2026-04-01');
});

test('escapeCsvCell wraps commas and escapes quotes cleanly', () => {
  assert.equal(escapeCsvCell('Food, "Snacks"'), '"Food, ""Snacks"""');
  assert.equal(escapeCsvCell(null), '""');
});

test('computeSavingsTotalsByGoal sums contributions by goal_id and ignores invalid rows', () => {
  const totals = computeSavingsTotalsByGoal([
    { goal_id: 'g1', amount: 1500 },
    { goal_id: 'g1', amount: 2500.5 },
    { goal_id: 'g2', amount: 800 },
    { goal_id: 'g2', amount: -100 },
    { goal_id: '', amount: 999 },
  ]);
  assert.deepEqual(totals, { g1: 4000.5, g2: 800 });
});

test('computeLoanRemaining clamps at zero and rounds cleanly', () => {
  assert.equal(computeLoanRemaining(20000, 5000), 15000);
  assert.equal(computeLoanRemaining(20000, 25000), 0);
  assert.equal(computeLoanRemaining(1000, 0), 1000);
});

