import test from 'node:test';
import assert from 'node:assert/strict';

import {
  aggregateWhatsAppEmployeeReport,
  buildRoster,
  metricsFromStatusCounts,
  resolveReportRange,
} from './socialWhatsAppEmployeeReportService.js';

// ── Date range: IST calendar days ────────────────────────────────────────────

test('default range is the last seven IST days, including today', () => {
  // 20:00 UTC on the 25th is 01:30 IST on the 26th.
  const range = resolveReportRange({}, new Date('2026-12-25T20:00:00Z'));
  assert.equal(range.from, '2026-12-20');
  assert.equal(range.to, '2026-12-26');
  assert.equal(range.days, 7);
  assert.equal(range.startUtc, '2026-12-19T18:30:00.000Z');
  assert.equal(range.endUtc, '2026-12-26T18:30:00.000Z');
});

test('custom date range is inclusive and uses IST midnight boundaries', () => {
  const range = resolveReportRange({ from: '2026-12-01', to: '2026-12-03' });
  assert.equal(range.days, 3);
  assert.equal(range.startUtc, '2026-11-30T18:30:00.000Z');
  assert.equal(range.endUtc, '2026-12-03T18:30:00.000Z');
});

test('an inverted range is swapped and invalid/missing pairs are rejected', () => {
  const swapped = resolveReportRange({ from: '2026-12-05', to: '2026-12-01' });
  assert.equal(swapped.from, '2026-12-01');
  assert.equal(swapped.to, '2026-12-05');
  assert.throws(() => resolveReportRange({ from: '2026-12-01' }), /Both from and to/);
  assert.throws(() => resolveReportRange({ from: '2026-02-30', to: '2026-03-01' }), /valid calendar/);
  assert.throws(() => resolveReportRange({ from: '2025-01-01', to: '2026-12-31' }), /cannot exceed 366/);
});

// ── Status definitions ───────────────────────────────────────────────────────

test('read is included in delivered and sent; pending is the waiting subset', () => {
  const read = metricsFromStatusCounts({ read: 10 });
  assert.deepEqual(read, { sent: 10, delivered: 10, read: 10, failed: 0, pending: 0, total: 10 });

  const mixed = metricsFromStatusCounts({
    accepted: 2, sent: 3, delivered: 4, read: 5, failed: 6, queued: 1,
  });
  assert.deepEqual(mixed, { sent: 14, delivered: 9, read: 5, failed: 6, pending: 6, total: 21 });
});

// ── Roster + attribution rules ───────────────────────────────────────────────

const workers = [
  { id: 'a', name: 'Alice', department: 'Digital', is_active: true, employment_status: 'active' },
  { id: 'b', name: 'Bob', department: 'Digital', is_active: true, employment_status: 'active' },
  { id: 'c', name: 'Meet Sagar', department: 'Digital', is_active: true, employment_status: 'active' },
  { id: 'd', name: 'Meet Sagar', department: 'Digital', is_active: false, employment_status: 'absconded' },
  { id: 'e', name: 'Former Employee', department: 'Digital', is_active: false, employment_status: 'absconded' },
  { id: 'f', name: 'Zero Active', department: 'Digital', is_active: true, employment_status: 'active' },
  { id: 't', name: 'Digital Head (Test)', department: 'Digital', is_active: true, employment_status: 'active', is_test: true },
  { id: 'dev', name: 'Developer', department: 'Developer', is_active: true, employment_status: 'active' },
];

test('roster excludes test accounts and developers, but keeps former employees', () => {
  const roster = buildRoster(workers, [{ id: 'u', name: 'Social User', role: 'social', is_active: true }]);
  const ids = roster.members.map((m) => m.id).sort();
  assert.deepEqual(ids, ['a', 'b', 'c', 'd', 'e', 'f', 'u']);
  assert.equal(roster.byId.get('e').active, false);
  assert.equal(roster.byId.get('f').active, true);
});

test('duplicate roster names do not get matched by name fallback', () => {
  const roster = buildRoster(workers, []);
  const report = aggregateWhatsAppEmployeeReport({
    roster,
    range: { from: '2026-12-01', to: '2026-12-01', days: 1 },
    templateRows: [
      { sender_user_id: null, sender_name: 'Meet Sagar', status: 'failed', day: '2026-12-01', n: 7 },
    ],
  });
  assert.equal(report.summary.total, 0);
  assert.equal(report.unattributed.by_source.template.failed, 7);
  assert.equal(report.unattributed.total, 7);
});

test('employee-wise and daily totals split Source, credit unique-name history, and exclude non-social/test', () => {
  const roster = buildRoster(workers, []);
  const report = aggregateWhatsAppEmployeeReport({
    roster,
    range: { from: '2026-12-01', to: '2026-12-02', days: 2 },
    templateRows: [
      { sender_user_id: 'a', sender_name: 'Alice', status: 'read', day: '2026-12-01', n: 100 },
      { sender_user_id: null, sender_name: 'Bob', status: 'accepted', day: '2026-12-01', n: 4 },
      { sender_user_id: null, sender_name: 'Meet Sagar', status: 'failed', day: '2026-12-01', n: 7 },
      { sender_user_id: null, sender_name: 'Vaishali Sawant', status: 'delivered', day: '2026-12-01', n: 3 },
      { sender_user_id: 't', sender_name: 'Digital Head (Test)', status: 'sent', day: '2026-12-01', n: 2 },
    ],
    directRows: [
      { sender_user_id: 'b', sender_name: '', status: 'failed', day: '2026-12-01', n: 2 },
      { sender_user_id: 'e', sender_name: '', status: 'delivered', day: '2026-12-02', n: 3 },
      { sender_user_id: null, sender_name: '', status: 'read', day: '2026-12-02', n: 5 },
    ],
  });

  const byName = Object.fromEntries(report.employees.map((e) => [e.name, e]));
  assert.equal(byName.Alice.sent, 100);
  assert.equal(byName.Alice.delivered, 100);
  assert.equal(byName.Alice.read, 100);
  assert.equal(byName.Alice.by_source.template.read, 100);
  assert.equal(byName.Alice.by_source.direct.total, 0);

  assert.equal(byName.Bob.sent, 4);
  assert.equal(byName.Bob.pending, 4);
  assert.equal(byName.Bob.failed, 2);
  assert.equal(byName.Bob.total, 6);
  assert.equal(byName.Bob.by_source.template.sent, 4);
  assert.equal(byName.Bob.by_source.direct.failed, 2);

  // Former employees show up when they have attributed sends in the range.
  assert.equal(byName['Former Employee'].active, false);
  assert.equal(byName['Former Employee'].sent, 3);
  assert.equal(byName['Former Employee'].delivered, 3);
  assert.equal(byName['Former Employee'].by_source.direct.sent, 3);

  // Active social employees with no sends are kept as zero rows.
  assert.equal(byName['Zero Active'].sent, 0);
  assert.equal(byName['Zero Active'].total, 0);

  // Ambiguous duplicate name and missing sender are unattributed, never guessed.
  assert.equal(report.unattributed.by_source.template.failed, 7);
  assert.equal(report.unattributed.by_source.direct.read, 5);
  assert.equal(report.unattributed.total, 12);

  // Non-social and test senders are excluded from both employees and totals.
  assert.equal(byName['Vaishali Sawant'], undefined);
  assert.equal(byName['Digital Head (Test)'], undefined);
  assert.equal(byName.Developer, undefined);
  assert.equal(report.excluded.by_source.template.total, 5);
  assert.equal(report.excluded.total, 5);

  // Summary equals the credited employees only.
  assert.equal(report.summary.sent, 107);
  assert.equal(report.summary.failed, 2);
  assert.equal(report.summary.total, 109);
  assert.equal(report.summary.by_source.template.sent, 104);
  assert.equal(report.summary.by_source.direct.sent, 3);

  // Daily rows are employee × date × source and daily summary is the Date total.
  const aliceDay = report.daily.find((r) => r.employee_name === 'Alice');
  assert.equal(aliceDay.date, '2026-12-01');
  assert.equal(aliceDay.read, 100);
  assert.equal(report.daily.filter((r) => r.employee_name === 'Bob').length, 2);
  assert.deepEqual(
    report.daily_summary.map((r) => [r.date, r.total]),
    [['2026-12-01', 106], ['2026-12-02', 3]],
  );
});
