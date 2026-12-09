import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import type { DevBookOrbit } from './dev-bookorbit.js';
import { confirmDevBookOrbit, readDevSeed, refuseRealBookOrbitPort } from './dev-bookorbit.js';

describe('readDevSeed', () => {
  async function seedFile(content: unknown): Promise<string> {
    const path = join(await mkdtemp(join(tmpdir(), 'seed-')), 'seed-output.json');
    await writeFile(path, typeof content === 'string' ? content : JSON.stringify(content));
    return path;
  }
  const keys = { read: 'bok_r', write: 'bok_w' };
  const accounts = { bot: { username: 'discordbot' } };

  it('reads the URL and write key the seed saved', async () => {
    const path = await seedFile({ bookorbitUrl: 'http://localhost:4100/', apiKeys: keys, accounts });
    expect(await readDevSeed(path)).toEqual({
      url: 'http://localhost:4100',
      apiKey: 'bok_w',
      botUsername: 'discordbot',
    });
  });

  it('says to seed when the file, key or URL is missing or broken', async () => {
    await expect(readDevSeed('/nonexistent/seed-output.json')).rejects.toThrow(/npm run dev:seed/);
    await expect(readDevSeed(await seedFile('{not json'))).rejects.toThrow(/not valid JSON.*dev:reset/);
    const noKey = await seedFile({
      bookorbitUrl: 'http://localhost:4100',
      apiKeys: { read: 'bok_r' },
      accounts,
    });
    await expect(readDevSeed(noKey)).rejects.toThrow(/no write API key/);
    const noUrl = await seedFile({ apiKeys: keys, accounts });
    await expect(readDevSeed(noUrl)).rejects.toThrow(/no valid bookorbitUrl/);
    const noBot = await seedFile({ bookorbitUrl: 'http://localhost:4100', apiKeys: keys });
    await expect(readDevSeed(noBot)).rejects.toThrow(/no bot account/);
  });

  it('refuses a URL that is not on this PC', async () => {
    const remote = await seedFile({ bookorbitUrl: 'https://books.example.com', apiKeys: keys, accounts });
    await expect(readDevSeed(remote)).rejects.toThrow(/local only/);
  });

  it('ignores BOOKORBIT_URL, so .env settings can never point the tests elsewhere', async () => {
    vi.stubEnv('BOOKORBIT_URL', 'https://books.example.com');
    try {
      const path = await seedFile({ bookorbitUrl: 'http://localhost:4100', apiKeys: keys, accounts });
      expect((await readDevSeed(path)).url).toBe('http://localhost:4100');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('confirmDevBookOrbit', () => {
  const dev: DevBookOrbit = { url: 'http://localhost:4100', apiKey: 'bok_w', botUsername: 'discordbot' };
  const answer =
    (status: number, body: unknown = {}) =>
    (): Promise<Response> =>
      Promise.resolve(new Response(JSON.stringify(body), { status }));

  it("passes when the server accepts the key as the seed's bot account", async () => {
    let sent: RequestInit | undefined;
    const server = (_url: string | URL, init?: RequestInit): Promise<Response> => {
      sent = init;
      return answer(200, { username: 'discordbot', authenticationMethod: 'api_key' })();
    };
    await expect(confirmDevBookOrbit(dev, server)).resolves.toBeUndefined();
    expect(sent?.headers).toEqual({ authorization: 'Bearer bok_w' });
  });

  it('refuses a server that does not know the key, such as the real BookOrbit', async () => {
    await expect(confirmDevBookOrbit(dev, answer(401))).rejects.toThrow(/is not the dev BookOrbit/);
  });

  it('refuses a server that answers with something other than JSON', async () => {
    const html = (): Promise<Response> => Promise.resolve(new Response('<html></html>', { status: 200 }));
    await expect(confirmDevBookOrbit(dev, html)).rejects.toThrow(/is not the dev BookOrbit/);
  });

  it('refuses a key that belongs to another account', async () => {
    await expect(confirmDevBookOrbit(dev, answer(200, { username: 'admin' }))).rejects.toThrow(
      /does not belong to the dev bot account/,
    );
  });

  it('says to start the dev server when nothing answers', async () => {
    const down = (): Promise<Response> => Promise.reject(new TypeError('fetch failed'));
    await expect(confirmDevBookOrbit(dev, down)).rejects.toThrow(/npm run dev:up/);
  });
});

describe('refuseRealBookOrbitPort', () => {
  async function envFile(content: string): Promise<string> {
    const path = join(await mkdtemp(join(tmpdir(), 'env-')), '.env');
    await writeFile(path, content);
    return path;
  }

  it("refuses a dev URL on the real server's port from .env", async () => {
    const env = await envFile('BOOKORBIT_URL=http://localhost:4000\nBOOKORBIT_API_KEY=x\n');
    await expect(refuseRealBookOrbitPort('http://127.0.0.1:4000', env)).rejects.toThrow(
      /same port as the real/,
    );
  });

  it('passes a dev URL on another port', async () => {
    const env = await envFile('BOOKORBIT_URL=http://localhost:4000\n');
    await expect(refuseRealBookOrbitPort('http://localhost:4100', env)).resolves.toBeUndefined();
  });

  it('compares default ports too', async () => {
    const env = await envFile('BOOKORBIT_URL=https://books.example.com\n');
    await expect(refuseRealBookOrbitPort('https://localhost', env)).rejects.toThrow(/same port/);
  });

  it('fails rather than skip the check when BOOKORBIT_URL is unusable', async () => {
    const env = await envFile('BOOKORBIT_URL=localhost:4000\n');
    await expect(refuseRealBookOrbitPort('http://localhost:4000', env)).rejects.toThrow(/must be an http/);
  });

  it('passes when there is no .env or no BOOKORBIT_URL in it', async () => {
    await expect(
      refuseRealBookOrbitPort('http://localhost:4100', '/nonexistent/.env'),
    ).resolves.toBeUndefined();
    const env = await envFile('DISCORD_BOT_TOKEN=x\n');
    await expect(refuseRealBookOrbitPort('http://localhost:4100', env)).resolves.toBeUndefined();
  });
});
