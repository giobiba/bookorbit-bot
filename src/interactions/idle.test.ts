import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { createIdleDeleter, IDLE_DELETE_MS, TOKEN_USABLE_MS } from './idle.js';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const done = (): Promise<void> => Promise.resolve();

function interaction(): { deleteReply: Mock<() => Promise<void>> } {
  return { deleteReply: vi.fn(() => Promise.resolve()) };
}

describe('createIdleDeleter', () => {
  it('deletes a message five minutes after its last use, through the newest interaction', async () => {
    const idle = createIdleDeleter();
    const [first, second] = [interaction(), interaction()];
    await idle.use('m', done, first);
    await vi.advanceTimersByTimeAsync(IDLE_DELETE_MS - 1);
    await idle.use('m', done, second);
    await vi.advanceTimersByTimeAsync(IDLE_DELETE_MS - 1);
    expect(second.deleteReply).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(second.deleteReply).toHaveBeenCalledOnce();
    expect(first.deleteReply).not.toHaveBeenCalled();
  });

  it('starts over after a form is opened or a click fails, keeping the earlier interaction', async () => {
    const idle = createIdleDeleter();
    const first = interaction();
    await idle.use('m', done, first);
    await vi.advanceTimersByTimeAsync(IDLE_DELETE_MS - 1);
    await idle.use('m', done);
    await expect(idle.use('m', () => Promise.reject(new Error('no')), interaction())).rejects.toThrow('no');
    await vi.advanceTimersByTimeAsync(IDLE_DELETE_MS - 1);
    expect(first.deleteReply).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(first.deleteReply).toHaveBeenCalledOnce();
  });

  it('does not delete while a click is still being handled', async () => {
    const idle = createIdleDeleter();
    const first = interaction();
    await idle.use('m', done, first);
    let finish = (): void => undefined;
    const slow = idle.use('m', () => new Promise<void>((resolve) => (finish = resolve)));
    await vi.advanceTimersByTimeAsync(IDLE_DELETE_MS * 2);
    expect(first.deleteReply).not.toHaveBeenCalled();
    finish();
    await slow;
  });

  it('ignores a message that is already gone', async () => {
    const idle = createIdleDeleter();
    await idle.use('m', done, { deleteReply: () => Promise.reject(new Error('Unknown Message')) });
    await vi.advanceTimersByTimeAsync(IDLE_DELETE_MS);
  });
});

describe('the interaction used to delete', () => {
  it('is the newest answered one, also when its handler failed', async () => {
    const idle = createIdleDeleter();
    const [first, failed] = [interaction(), { ...interaction(), replied: true }];
    await idle.use('m', done, first);
    await expect(idle.use('m', () => Promise.reject(new Error('no')), failed)).rejects.toThrow('no');
    await vi.advanceTimersByTimeAsync(IDLE_DELETE_MS);
    expect(failed.deleteReply).toHaveBeenCalledOnce();
    expect(first.deleteReply).not.toHaveBeenCalled();
  });

  it('is used before it gets too old, however often a form is opened', async () => {
    const idle = createIdleDeleter();
    const first = interaction();
    await idle.use('m', done, first);
    for (let minute = 4; minute <= 12; minute += 4) {
      await vi.advanceTimersByTimeAsync(4 * 60_000);
      await idle.use('m', done);
    }
    await vi.advanceTimersByTimeAsync(TOKEN_USABLE_MS - 12 * 60_000);
    expect(first.deleteReply).toHaveBeenCalledOnce();
  });
});
