import { expect, it } from 'vitest';

import { ConfigError } from './config/config.js';
import { main } from './main.js';

it('stops with a ConfigError before starting anything when the config is invalid', async () => {
  const before = process.listenerCount('uncaughtException');
  await expect(main({})).rejects.toThrow(ConfigError);
  expect(process.listenerCount('uncaughtException')).toBe(before);
});
