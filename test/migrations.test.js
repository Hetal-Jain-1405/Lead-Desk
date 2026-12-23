import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, migrate } from '../server/db.js';

test('new migration backfills legacy note content without overwriting existing content', () => {
  const db = openDb();
  db.exec(`
    CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL);
    CREATE TABLE notes (body TEXT NOT NULL, content TEXT);
  `);
  const markApplied = db.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)');
  for (const name of ['001_init.sql', '002_notes.sql', '003_notes_content.sql']) {
    markApplied.run(name, '2025-01-01T00:00:00.000Z');
  }

  const insertNote = db.prepare('INSERT INTO notes (body, content) VALUES (?, ?)');
  insertNote.run('Legacy note text', null);
  insertNote.run('Original body', 'Already migrated content');

  migrate(db);

  const notes = db
    .prepare('SELECT body, content FROM notes ORDER BY rowid')
    .all()
    .map(({ body, content }) => ({ body, content }));
  assert.deepEqual(notes, [
    { body: 'Legacy note text', content: 'Legacy note text' },
    { body: 'Original body', content: 'Already migrated content' },
  ]);
  db.close();
});
