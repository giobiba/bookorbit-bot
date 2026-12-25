// Deletes a private message that nobody has used for a while. Only the bot's own reply can be deleted, and
// only through an interaction less than 15 minutes old, so the newest one that answered it is kept. Timers
// live in memory: after a restart, messages stay until the member dismisses them.
import { logger } from '../shared/logger.js';

/** How long a panel may sit unused before it is deleted. */
export const IDLE_DELETE_MS = 5 * 60_000;

export interface Deletable {
  deleteReply(): Promise<unknown>;
}

export interface IdleDeleter {
  /**
   * Runs `handle` for something a member did with `message`, and starts its countdown again afterwards.
   * `answered` is the interaction `handle` answers the message with; leave it out when it opens a form
   * instead, or does not answer, so the earlier one is kept.
   */
  use(message: string, handle: () => Promise<void>, answered?: Deletable): Promise<void>;
}

export function createIdleDeleter(afterMs: number = IDLE_DELETE_MS): IdleDeleter {
  const messages = new Map<string, { interaction: Deletable; timer?: NodeJS.Timeout; busy: number }>();

  function countDown(message: string): void {
    const entry = messages.get(message);
    if (entry === undefined || entry.busy > 0) return;
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      messages.delete(message);
      entry.interaction.deleteReply().catch((err: unknown) => {
        // Usually the member dismissed it already.
        logger.debug({ err }, 'could not delete an unused panel');
      });
    }, afterMs);
    // A pending deletion must not keep the bot running.
    entry.timer.unref();
  }

  return {
    async use(message, handle, answered): Promise<void> {
      const known = messages.get(message);
      if (known !== undefined) {
        clearTimeout(known.timer);
        known.busy += 1;
      }
      try {
        await handle();
        if (answered !== undefined) {
          const entry = messages.get(message);
          if (entry === undefined) messages.set(message, { interaction: answered, busy: 0 });
          else entry.interaction = answered;
        }
      } finally {
        if (known !== undefined) known.busy -= 1;
        countDown(message);
      }
    },
  };
}
