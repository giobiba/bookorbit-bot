// The bot's own data in SQLite: account links, per-server settings, requests and held deletes (#19).
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { createHeldDeleteRepository, type HeldDeleteRepository } from './held-deletes.js';
import { createLinkRepository, type LinkRepository } from './links.js';
import { migrate } from './migrate.js';
import { createRequestRepository, type RequestRepository } from './requests.js';
import { createServerRepository, type ServerRepository } from './servers.js';

export interface Storage {
  readonly links: LinkRepository;
  readonly servers: ServerRepository;
  readonly requests: RequestRepository;
  readonly heldDeletes: HeldDeleteRepository;
  close(): void;
}

/** Opens (and migrates) the SQLite database at `path`; `:memory:` gives a throwaway one. */
export function openStorage(path: string): Storage {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  try {
    // Foreign keys are off by default in SQLite, and the cascades depend on them.
    db.exec('PRAGMA foreign_keys = ON');
    if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
    migrate(db);
  } catch (error) {
    db.close();
    throw error;
  }
  return {
    links: createLinkRepository(db),
    servers: createServerRepository(db),
    requests: createRequestRepository(db),
    heldDeletes: createHeldDeleteRepository(db),
    close: () => {
      db.close();
    },
  };
}
