import type { DatabaseSync } from 'node:sqlite';

export const DEFAULT_UNDO_WINDOW_MINUTES = 60;

export interface ServerSettings {
  guildId: string;
  requestsChannelId: string | null;
  undoWindowMinutes: number;
}

export interface ServerRepository {
  get(guildId: string): ServerSettings | undefined;
  /** Creates the server's row with the defaults if it has none, then sets the requests channel. */
  setRequestsChannel(guildId: string, channelId: string | null): void;
  /** Creates the server's row with the defaults if it has none, then sets the Undo window. */
  setUndoWindow(guildId: string, minutes: number): void;
  /** Removes the server's settings and, by cascade, its requests, book details and held deletes. */
  remove(guildId: string): boolean;
}

interface Row {
  guild_id: string;
  requests_channel_id: string | null;
  undo_window_minutes: number;
}

export function createServerRepository(db: DatabaseSync): ServerRepository {
  const select = db.prepare('SELECT * FROM server_settings WHERE guild_id = ?');
  const setChannel = db.prepare(
    `INSERT INTO server_settings (guild_id, requests_channel_id) VALUES (?, ?)
     ON CONFLICT (guild_id) DO UPDATE SET requests_channel_id = excluded.requests_channel_id`,
  );
  const setWindow = db.prepare(
    `INSERT INTO server_settings (guild_id, undo_window_minutes) VALUES (?, ?)
     ON CONFLICT (guild_id) DO UPDATE SET undo_window_minutes = excluded.undo_window_minutes`,
  );
  const remove = db.prepare('DELETE FROM server_settings WHERE guild_id = ?');

  return {
    get(guildId) {
      const row = select.get(guildId) as Row | undefined;
      if (row === undefined) return undefined;
      return {
        guildId: row.guild_id,
        requestsChannelId: row.requests_channel_id,
        undoWindowMinutes: row.undo_window_minutes,
      };
    },
    setRequestsChannel(guildId, channelId) {
      setChannel.run(guildId, channelId);
    },
    setUndoWindow(guildId, minutes) {
      setWindow.run(guildId, minutes);
    },
    remove: (guildId) => remove.run(guildId).changes > 0,
  };
}
