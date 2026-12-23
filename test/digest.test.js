import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, migrate } from '../server/db.js';
import { digestWindow, runDigest } from '../server/lib/digest.js';

test('digest window ends at the latest 9:00 AM IST boundary', () => {
  const atNine = digestWindow(new Date('2025-01-15T03:30:00.000Z'));
  assert.equal(atNine.start.toISOString(), '2025-01-14T03:30:00.000Z');
  assert.equal(atNine.end.toISOString(), '2025-01-15T03:30:00.000Z');
  assert.equal(atNine.startYmd, '2025-01-14');
  assert.equal(atNine.ymd, '2025-01-15');

  const beforeNine = digestWindow(new Date('2025-01-15T03:29:00.000Z'));
  assert.equal(beforeNine.end.toISOString(), '2025-01-14T03:30:00.000Z');
});

test('digest includes overnight leads and excludes leads outside its 9 AM boundaries', async () => {
  const db = openDb();
  migrate(db);
  const insertLead = db.prepare(
    'INSERT INTO leads (name, email, message, team, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  insertLead.run('Before window', 'before@example.com', 'Test', 'sales', '2025-01-14T03:29:59.999Z');
  insertLead.run('At window start', 'start@example.com', 'Test', 'sales', '2025-01-14T03:30:00.000Z');
  insertLead.run('Overnight lead', 'overnight@example.com', 'Test', 'sales', '2025-01-14T19:30:00.000Z');
  insertLead.run('At window end', 'end@example.com', 'Test', 'sales', '2025-01-15T03:30:00.000Z');
  let email;

  const result = await runDigest(
    db,
    { send: async (message) => { email = message; } },
    new Date('2025-01-15T03:30:00.000Z'),
  );

  assert.deepEqual(result.leads.map((lead) => lead.name), ['At window start', 'Overnight lead']);
  assert.equal(result.count, 2);
  assert.equal(email.subject, 'Lead summary for 2025-01-15');
  assert.match(email.body, /2025-01-14 9:00 AM IST to 2025-01-15 9:00 AM IST/);
  db.close();
});
