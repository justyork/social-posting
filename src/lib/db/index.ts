import fs from 'node:fs';
import path from 'node:path';

import Database from 'better-sqlite3';

import { getDatabasePath } from '@/lib/env';

let dbInstance: Database.Database | null = null;

function readMigration(name: string): string {
  const filePath = path.join(process.cwd(), 'src', 'lib', 'db', 'migrations', name);
  return fs.readFileSync(filePath, 'utf8');
}

export function migrate(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = db.prepare('SELECT id FROM _migrations').all() as { id: string }[];
  const appliedSet = new Set(applied.map((row) => row.id));

  if (!appliedSet.has('001_initial')) {
    db.exec(readMigration('001_initial.sql'));
    db.prepare('INSERT INTO _migrations (id, applied_at) VALUES (?, ?)').run(
      '001_initial',
      new Date().toISOString(),
    );
  }
}

export function getDb(): Database.Database {
  if (dbInstance) {
    return dbInstance;
  }

  const dbPath = getDatabasePath();
  if (!dbPath.startsWith(':memory:')) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);

  dbInstance = db;
  return db;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
