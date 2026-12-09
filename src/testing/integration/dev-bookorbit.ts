// Finds the throwaway dev BookOrbit (dev/README.md) for integration tests, and refuses anything that
// could be the real server. Nothing here reads .env or .env.dev: the URL is always localhost, and the
// API key always comes from the dev seed.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { FetchLike } from '../../bookorbit/safety.js';
import { createSafeFetch } from '../../bookorbit/safety.js';

/** The real BookOrbit's port on this PC. Integration tests never talk to it. */
export const REAL_BOOKORBIT_PORT = 3000;
const DEFAULT_DEV_PORT = 3100;

export interface DevBookOrbit {
  /** Server root, such as http://localhost:3100. */
  url: string;
  /** The seeded `discord-dev-bot-write` key. */
  apiKey: string;
}

/** The dev BookOrbit's URL: localhost on DEV_APP_PORT (as in dev/compose.yml), 3100 by default. */
export function devBookOrbitUrl(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.DEV_APP_PORT?.trim() ?? '';
  const port = raw === '' ? DEFAULT_DEV_PORT : Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`DEV_APP_PORT must be a port number, got "${raw}"`);
  }
  if (port === REAL_BOOKORBIT_PORT) {
    throw new Error(`Refusing to run integration tests on port ${port}: that is the real BookOrbit`);
  }
  return `http://localhost:${port}`;
}

export const SEED_OUTPUT_PATH = join('dev', '.state', 'seed-output.json');

/** Reads the write key that `npm run dev:seed` saved. */
export async function readSeedWriteKey(path = SEED_OUTPUT_PATH): Promise<string> {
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
  const key = (seed as { apiKeys?: { write?: unknown } } | null)?.apiKeys?.write;
  if (typeof key !== 'string' || key === '') {
    throw new Error(`${path} has no write API key. Run \`npm run dev:reset\` to seed again.`);
  }
  return key;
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
