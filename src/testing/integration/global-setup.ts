// Runs once before `npm run test:integration` (vitest.config.js): finds the dev BookOrbit from its
// seed file, confirms it is that server and not the real one, and sweeps up what a crashed earlier run left behind.
import type { TestProject } from 'vitest/node';

import { BookOrbitClient } from '../../bookorbit/client.js';
import { createSafeFetch } from '../../bookorbit/safety.js';
import { NotImplementedError } from '../../shared/not-implemented.js';
import type { DevBookOrbit } from './dev-bookorbit.js';
import { confirmDevBookOrbit, readDevSeed, refuseRealBookOrbitPort } from './dev-bookorbit.js';
import { sweepLeftoverBooks, sweepLeftoverRequests } from './leftovers.js';

declare module 'vitest' {
  export interface ProvidedContext {
    devBookOrbit: DevBookOrbit;
  }
}

export async function setup(project: TestProject): Promise<void> {
  const dev = await readDevSeed();
  // Before anything is sent with write access: is this really the dev server?
  await refuseRealBookOrbitPort(dev.url);
  await confirmDevBookOrbit(dev);
  const { url, apiKey } = dev;

  // Writes are on: this is the throwaway server, and the tests need them.
  const client = new BookOrbitClient({
    baseUrl: url,
    apiKey,
    fetch: createSafeFetch({ readOnly: false, dryRun: false }),
  });
  const books = await sweepLeftoverBooks(client);
  if (books > 0) console.warn(`[integration] deleted ${books} tagged books left by an earlier run`);
  try {
    const requests = await sweepLeftoverRequests(client);
    if (requests > 0)
      console.warn(`[integration] cancelled ${requests} tagged requests left by an earlier run`);
  } catch (err) {
    // The book request methods arrive with #69; until then that half of the sweep can't run. Say so.
    if (!(err instanceof NotImplementedError)) throw err;
    console.warn(`[integration] request sweep skipped: ${err.message}`);
  }

  project.provide('devBookOrbit', dev);
}
