import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { checkDevBookOrbitAnswers, readDevSeed } from './dev-bookorbit.js';

describe('readDevSeed', () => {
  async function seedFile(content: unknown): Promise<string> {
    const path = join(await mkdtemp(join(tmpdir(), 'seed-')), 'seed-output.json');
    await writeFile(path, typeof content === 'string' ? content : JSON.stringify(content));
    return path;
  }
  const keys = { read: 'bok_r', write: 'bok_w' };

  it('reads the URL and write key the seed saved', async () => {
    const path = await seedFile({ bookorbitUrl: 'http://localhost:4100/', apiKeys: keys });
    expect(await readDevSeed(path)).toEqual({ url: 'http://localhost:4100', apiKey: 'bok_w' });
  });

  it('says to seed when the file, key or URL is missing or broken', async () => {
    await expect(readDevSeed('/nonexistent/seed-output.json')).rejects.toThrow(/npm run dev:seed/);
    await expect(readDevSeed(await seedFile('{not json'))).rejects.toThrow(/not valid JSON.*dev:reset/);
    const noKey = await seedFile({ bookorbitUrl: 'http://localhost:4100', apiKeys: { read: 'bok_r' } });
    await expect(readDevSeed(noKey)).rejects.toThrow(/no write API key/);
    const noUrl = await seedFile({ apiKeys: keys });
    await expect(readDevSeed(noUrl)).rejects.toThrow(/no valid bookorbitUrl/);
  });

  it('refuses a URL that is not on this PC', async () => {
    const remote = await seedFile({ bookorbitUrl: 'https://books.example.com', apiKeys: keys });
    await expect(readDevSeed(remote)).rejects.toThrow(/local only/);
  });

  it('ignores BOOKORBIT_URL, so .env settings can never point the tests elsewhere', async () => {
    process.env.BOOKORBIT_URL = 'https://books.example.com';
    try {
      const path = await seedFile({ bookorbitUrl: 'http://localhost:4100', apiKeys: keys });
      expect((await readDevSeed(path)).url).toBe('http://localhost:4100');
    } finally {
      delete process.env.BOOKORBIT_URL;
    }
  });
});

describe('checkDevBookOrbitAnswers', () => {
  it('says to start the dev server when nothing answers', async () => {
    const down = (): Promise<Response> => Promise.reject(new TypeError('fetch failed'));
    await expect(checkDevBookOrbitAnswers('http://localhost:4100', down)).rejects.toThrow(/npm run dev:up/);
  });

  it('passes when the server answers', async () => {
    const up = (): Promise<Response> => Promise.resolve(new Response('{}'));
    await expect(checkDevBookOrbitAnswers('http://localhost:4100', up)).resolves.toBeUndefined();
  });
});
