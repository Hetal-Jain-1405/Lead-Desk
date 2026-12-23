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

test('duplicate enquiry retries create one lead and send one thank-you email', async () => {
  const t = await startTestServer();
  const body = {
    name: 'Test Person',
    email: 'test@mail.example',
    message: 'Hello',
    submission_id: 'submission-123',
  };
  const [first, retry] = await Promise.all([
    t.request('/api/leads', { method: 'POST', body }),
    t.request('/api/leads', { method: 'POST', body }),
  ]);

  assert.equal(first.status, 201);
  assert.equal(retry.status, 201);
  assert.equal(first.body.id, retry.body.id);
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

test('manager sees all leads in their own team while admin sees every team', async () => {
  const t = await startTestServer();
  addUser(t.db, { id: 1, role: 'manager', team: 'sales' });
  addUser(t.db, { id: 2, role: 'admin', team: 'sales' });
  addUser(t.db, { id: 3, role: 'manager', team: 'accounts' });
  const insertLead = t.db.prepare(
    'INSERT INTO leads (name, email, message, team, owner_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  );
  insertLead.run('Sales unassigned', 'sales-unassigned@example.com', 'Test', 'sales', null, '2025-01-03T10:00:00.000Z');
  insertLead.run('Sales owned by another user', 'sales-owned@example.com', 'Test', 'sales', 2, '2025-01-02T10:00:00.000Z');
  insertLead.run('Accounts lead', 'accounts@example.com', 'Test', 'accounts', 3, '2025-01-01T10:00:00.000Z');

  const managerRes = await t.request('/api/leads', { userId: 1 });
  assert.deepEqual(managerRes.body.map((lead) => lead.name), [
    'Sales unassigned',
    'Sales owned by another user',
  ]);

  const adminRes = await t.request('/api/leads', { userId: 2 });
  assert.deepEqual(adminRes.body.map((lead) => lead.name), [
    'Sales unassigned',
    'Sales owned by another user',
    'Accounts lead',
  ]);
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

test('lead list includes owner names, note counts, and created-at ordering', async () => {
  const t = await startTestServer();
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  addUser(t.db, { id: 2, role: 'member', team: 'sales' });
  const insertLead = t.db.prepare(
    'INSERT INTO leads (name, email, message, team, owner_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const assignedId = Number(
    insertLead.run('Assigned', 'assigned@example.com', 'Test', 'sales', 2, '2025-01-01T10:00:00.000Z')
      .lastInsertRowid,
  );
  insertLead.run('Unassigned', 'unassigned@example.com', 'Test', 'sales', null, '2025-01-02T10:00:00.000Z');
  const insertNote = t.db.prepare(
    'INSERT INTO notes (lead_id, author_id, body, content) VALUES (?, ?, ?, ?)',
  );
  insertNote.run(assignedId, 1, 'First note', 'First note');
  insertNote.run(assignedId, 1, 'Second note', 'Second note');

  const res = await t.request('/api/leads', { userId: 1 });
  assert.deepEqual(
    res.body.map(({ name, owner_name, notes_count }) => ({ name, owner_name, notes_count })),
    [
      { name: 'Unassigned', owner_name: null, notes_count: 0 },
      { name: 'Assigned', owner_name: 'User 2', notes_count: 2 },
    ],
  );
  await t.close();
});
