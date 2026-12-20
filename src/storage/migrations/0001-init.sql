-- The bot's own data (#19). Discord ids are TEXT, BookOrbit ids INTEGER, times unix milliseconds (UTC).

CREATE TABLE server_settings (
  guild_id             TEXT PRIMARY KEY,
  requests_channel_id  TEXT,
  undo_window_minutes  INTEGER NOT NULL DEFAULT 60
) STRICT;

CREATE TABLE account_links (
  discord_user_id    TEXT PRIMARY KEY,
  bookorbit_user_id  INTEGER NOT NULL UNIQUE,
  linked_at          INTEGER NOT NULL
) STRICT;

-- No foreign key from requester_discord_id to account_links: a link can be removed while old requests stay.
CREATE TABLE admin_requests (
  id                    INTEGER PRIMARY KEY,
  guild_id              TEXT NOT NULL REFERENCES server_settings (guild_id) ON DELETE CASCADE,
  kind                  TEXT NOT NULL CHECK (kind IN ('edit', 'removal')),
  book_id               INTEGER NOT NULL,
  requester_discord_id  TEXT NOT NULL,
  reason                TEXT,
  status                TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'undone', 'done')),
  card_channel_id       TEXT,
  card_message_id       TEXT,
  decided_by            TEXT,
  decided_at            INTEGER,
  created_at            INTEGER NOT NULL
) STRICT;

CREATE INDEX admin_requests_guild_id ON admin_requests (guild_id);

CREATE TABLE request_books (
  request_id    INTEGER PRIMARY KEY REFERENCES admin_requests (id) ON DELETE CASCADE,
  title         TEXT,
  authors       TEXT,
  series_name   TEXT,
  series_index  REAL,
  genres        TEXT,
  tags          TEXT,
  description   TEXT,
  format        TEXT,
  library_name  TEXT
) STRICT;

CREATE TABLE held_deletes (
  request_id  INTEGER PRIMARY KEY REFERENCES admin_requests (id) ON DELETE CASCADE,
  due_at      INTEGER NOT NULL
) STRICT;

CREATE INDEX held_deletes_due_at ON held_deletes (due_at);
