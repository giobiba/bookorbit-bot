// Safety switches for talking to a BookOrbit server, above all the real one.
//
//   BOOKORBIT_READ_ONLY=true  every request that could change something (anything but GET, HEAD,
//                             OPTIONS) is refused before it leaves the bot. ON unless set to false.
//   BOOKORBIT_DRY_RUN=true    changing requests are logged and answered with a fake 202 instead of
//                             being sent, so commands can be tried end to end against real data.
//
// Read-only wins over dry-run. Pair read-only with a BookOrbit API key created with "read" access,
// so the server refuses writes too, even if this guard has a bug.

import { logger } from '../shared/logger.js';
import { parseFlag } from '../shared/parse-flag.js';

export { parseFlag };

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

declare const safeFetchBrand: unique symbol;

/** A fetch that only createSafeFetch can make, so code that needs the guards can demand one. */
export type SafeFetch = FetchLike & { readonly [safeFetchBrand]: true };

export interface SafetyOptions {
  readOnly: boolean;
  dryRun: boolean;
}

export class ReadOnlyModeError extends Error {
  constructor(
    readonly method: string,
    readonly url: string,
  ) {
    super(`BookOrbit is in read-only mode (BOOKORBIT_READ_ONLY): refused ${method} ${url}`);
    this.name = 'ReadOnlyModeError';
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Read endpoints that BookOrbit serves as POST because they take a filter body. They change nothing,
// so they stay allowed in read-only and dry-run mode. Paths are relative to /api/v1.
// Checked against BookOrbit v3.12.0 (server/src/modules/library/library.controller.ts): each one is
// a query and is marked @KeyReadSafe, so a read-access API key may call it too.
const READ_ONLY_POSTS: RegExp[] = [
  /^\/libraries\/\d+\/books(\/facets|\/jump-buckets)?$/,
  /^\/libraries\/regex-metadata\/(validate|preview)$/,
];

export function safetyFromEnv(env: NodeJS.ProcessEnv = process.env): SafetyOptions {
  return {
    // Fail safe: read-only unless someone deliberately turns it off.
    readOnly: parseFlag(env.BOOKORBIT_READ_ONLY, 'BOOKORBIT_READ_ONLY', true),
    dryRun: parseFlag(env.BOOKORBIT_DRY_RUN, 'BOOKORBIT_DRY_RUN', false),
  };
}

export function isChangingRequest(method: string, url: string): boolean {
  if (SAFE_METHODS.has(method.toUpperCase())) return false;
  if (method.toUpperCase() !== 'POST') return true;
  const path = new URL(url).pathname.replace(/^\/api\/v1/, '');
  return !READ_ONLY_POSTS.some((pattern) => pattern.test(path));
}

/** What dry-run logs instead of sending. The body sits in the log object so its fields get masked. */
export interface DryRunEntry {
  method: string;
  url: string;
  body?: unknown;
}

function describeBody(body: RequestInit['body']): unknown {
  if (body === undefined || body === null) return undefined;
  if (typeof body !== 'string') return '[non-text body]';
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return body;
  }
}

/**
 * Wraps fetch so every BookOrbit call goes through the safety switches.
 * Use the returned function for all BookOrbit HTTP calls.
 */
export function createSafeFetch(
  options: SafetyOptions,
  baseFetch: FetchLike = fetch,
  log: (entry: DryRunEntry) => void = (entry) => {
    logger.warn(entry, 'dry-run: request not sent');
  },
): SafeFetch {
  const safeFetch: FetchLike = async (input, init = {}) => {
    const url = input.toString();
    const method = (init.method ?? 'GET').toUpperCase();
    if (!isChangingRequest(method, url)) return baseFetch(input, init);

    if (options.readOnly) throw new ReadOnlyModeError(method, url);

    if (options.dryRun) {
      log({ method, url, body: describeBody(init.body) });
      return new Response(JSON.stringify({ dryRun: true, method, url }), {
        status: 202,
        headers: { 'content-type': 'application/json', 'x-bookorbit-dry-run': '1' },
      });
    }

    return baseFetch(input, init);
  };
  return safeFetch as SafeFetch;
}
