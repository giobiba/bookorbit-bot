import { readdirSync, readFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';

export const MIGRATIONS_DIR = new URL('./migrations/', import.meta.url);

const FILE_NAME = /^(\d+)-.+\.sql$/;

interface Migration {
  version: number;
  file: string;
}

function listMigrations(dir: URL): Migration[] {
  const migrations = readdirSync(dir)
    .map((file) => ({ file, match: FILE_NAME.exec(file) }))
    .filter((m) => m.match !== null)
    .map((m) => ({ file: m.file, version: Number((m.match as RegExpExecArray)[1]) }))
    .sort((a, b) => a.version - b.version);
  migrations.forEach((m, i) => {
    if (m.version !== i + 1) {
      throw new Error(`Migrations must be numbered 1, 2, 3... without gaps or repeats; found ${m.file}.`);
    }
  });
  return migrations;
}

/**
 * Applies the numbered `.sql` files in `dir` that the database has not seen yet, in order, and records
 * the last one in `PRAGMA user_version`. Each file runs in its own transaction. Returns how many ran.
 */
export function migrate(db: DatabaseSync, dir: URL = MIGRATIONS_DIR): number {
  const migrations = listMigrations(dir);
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  const current = row.user_version;
  if (current > migrations.length) {
    throw new Error(
      `The database is at version ${current}, newer than this bot's latest migration (${migrations.length}). Run a newer bot.`,
    );
  }
  const pending = migrations.slice(current);
  for (const m of pending) {
    const sql = readFileSync(new URL(m.file, dir), 'utf8');
    db.exec('BEGIN');
    try {
      db.exec(sql);
      db.exec(`PRAGMA user_version = ${m.version}`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw new Error(
        `Migration ${m.file} failed: ${error instanceof Error ? error.message : String(error)}`,
        {
          cause: error,
        },
      );
    }
  }
  return pending.length;
}
