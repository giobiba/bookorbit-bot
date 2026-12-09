import assert from 'node:assert/strict';
import { test } from 'node:test';

import { notImplemented, notImplementedAsync, NotImplementedError } from './not-implemented.js';

test('notImplemented throws a NotImplementedError naming the missing piece', () => {
  assert.throws(
    () => notImplemented('thing (#0)'),
    (err: unknown) => {
      assert.ok(err instanceof NotImplementedError);
      assert.equal(err.what, 'thing (#0)');
      assert.equal(err.message, 'Not implemented: thing (#0)');
      return true;
    },
  );
});

test('notImplementedAsync rejects with a NotImplementedError', async () => {
  await assert.rejects(notImplementedAsync('thing (#0)'), NotImplementedError);
});
