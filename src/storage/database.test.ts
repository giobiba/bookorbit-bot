import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openStorage, type Storage } from './database.js';
import { LinkConflictError } from './links.js';
import { migrate } from './migrate.js';
import type { RequestKind } from './requests.js';

const version = (db: DatabaseSync): number =>
  (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;

describe('migrations', () => {
  it('apply once, and a second run changes nothing', () => {
    const db = new DatabaseSync(':memory:');
    expect(migrate(db)).toBe(1);
    expect(version(db)).toBe(1);
    expect(migrate(db)).toBe(0);
    expect(version(db)).toBe(1);
    db.close();
  });

  it('create the five tables', () => {
    const db = new DatabaseSync(':memory:');
    migrate(db);
    const names = (
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]
    )
      .map((t) => t.name)
      .sort();
    expect(names).toEqual([
      'account_links',
      'admin_requests',
      'held_deletes',
      'request_books',
      'server_settings',
    ]);
    db.close();
  });

  describe('from a folder', () => {
    let dir: string;
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'migrations-'));
    });
    afterEach(() => {
      rmSync(dir, { recursive: true, force: true });
    });
    const url = (): URL => pathToFileURL(dir + '/');

    it('run in numeric order and only the new ones on a later run', () => {
      writeFileSync(join(dir, '0002-b.sql'), 'INSERT INTO t VALUES (2);');
      writeFileSync(join(dir, '0001-a.sql'), 'CREATE TABLE t (n INTEGER);INSERT INTO t VALUES (1);');
      const db = new DatabaseSync(':memory:');
      expect(migrate(db, url())).toBe(2);
      expect((db.prepare('SELECT n FROM t ORDER BY rowid').all() as { n: number }[]).map((r) => r.n)).toEqual(
        [1, 2],
      );
      writeFileSync(join(dir, '0003-c.sql'), 'INSERT INTO t VALUES (3);');
      expect(migrate(db, url())).toBe(1);
      expect(version(db)).toBe(3);
      db.close();
    });

    it('roll a failing migration back and keep the earlier version', () => {
      writeFileSync(join(dir, '0001-a.sql'), 'CREATE TABLE t (n INTEGER);');
      writeFileSync(join(dir, '0002-b.sql'), 'INSERT INTO t VALUES (1); INSERT INTO missing VALUES (1);');
      const db = new DatabaseSync(':memory:');
      expect(() => migrate(db, url())).toThrow(/0002-b\.sql failed/);
      expect(version(db)).toBe(1);
      expect(db.prepare('SELECT count(*) AS c FROM t').get()).toEqual({ c: 0 });
      db.close();
    });

    it('reject gaps in the numbering', () => {
      writeFileSync(join(dir, '0001-a.sql'), 'SELECT 1;');
      writeFileSync(join(dir, '0003-c.sql'), 'SELECT 1;');
      const db = new DatabaseSync(':memory:');
      expect(() => migrate(db, url())).toThrow(/without gaps/);
      db.close();
    });

    it('refuse a database from a newer bot', () => {
      writeFileSync(join(dir, '0001-a.sql'), 'SELECT 1;');
      const db = new DatabaseSync(':memory:');
      db.exec('PRAGMA user_version = 5');
      expect(() => migrate(db, url())).toThrow(/newer than/);
      db.close();
    });
  });
});

describe('openStorage on a file', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'storage-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('keeps data when reopened, and creates missing folders', () => {
    const path = join(dir, 'nested', 'bot.sqlite');
    const first = openStorage(path);
    first.servers.setUndoWindow('g1', 15);
    first.links.link('d1', 7, 1000);
    first.close();

    const second = openStorage(path);
    expect(second.servers.get('g1')?.undoWindowMinutes).toBe(15);
    expect(second.links.byDiscordId('d1')?.bookorbitUserId).toBe(7);
    second.close();
  });

  it('fails clearly when the folder cannot be created', () => {
    const blocker = join(dir, 'file');
    mkdirSync(join(dir, 'x'));
    writeFileSync(blocker, '');
    expect(() => openStorage(join(blocker, 'bot.sqlite'))).toThrow();
  });
});

describe('Storage', () => {
  let storage: Storage;
  beforeEach(() => {
    storage = openStorage(':memory:');
  });
  afterEach(() => {
    storage.close();
  });

  describe('links', () => {
    it('finds a link from either side and removes it', () => {
      storage.links.link('d1', 7, 1000);
      expect(storage.links.byDiscordId('d1')).toEqual({
        discordUserId: 'd1',
        bookorbitUserId: 7,
        linkedAt: 1000,
      });
      expect(storage.links.byBookorbitId(7)?.discordUserId).toBe('d1');
      expect(storage.links.unlink('d1')).toBe(true);
      expect(storage.links.unlink('d1')).toBe(false);
      expect(storage.links.byDiscordId('d1')).toBeUndefined();
    });

    it('is one-to-one: a BookOrbit account cannot be linked to two Discord accounts', () => {
      storage.links.link('d1', 7, 1000);
      expect(() => {
        storage.links.link('d2', 7, 2000);
      }).toThrow(LinkConflictError);
      expect(storage.links.byDiscordId('d2')).toBeUndefined();
    });

    it('lets a Discord account relink to another BookOrbit account', () => {
      storage.links.link('d1', 7, 1000);
      storage.links.link('d1', 8, 2000);
      expect(storage.links.byDiscordId('d1')).toEqual({
        discordUserId: 'd1',
        bookorbitUserId: 8,
        linkedAt: 2000,
      });
      expect(storage.links.byBookorbitId(7)).toBeUndefined();
    });
  });

  describe('servers', () => {
    it('defaults the Undo window to 60 minutes and the channel to none', () => {
      storage.servers.setRequestsChannel('g1', 'c1');
      expect(storage.servers.get('g1')).toEqual({
        guildId: 'g1',
        requestsChannelId: 'c1',
        undoWindowMinutes: 60,
      });
    });

    it('updates one setting without touching the other', () => {
      storage.servers.setRequestsChannel('g1', 'c1');
      storage.servers.setUndoWindow('g1', 5);
      expect(storage.servers.get('g1')).toEqual({
        guildId: 'g1',
        requestsChannelId: 'c1',
        undoWindowMinutes: 5,
      });
      expect(storage.servers.get('nope')).toBeUndefined();
    });
  });

  describe('requests', () => {
    beforeEach(() => {
      storage.servers.setRequestsChannel('g1', 'c1');
    });

    it('stores an edit suggestion with its proposed values, null meaning unchanged', () => {
      const id = storage.requests.create({
        guildId: 'g1',
        kind: 'edit',
        bookId: 42,
        requesterDiscordId: 'd1',
        createdAt: 1000,
        book: { title: 'New title', authors: ['A', 'B'], seriesIndex: 2.5 },
      });
      expect(storage.requests.get(id)).toEqual({
        id,
        guildId: 'g1',
        kind: 'edit',
        bookId: 42,
        requesterDiscordId: 'd1',
        reason: null,
        status: 'pending',
        cardChannelId: null,
        cardMessageId: null,
        decidedBy: null,
        decidedAt: null,
        createdAt: 1000,
        book: {
          title: 'New title',
          authors: ['A', 'B'],
          seriesName: null,
          seriesIndex: 2.5,
          genres: null,
          tags: null,
          description: null,
          format: null,
          libraryName: null,
        },
      });
    });

    it('stores a removal with its reason and card, and records the decision', () => {
      const id = storage.requests.create({
        guildId: 'g1',
        kind: 'removal',
        bookId: 9,
        requesterDiscordId: 'd1',
        reason: 'duplicate',
        createdAt: 1000,
        book: { title: 'T', format: 'epub', libraryName: 'Main' },
      });
      storage.requests.setCard(id, 'c1', 'm1');
      storage.requests.decide(id, 'approved', 'admin1', 2000);
      expect(storage.requests.get(id)).toMatchObject({
        reason: 'duplicate',
        status: 'approved',
        cardChannelId: 'c1',
        cardMessageId: 'm1',
        decidedBy: 'admin1',
        decidedAt: 2000,
        book: { title: 'T', format: 'epub', libraryName: 'Main' },
      });
    });

    it('rejects an unknown kind or status', () => {
      const base = { guildId: 'g1', bookId: 1, requesterDiscordId: 'd1', createdAt: 1 };
      expect(() => storage.requests.create({ ...base, kind: 'bogus' as RequestKind })).toThrow(/CHECK/);
      const id = storage.requests.create({ ...base, kind: 'edit' });
      expect(() => {
        storage.requests.setStatus(id, 'bogus' as 'done');
      }).toThrow(/CHECK/);
    });

    it('stores nothing when the server has no settings row', () => {
      expect(() =>
        storage.requests.create({
          guildId: 'unknown',
          kind: 'edit',
          bookId: 1,
          requesterDiscordId: 'd1',
          createdAt: 1,
        }),
      ).toThrow(/FOREIGN KEY/);
    });
  });

  describe('held deletes', () => {
    it('lists what is due, oldest first, and releases an undone one', () => {
      storage.servers.setRequestsChannel('g1', 'c1');
      const make = (): number =>
        storage.requests.create({
          guildId: 'g1',
          kind: 'removal',
          bookId: 1,
          requesterDiscordId: 'd',
          createdAt: 1,
        });
      const [a, b, c] = [make(), make(), make()] as [number, number, number];
      storage.heldDeletes.hold(a, 300);
      storage.heldDeletes.hold(b, 100);
      storage.heldDeletes.hold(c, 200);
      expect(storage.heldDeletes.due(200).map((h) => h.requestId)).toEqual([b, c]);
      expect(storage.heldDeletes.all()).toHaveLength(3);
      storage.heldDeletes.hold(a, 50);
      expect(storage.heldDeletes.get(a)).toEqual({ requestId: a, dueAt: 50 });
      expect(storage.heldDeletes.release(b)).toBe(true);
      expect(storage.heldDeletes.release(b)).toBe(false);
      expect(storage.heldDeletes.due(1000).map((h) => h.requestId)).toEqual([a, c]);
    });
  });

  it("removing a server's settings removes its requests, book details and held deletes, and only its own", () => {
    storage.servers.setRequestsChannel('g1', 'c1');
    storage.servers.setRequestsChannel('g2', 'c2');
    const mk = (guildId: string): number =>
      storage.requests.create({
        guildId,
        kind: 'removal',
        bookId: 1,
        requesterDiscordId: 'd',
        createdAt: 1,
        book: { title: 'T' },
      });
    const gone = mk('g1');
    const kept = mk('g2');
    storage.heldDeletes.hold(gone, 10);
    storage.heldDeletes.hold(kept, 10);

    expect(storage.servers.remove('g1')).toBe(true);

    expect(storage.requests.get(gone)).toBeUndefined();
    expect(storage.heldDeletes.get(gone)).toBeUndefined();
    expect(storage.requests.get(kept)?.book.title).toBe('T');
    expect(storage.heldDeletes.get(kept)).toBeDefined();
    expect(storage.servers.remove('g1')).toBe(false);
  });
});
