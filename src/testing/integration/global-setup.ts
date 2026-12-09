// Runs once before `npm run test:integration` (vitest.config.js): finds the dev BookOrbit from its
// seed file, confirms it is that server and not the real one, and sweeps up what a crashed earlier run left behind.
import type { TestProject } from 'vitest/node';

import { BookOrbitClient } from '../../bookorbit/client.js';
import { createSafeFetch } from '../../bookorbit/safety.js';
import { NotImplementedError } from '../../shared/not-implemented.js';
import type { DevBookOrbit } from './dev-bookorbit.js';
import { confirmDevBookOrbit, readDevSeed, refuseRealBookOrbitPort } from './dev-bookorbit.js';
import { sweepLeftovers } from './leftovers.js';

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
  try {
    const cleaned = await sweepLeftovers(client);
    if (cleaned > 0) console.warn(`[integration] cleaned up ${cleaned} leftovers from an earlier run`);
  } catch (err) {
    // The client's methods arrive with #16; until then the sweep can't run. Say so, so a sweep that
    // stops halfway (some methods done, others not) is never silent.
    if (!(err instanceof NotImplementedError)) throw err;
    console.warn(`[integration] leftover sweep skipped: ${err.message}`);
  }

  project.provide('devBookOrbit', dev);
}
