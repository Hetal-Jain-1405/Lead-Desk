import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';

test('health check responds', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true });
  await t.close();
});

test('enquiry form creates a lead and sends a thank-you email', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/leads', {
    method: 'POST',
    body: { name: 'Test Person', email: 'test@mail.example', message: 'Hello' },
  });
  assert.equal(res.status, 201);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 1);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n, 1);
  await t.close();
});

test('enquiry form rejects a missing email', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/leads', { method: 'POST', body: { name: 'A', message: 'Hi' } });
  assert.equal(res.status, 400);
  await t.close();
});

test('stats counts persisted leads created today in IST', async () => {
  const t = await startTestServer({ clock: () => new Date('2025-01-15T12:00:00.000Z') });
  const insertLead = t.db.prepare(
    'INSERT INTO leads (name, email, message, team, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  insertLead.run('Previous day', 'previous@example.com', 'Test', 'sales', '2025-01-14T18:29:59.999Z');
  insertLead.run('At IST midnight', 'midnight@example.com', 'Test', 'sales', '2025-01-14T18:30:00.000Z');
  insertLead.run('Today', 'today@example.com', 'Test', 'sales', '2025-01-15T12:00:00.000Z');
  insertLead.run('Next day', 'next@example.com', 'Test', 'sales', '2025-01-15T18:30:00.000Z');

  const res = await t.request('/api/stats');
  assert.deepEqual(res.body, { leadsToday: 2 });
  await t.close();
});

test('admin can list leads', async () => {
  const t = await startTestServer();
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  await t.request('/api/leads', { method: 'POST', body: { name: 'A', email: 'a@mail.example', message: 'Hi' } });
  const res = await t.request('/api/leads', { userId: 1 });
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 1);
  await t.close();
});
