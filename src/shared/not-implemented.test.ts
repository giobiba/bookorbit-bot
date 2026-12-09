import { expect, it } from 'vitest';

import { notImplemented, notImplementedAsync, NotImplementedError } from './not-implemented.js';

it('notImplemented throws a NotImplementedError naming the missing piece', () => {
  let error: unknown;
  try {
    notImplemented('thing (#0)');
  } catch (err) {
    error = err;
  }
  expect(error).toBeInstanceOf(NotImplementedError);
  expect(error).toMatchObject({ what: 'thing (#0)', message: 'Not implemented: thing (#0)' });
});

it('notImplementedAsync rejects with a NotImplementedError', async () => {
  await expect(notImplementedAsync('thing (#0)')).rejects.toThrow(NotImplementedError);
});
