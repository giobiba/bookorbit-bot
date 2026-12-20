import type { DatabaseSync } from 'node:sqlite';

export interface AccountLink {
  discordUserId: string;
  bookorbitUserId: number;
  linkedAt: number;
}

/** The BookOrbit account is already linked to another Discord account. */
export class LinkConflictError extends Error {
  constructor(readonly bookorbitUserId: number) {
    super(`BookOrbit user ${bookorbitUserId} is already linked to another Discord account.`);
    this.name = 'LinkConflictError';
  }
}

export interface LinkRepository {
  /** Links the pair, replacing the Discord account's earlier link. Throws `LinkConflictError` if the BookOrbit account belongs to someone else. */
  link(discordUserId: string, bookorbitUserId: number, now: number): void;
  byDiscordId(discordUserId: string): AccountLink | undefined;
  byBookorbitId(bookorbitUserId: number): AccountLink | undefined;
  /** Returns whether there was a link to remove. */
  unlink(discordUserId: string): boolean;
}

interface Row {
  discord_user_id: string;
  bookorbit_user_id: number;
  linked_at: number;
}

function toLink(row: Row | undefined): AccountLink | undefined {
  if (row === undefined) return undefined;
  return {
    discordUserId: row.discord_user_id,
    bookorbitUserId: row.bookorbit_user_id,
    linkedAt: row.linked_at,
  };
}

// SQLITE_CONSTRAINT_UNIQUE. The only unique column the upsert can hit is bookorbit_user_id.
const SQLITE_CONSTRAINT_UNIQUE = 2067;

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && (error as { errcode?: number }).errcode === SQLITE_CONSTRAINT_UNIQUE;
}

export function createLinkRepository(db: DatabaseSync): LinkRepository {
  const upsert = db.prepare(
    `INSERT INTO account_links (discord_user_id, bookorbit_user_id, linked_at) VALUES (?, ?, ?)
     ON CONFLICT (discord_user_id) DO UPDATE SET bookorbit_user_id = excluded.bookorbit_user_id, linked_at = excluded.linked_at`,
  );
  const selectDiscord = db.prepare('SELECT * FROM account_links WHERE discord_user_id = ?');
  const selectBookorbit = db.prepare('SELECT * FROM account_links WHERE bookorbit_user_id = ?');
  const remove = db.prepare('DELETE FROM account_links WHERE discord_user_id = ?');

  return {
    link(discordUserId, bookorbitUserId, now) {
      try {
        upsert.run(discordUserId, bookorbitUserId, now);
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new LinkConflictError(bookorbitUserId);
        }
        throw error;
      }
    },
    byDiscordId: (id) => toLink(selectDiscord.get(id) as Row | undefined),
    byBookorbitId: (id) => toLink(selectBookorbit.get(id) as Row | undefined),
    unlink: (id) => remove.run(id).changes > 0,
  };
}
