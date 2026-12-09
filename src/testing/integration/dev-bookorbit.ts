// Finds the throwaway dev BookOrbit (dev/README.md) for integration tests. Its URL and API key both
// come from the file `npm run dev:seed` writes, so tests can only reach the server that seed set up.
// Nothing here reads .env or .env.dev, and no server address or port is written in the code.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { FetchLike } from '../../bookorbit/safety.js';
import { createSafeFetch } from '../../bookorbit/safety.js';

export interface DevBookOrbit {
  /** Server root, as the seed saved it. */
  url: string;
  /** The seeded `discord-dev-bot-write` key. */
  apiKey: string;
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
  const { bookorbitUrl, apiKeys } = (seed ?? {}) as { bookorbitUrl?: unknown; apiKeys?: { write?: unknown } };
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
  return { url: bookorbitUrl.replace(/\/+$/, ''), apiKey };
}

/** Fails with a hint if the dev BookOrbit isn't answering. */
export async function checkDevBookOrbitAnswers(
  url: string,
  fetchFn: FetchLike = createSafeFetch({ readOnly: true, dryRun: false }),
): Promise<void> {
  let response: Response;
  try {
    response = await fetchFn(`${url}/api/v1/auth/setup-status`, { signal: AbortSignal.timeout(5000) });
  } catch {
    throw new Error(`The dev BookOrbit is not answering at ${url}. Run \`npm run dev:up\` first.`);
  }
  if (!response.ok) {
    throw new Error(`The dev BookOrbit at ${url} answered ${response.status}. Check \`npm run dev:logs\`.`);
  }
}
