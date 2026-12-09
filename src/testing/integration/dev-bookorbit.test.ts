import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { checkDevBookOrbitAnswers, devBookOrbitUrl, readSeedWriteKey } from './dev-bookorbit.js';

describe('devBookOrbitUrl', () => {
  it('uses localhost:3100 unless DEV_APP_PORT says otherwise', () => {
    expect(devBookOrbitUrl({})).toBe('http://localhost:3100');
    expect(devBookOrbitUrl({ DEV_APP_PORT: '3200' })).toBe('http://localhost:3200');
  });

  it('refuses the real BookOrbit port and nonsense ports', () => {
    expect(() => devBookOrbitUrl({ DEV_APP_PORT: '3000' })).toThrow(/real BookOrbit/);
    expect(() => devBookOrbitUrl({ DEV_APP_PORT: 'abc' })).toThrow(/port number/);
    expect(() => devBookOrbitUrl({ DEV_APP_PORT: '70000' })).toThrow(/port number/);
  });

  it('ignores BOOKORBIT_URL, so .env settings can never point the tests elsewhere', () => {
    expect(devBookOrbitUrl({ BOOKORBIT_URL: 'http://localhost:3000' })).toBe('http://localhost:3100');
  });
});

describe('readSeedWriteKey', () => {
  async function seedFile(content: string): Promise<string> {
    const path = join(await mkdtemp(join(tmpdir(), 'seed-')), 'seed-output.json');
    await writeFile(path, content);
    return path;
  }

  it('reads the write key', async () => {
    const path = await seedFile(JSON.stringify({ apiKeys: { read: 'bok_r', write: 'bok_w' } }));
    expect(await readSeedWriteKey(path)).toBe('bok_w');
  });

  it('says to seed when the file or key is missing', async () => {
    await expect(readSeedWriteKey('/nonexistent/seed-output.json')).rejects.toThrow(/npm run dev:seed/);
    const path = await seedFile(JSON.stringify({ apiKeys: { read: 'bok_r' } }));
    await expect(readSeedWriteKey(path)).rejects.toThrow(/no write API key/);
    await expect(readSeedWriteKey(await seedFile('{not json'))).rejects.toThrow(/not valid JSON.*dev:reset/);
  });
});

describe('checkDevBookOrbitAnswers', () => {
  it('says to start the dev server when nothing answers', async () => {
    const down = (): Promise<Response> => Promise.reject(new TypeError('fetch failed'));
    await expect(checkDevBookOrbitAnswers('http://localhost:3100', down)).rejects.toThrow(/npm run dev:up/);
  });

  it('passes when the server answers', async () => {
    const up = (): Promise<Response> => Promise.resolve(new Response('{}'));
    await expect(checkDevBookOrbitAnswers('http://localhost:3100', up)).resolves.toBeUndefined();
  });
});
