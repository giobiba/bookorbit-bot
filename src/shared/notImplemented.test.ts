import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NotImplementedError, notImplemented } from './notImplemented.js';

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
