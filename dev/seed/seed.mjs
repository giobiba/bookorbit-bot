// Seeds the throwaway dev BookOrbit (dev/compose.yml). Runs inside the `seed` container and only
// ever talks to the dev app at BOOKORBIT_INTERNAL_URL (http://app:3000 on the dev network). The
// container itself still has internet access, to download the Gutenberg ebooks.
//
// Safe to run more than once: anything that already exists is reused.

import { chown, copyFile, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const env = (name, fallback) => {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === '') throw new Error(`Missing ${name} in dev/dev.env`);
  return value;
};

const API = `${env('BOOKORBIT_INTERNAL_URL')}/api/v1`;
const PUBLIC_URL = env('BOOKORBIT_PUBLIC_URL');
const SETUP_TOKEN = env('SETUP_BOOTSTRAP_TOKEN');
const admin = { username: env('DEV_ADMIN_USERNAME'), password: env('DEV_ADMIN_PASSWORD') };
const member = { username: env('DEV_MEMBER_USERNAME'), password: env('DEV_MEMBER_PASSWORD') };
const bot = { username: env('DEV_BOT_USERNAME'), password: env('DEV_BOT_PASSWORD') };
const gutenbergIds = env('DEV_GUTENBERG_IDS')
  .split(',')
  .map((id) => id.trim())
  .filter(Boolean);

const LIBRARY_NAME = 'Public Domain';
const MAILPIT = { host: 'mailpit', port: 1025 };
const STATE_FILE = '/state/seed-output.json';

const log = (msg) => console.log(`[seed] ${msg}`);

async function api(method, path, { token, body, headers = {}, allow = [] } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? safeJson(text) : null;
  if (!res.ok && !allow.includes(res.status)) {
    throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 500)}`);
  }
  return { status: res.status, data };
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function waitForServer() {
  log('waiting for BookOrbit to come up (first start runs migrations, this can take a minute)...');
  const deadline = Date.now() + 5 * 60_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${API}/health`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error('BookOrbit did not become healthy within 5 minutes. Check `npm run dev:logs`.');
}

async function login({ username, password }) {
  const { data } = await api('POST', '/auth/login', { body: { username, password, clientKind: 'native', deviceLabel: 'dev-seed' } });
  return data.accessToken;
}

async function ensureAdmin() {
  const { data: status } = await api('GET', '/auth/setup-status');
  if (status?.needsSetup) {
    log(`creating admin "${admin.username}"`);
    const { data } = await api('POST', '/auth/setup', {
      headers: { 'x-setup-token': SETUP_TOKEN },
      body: { username: admin.username, name: 'Dev Admin', email: 'admin@bookorbit.test', password: admin.password },
    });
    return data.accessToken;
  }
  log(`admin already set up, logging in as "${admin.username}"`);
  return login(admin);
}

async function downloadEbooks() {
  await mkdir('/cache', { recursive: true });
  for (const id of gutenbergIds) {
    const file = `gutenberg-${id}.epub`;
    const cached = join('/cache', file);
    if (!(await exists(cached))) {
      const url = `https://www.gutenberg.org/ebooks/${id}.epub3.images`;
      log(`downloading ${url}`);
      await writeFile(cached, await download(url));
    }
    const target = join('/books', file);
    if (!(await exists(target))) await copyFile(cached, target);
  }
  log(`books folder has ${(await readdir('/books')).filter((f) => f.endsWith('.epub')).length} epub files`);
  // This container runs as root, so everything it writes is root's. BookOrbit runs as UID:GID 1000:1000
  // (PUID/PGID default) and needs to write in /books to store uploads.
  await chownTree('/books', BOOKORBIT_UID, BOOKORBIT_GID);
}

const BOOKORBIT_UID = 1000;
const BOOKORBIT_GID = 1000;

async function chownTree(path, uid, gid) {
  await chown(path, uid, gid);
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const child = join(path, entry.name);
    if (entry.isDirectory()) await chownTree(child, uid, gid);
    else await chown(child, uid, gid);
  }
}

async function download(url, attempts = 3) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'bookorbit-dev-seed' }, signal: AbortSignal.timeout(120_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      const reason = err.cause?.message ?? err.message;
      if (attempt >= attempts) throw new Error(`download of ${url} failed: ${reason}`);
      log(`  retrying (${reason})`);
      await new Promise((r) => setTimeout(r, 3000 * attempt));
    }
  }
}

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function ensureLibrary(token) {
  const { data } = await api('GET', '/libraries', { token });
  const list = Array.isArray(data) ? data : (data?.items ?? data?.data ?? []);
  let library = list.find((l) => l.name === LIBRARY_NAME);
  if (!library) {
    log(`creating library "${LIBRARY_NAME}" on /books`);
    ({ data: library } = await api('POST', '/libraries', { token, body: { name: LIBRARY_NAME, icon: 'BookOpen', folders: ['/books'] } }));
  }
  log('starting library scan');
  await api('POST', `/scanner/libraries/${library.id}/scan`, { token, allow: [409] });
  return library;
}

async function ensureUser(token, account, name, permissionNames, libraryIds) {
  const created = await api('POST', '/users', {
    token,
    body: { username: account.username, name, email: `${account.username}@bookorbit.test`, permissionNames, libraryIds },
    allow: [409],
  });
  if (created.status === 409) {
    // Re-apply the permissions, so a server seeded before a permission was added here gets it too.
    const { data } = await api('GET', `/users?search=${encodeURIComponent(account.username)}`, { token });
    const existing = (data?.users ?? []).find((u) => u.username === account.username);
    if (!existing) throw new Error(`user "${account.username}" exists but was not found by search`);
    await api('PUT', `/users/${existing.id}/permissions`, { token, body: { permissionNames } });
    log(`user "${account.username}" already exists, permissions updated`);
    return existing.id;
  }
  // New users get an invite link instead of a password. Use it to set the known dev password.
  const resetToken = new URL(created.data.resetUrl).searchParams.get('token');
  await api('POST', '/auth/reset-password', { body: { token: resetToken, newPassword: account.password } });
  log(`created user "${account.username}"`);
  return created.data.id;
}

// New users get viewer access to their libraries. The bot edits and deletes books, which needs editor.
async function ensureLibraryAccess(token, libraryId, userId, accessLevel) {
  await api('PATCH', `/libraries/${libraryId}/access/${userId}`, { token, body: { accessLevel } });
  log(`user #${userId} has ${accessLevel} access to library #${libraryId}`);
}

async function ensureMailpit(token) {
  const { data } = await api('GET', '/email/providers', { token });
  const list = Array.isArray(data) ? data : (data?.items ?? []);
  let provider = list.find((p) => p.host === MAILPIT.host);
  if (!provider) {
    log('pointing BookOrbit mail at Mailpit');
    ({ data: provider } = await api('POST', '/email/providers', {
      token,
      body: {
        name: 'Mailpit (dev)',
        host: MAILPIT.host,
        port: MAILPIT.port,
        fromName: 'BookOrbit Dev',
        fromAddress: 'bookorbit@bookorbit.test',
        auth: false,
        ssl: false,
        startTls: false,
        tlsRejectUnauthorized: false,
      },
    }));
  }
  await api('PATCH', `/email/providers/${provider.id}/system`, { token });
  await api('PATCH', `/email/providers/${provider.id}/default`, { token });
}

async function readState() {
  try {
    return JSON.parse(await readFile(STATE_FILE, 'utf8'));
  } catch {
    return {};
  }
}

// Saves right after each key is made, and keeps tokens from earlier runs, so a failed or partial
// seed never loses a token (BookOrbit shows each one only once).
async function saveKey(access, keyToken) {
  const state = await readState();
  const next = {
    bookorbitUrl: PUBLIC_URL,
    createdAt: state.createdAt ?? new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    apiKeys: { ...(state.apiKeys ?? {}), [access]: keyToken },
    accounts: { admin, member, bot },
  };
  await writeFile(STATE_FILE, JSON.stringify(next, null, 2));
}

// A BookOrbit API key can only use the permissions it was created with (and its owner still holds), so
// the keys get every bot permission except api_keys, which keys can't hold.
const BOT_PERMISSIONS = [
  'api_keys',
  'library_download',
  'library_upload',
  'library_edit_metadata',
  'library_delete_books',
  'book_request_access',
  'manage_book_requests',
  // Find members by email and read their library access, for account linking (#1, #16).
  'manage_users',
  'notification_access',
];
const BOT_KEY_PERMISSIONS = BOT_PERMISSIONS.filter((p) => p !== 'api_keys');

const samePermissions = (a, b) => a.length === b.length && [...a].sort().every((p, i) => p === [...b].sort()[i]);

async function createBotKeys() {
  const token = await login(bot);
  const { data } = await api('GET', '/api-keys', { token });
  const existing = (Array.isArray(data) ? data : (data?.items ?? data?.keys ?? [])).filter((k) => !k.revokedAt);
  for (const access of ['read', 'write']) {
    const name = `discord-dev-bot-${access}`;
    const current = existing.filter((k) => k.name === name);
    if (current.length === 1 && samePermissions(current[0].permissions ?? [], BOT_KEY_PERMISSIONS)) {
      log(`API key "${name}" already exists (its token is in dev/.state/seed-output.json)`);
      continue;
    }
    // Missing, duplicated or made with other permissions (a key's permissions can't be changed): replace it.
    for (const key of current) {
      await api('DELETE', `/api-keys/${key.id}`, { token });
      log(`revoked API key "${name}" (#${key.id}): its permissions are out of date`);
    }
    const { data: createdKey } = await api('POST', '/api-keys', {
      token,
      body: { name, access, expiresInDays: null, permissions: BOT_KEY_PERMISSIONS },
    });
    await saveKey(access, createdKey.token);
    log(`created ${access} API key "${name}" (token saved to dev/.state/seed-output.json)`);
  }
}

async function main() {
  await waitForServer();
  const adminToken = await ensureAdmin();
  await downloadEbooks();
  const library = await ensureLibrary(adminToken);

  await ensureUser(adminToken, member, 'Dev Member', ['library_download', 'book_request_access', 'email_send', 'notification_access'], [library.id]);
  const botId = await ensureUser(adminToken, bot, 'Discord Dev Bot', BOT_PERMISSIONS, [library.id]);
  await ensureLibraryAccess(adminToken, library.id, botId, 'editor');
  await ensureMailpit(adminToken);
  // Dev-only keys for a throwaway server, saved to the gitignored dev/.state folder.
  await createBotKeys();

  log('done');
  log(`BookOrbit:  ${PUBLIC_URL}   (admin / member / bot logins are in dev/dev.env)`);
  log('Mailpit:    http://localhost:8025');
}

main().catch((err) => {
  console.error(`[seed] FAILED: ${err.message}${err.cause ? ` (${err.cause.message ?? err.cause})` : ''}`);
  process.exit(1);
});
