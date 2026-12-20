import type { DatabaseSync } from 'node:sqlite';

export interface HeldDelete {
  requestId: number;
  dueAt: number;
}

export interface HeldDeleteRepository {
  /** Holds the request's removal until `dueAt`. Holding it again moves the due time. */
  hold(requestId: number, dueAt: number): void;
  get(requestId: number): HeldDelete | undefined;
  /** The held deletes due at or before `now`, oldest first. */
  due(now: number): HeldDelete[];
  all(): HeldDelete[];
  /** Undo, or the delete has been sent. Returns whether it was held. */
  release(requestId: number): boolean;
}

interface Row {
  request_id: number;
  due_at: number;
}

const toHeld = (row: Row): HeldDelete => ({ requestId: row.request_id, dueAt: row.due_at });

export function createHeldDeleteRepository(db: DatabaseSync): HeldDeleteRepository {
  const upsert = db.prepare(
    `INSERT INTO held_deletes (request_id, due_at) VALUES (?, ?)
     ON CONFLICT (request_id) DO UPDATE SET due_at = excluded.due_at`,
  );
  const select = db.prepare('SELECT * FROM held_deletes WHERE request_id = ?');
  const selectDue = db.prepare('SELECT * FROM held_deletes WHERE due_at <= ? ORDER BY due_at, request_id');
  const selectAll = db.prepare('SELECT * FROM held_deletes ORDER BY due_at, request_id');
  const remove = db.prepare('DELETE FROM held_deletes WHERE request_id = ?');

  return {
    hold(requestId, dueAt) {
      upsert.run(requestId, dueAt);
    },
    get(requestId) {
      const row = select.get(requestId) as Row | undefined;
      return row === undefined ? undefined : toHeld(row);
    },
    due: (now) => (selectDue.all(now) as unknown as Row[]).map(toHeld),
    all: () => (selectAll.all() as unknown as Row[]).map(toHeld),
    release: (requestId) => remove.run(requestId).changes > 0,
  };
}
