import type { DatabaseSync } from 'node:sqlite';

export type RequestKind = 'edit' | 'removal';
// The lifecycle is settled by #8 (edits) and #9 (removals); a change to this list needs a migration.
export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'undone' | 'done';

/**
 * The book details a request carries. An edit holds the proposed values, null meaning unchanged.
 * A removal holds the title, format and library name its card shows.
 */
export interface RequestBook {
  title: string | null;
  authors: string[] | null;
  seriesName: string | null;
  seriesIndex: number | null;
  genres: string[] | null;
  tags: string[] | null;
  description: string | null;
  format: string | null;
  libraryName: string | null;
}

export interface AdminRequest {
  id: number;
  guildId: string;
  kind: RequestKind;
  bookId: number;
  requesterDiscordId: string;
  reason: string | null;
  status: RequestStatus;
  cardChannelId: string | null;
  cardMessageId: string | null;
  decidedBy: string | null;
  decidedAt: number | null;
  createdAt: number;
  book: RequestBook;
}

export interface NewRequest {
  guildId: string;
  kind: RequestKind;
  bookId: number;
  requesterDiscordId: string;
  reason?: string | null;
  status?: RequestStatus;
  createdAt: number;
  book?: Partial<RequestBook>;
}

export interface RequestRepository {
  /** The server must already have a settings row. Returns the new request's id. */
  create(request: NewRequest): number;
  get(id: number): AdminRequest | undefined;
  setCard(id: number, channelId: string, messageId: string): void;
  setStatus(id: number, status: RequestStatus): void;
  /** Sets the status and records who decided and when. */
  decide(id: number, status: RequestStatus, decidedBy: string, decidedAt: number): void;
  delete(id: number): boolean;
}

interface Row {
  id: number;
  guild_id: string;
  kind: RequestKind;
  book_id: number;
  requester_discord_id: string;
  reason: string | null;
  status: RequestStatus;
  card_channel_id: string | null;
  card_message_id: string | null;
  decided_by: string | null;
  decided_at: number | null;
  created_at: number;
  title: string | null;
  authors: string | null;
  series_name: string | null;
  series_index: number | null;
  genres: string | null;
  tags: string | null;
  description: string | null;
  format: string | null;
  library_name: string | null;
}

const toJson = (list: string[] | null | undefined): string | null =>
  list == null ? null : JSON.stringify(list);
const fromJson = (text: string | null): string[] | null =>
  text === null ? null : (JSON.parse(text) as string[]);

export function createRequestRepository(db: DatabaseSync): RequestRepository {
  const insertRequest = db.prepare(
    `INSERT INTO admin_requests (guild_id, kind, book_id, requester_discord_id, reason, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertBook = db.prepare(
    `INSERT INTO request_books (request_id, title, authors, series_name, series_index, genres, tags, description, format, library_name)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const select = db.prepare(
    `SELECT r.*, b.title, b.authors, b.series_name, b.series_index, b.genres, b.tags, b.description, b.format, b.library_name
     FROM admin_requests r JOIN request_books b ON b.request_id = r.id WHERE r.id = ?`,
  );
  const updateCard = db.prepare(
    'UPDATE admin_requests SET card_channel_id = ?, card_message_id = ? WHERE id = ?',
  );
  const updateStatus = db.prepare('UPDATE admin_requests SET status = ? WHERE id = ?');
  const updateDecision = db.prepare(
    'UPDATE admin_requests SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?',
  );
  const remove = db.prepare('DELETE FROM admin_requests WHERE id = ?');

  return {
    create(request) {
      const book = request.book ?? {};
      db.exec('BEGIN');
      try {
        const id = Number(
          insertRequest.run(
            request.guildId,
            request.kind,
            request.bookId,
            request.requesterDiscordId,
            request.reason ?? null,
            request.status ?? 'pending',
            request.createdAt,
          ).lastInsertRowid,
        );
        insertBook.run(
          id,
          book.title ?? null,
          toJson(book.authors),
          book.seriesName ?? null,
          book.seriesIndex ?? null,
          toJson(book.genres),
          toJson(book.tags),
          book.description ?? null,
          book.format ?? null,
          book.libraryName ?? null,
        );
        db.exec('COMMIT');
        return id;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    get(id) {
      const row = select.get(id) as Row | undefined;
      if (row === undefined) return undefined;
      return {
        id: row.id,
        guildId: row.guild_id,
        kind: row.kind,
        bookId: row.book_id,
        requesterDiscordId: row.requester_discord_id,
        reason: row.reason,
        status: row.status,
        cardChannelId: row.card_channel_id,
        cardMessageId: row.card_message_id,
        decidedBy: row.decided_by,
        decidedAt: row.decided_at,
        createdAt: row.created_at,
        book: {
          title: row.title,
          authors: fromJson(row.authors),
          seriesName: row.series_name,
          seriesIndex: row.series_index,
          genres: fromJson(row.genres),
          tags: fromJson(row.tags),
          description: row.description,
          format: row.format,
          libraryName: row.library_name,
        },
      };
    },
    setCard(id, channelId, messageId) {
      updateCard.run(channelId, messageId, id);
    },
    setStatus(id, status) {
      updateStatus.run(status, id);
    },
    decide(id, status, decidedBy, decidedAt) {
      updateDecision.run(status, decidedBy, decidedAt, id);
    },
    delete: (id) => remove.run(id).changes > 0,
  };
}
