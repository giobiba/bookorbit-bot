// Finds the throwaway dev BookOrbit (dev/README.md) for integration tests, and makes sure it is that
// server and not the real one, which also runs on this PC. No address or port is written in the code:
//   - The dev server's URL, API key and bot account come from the file `npm run dev:seed` writes.
//   - The real server's URL comes from BOOKORBIT_URL in .env (the real bot's settings). The tests refuse
//     a dev URL on the same port. Both files are ignored by git.
//   - Before any test runs, the server must accept the seed's key and name the seed's bot account as
//     its owner. BookOrbit keys are random, so the real server never knows the dev key.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

import type { FetchLike } from '../../bookorbit/safety.js';
import { createSafeFetch } from '../../bookorbit/safety.js';

export interface DevBookOrbit {
  /** Server root, as the seed saved it. */
  url: string;
  /** The seeded `discord-dev-bot-write` key. */
  apiKey: string;
  /** The account the seed made that key for. */
  botUsername: string;
}

export const SEED_OUTPUT_PATH = join('dev', '.state', 'seed-output.json');

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Reads the dev BookOrbit's URL and write key from what `npm run dev:seed` saved. */
export async function readDevSeed(path = SEED_OUTPUT_PATH): Promise<DevBookOrbit> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch {
    throw new Error(`No dev seed found at ${path}. Run \`npm run dev:up\` and \`npm run dev:seed\` first.`);
  }
  let seed: unknown;
  try {
    seed = JSON.parse(text);
  } catch {
    throw new Error(`${path} is not valid JSON. Run \`npm run dev:reset\` to seed again.`);
  }
  const { bookorbitUrl, apiKeys, accounts } = (seed ?? {}) as {
    bookorbitUrl?: unknown;
    apiKeys?: { write?: unknown };
    accounts?: { bot?: { username?: unknown } };
  };
  const botUsername = accounts?.bot?.username;
  if (typeof botUsername !== 'string' || botUsername === '') {
    throw new Error(`${path} has no bot account. Run \`npm run dev:reset\` to seed again.`);
  }
  const apiKey = apiKeys?.write;
  if (typeof apiKey !== 'string' || apiKey === '') {
    throw new Error(`${path} has no write API key. Run \`npm run dev:reset\` to seed again.`);
  }
  if (typeof bookorbitUrl !== 'string' || !URL.canParse(bookorbitUrl)) {
    throw new Error(`${path} has no valid bookorbitUrl. Run \`npm run dev:reset\` to seed again.`);
  }
  // The dev server only listens on this PC (dev/compose.yml); anything else isn't it.
  const { hostname } = new URL(bookorbitUrl);
  if (!LOOPBACK_HOSTS.has(hostname)) {
    throw new Error(
      `Refusing to run integration tests against ${bookorbitUrl}: the dev BookOrbit is local only`,
    );
  }
  return { url: bookorbitUrl.replace(/\/+$/, ''), apiKey, botUsername };
}

export const REAL_ENV_PATH = '.env';

function portOf(url: URL): string {
  if (url.port !== '') return url.port;
  return url.protocol === 'https:' ? '443' : '80';
}

/**
 * Fails if `devUrl` uses the real BookOrbit's port, read from BOOKORBIT_URL in the real bot's .env.
 * Without a .env (a PC that only runs the dev setup) there is no real server to avoid, and it passes.
 */
export async function refuseRealBookOrbitPort(devUrl: string, envPath = REAL_ENV_PATH): Promise<void> {
  let text: string;
  try {
    text = await readFile(envPath, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw new Error(`Could not read ${envPath} to find the real BookOrbit's port`, { cause: err });
  }
  const realUrl = parseEnv(text).BOOKORBIT_URL;
  if (realUrl === undefined || realUrl.trim() === '') return;
  const real = URL.canParse(realUrl) ? new URL(realUrl) : undefined;
  if (real?.protocol !== 'http:' && real?.protocol !== 'https:') {
    throw new Error(
      `BOOKORBIT_URL in ${envPath} must be an http or https URL to check the real BookOrbit's port`,
    );
  }
  if (portOf(real) === portOf(new URL(devUrl))) {
    throw new Error(
      `Refusing to run integration tests: ${devUrl} uses the same port as the real BookOrbit (BOOKORBIT_URL ` +
        `in ${envPath}). Check dev/.state/seed-output.json, or run \`npm run dev:reset\`.`,
    );
  }
}

/**
 * Fails unless the server at `dev.url` is the dev BookOrbit the seed set up: it must accept the seed's
 * key and say the key belongs to the seed's bot account. Called before any test runs.
 */
export async function confirmDevBookOrbit(
  dev: DevBookOrbit,
  fetchFn: FetchLike = createSafeFetch({ readOnly: true, dryRun: false }),
): Promise<void> {
  let response: Response;
  try {
    response = await fetchFn(`${dev.url}/api/v1/auth/me`, {
      headers: { authorization: `Bearer ${dev.apiKey}` },
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new Error(`The dev BookOrbit is not answering at ${dev.url}. Run \`npm run dev:up\` first.`);
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error(
      `Refusing to run integration tests: the server at ${dev.url} does not accept the dev seed's key, so it ` +
        'is not the dev BookOrbit. If it is, run `npm run dev:reset` to seed again.',
    );
  }
  if (!response.ok) {
    throw new Error(
      `The dev BookOrbit at ${dev.url} answered ${response.status}. Check \`npm run dev:logs\`.`,
    );
  }
  let me: { username?: unknown };
  try {
    me = (await response.json()) as { username?: unknown };
  } catch {
    throw new Error(`Refusing to run integration tests: the server at ${dev.url} is not the dev BookOrbit.`);
  }
  if (me.username !== dev.botUsername) {
    throw new Error(
      `Refusing to run integration tests: the key at ${dev.url} does not belong to the dev bot account ` +
        `"${dev.botUsername}".`,
    );
  }
}
