// The bot's own data in SQLite: account links, per-server settings and held deletes (#19).
import { notImplemented } from '../shared/not-implemented.js';

export interface Storage {
  close(): void;
}

/** Opens (and migrates) the SQLite database at `path`. */
export function openStorage(_path: string): Storage {
  notImplemented('openStorage (#19)');
}
