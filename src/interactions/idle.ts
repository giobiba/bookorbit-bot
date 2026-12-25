// Deletes a private message that nobody has used for a while. Only the bot's own reply can be deleted, and
// only through an interaction less than 15 minutes old, so the newest one that answered it is kept. Timers
// live in memory: after a restart, messages stay until the member dismisses them.
import { logger } from '../shared/logger.js';

/** How long a panel may sit unused before it is deleted. */
export const IDLE_DELETE_MS = 5 * 60_000;
/** How long after an interaction it can still delete: Discord's 15 minutes, with a margin. */
export const TOKEN_USABLE_MS = 14 * 60_000;

export interface Deletable {
  deleteReply(): Promise<unknown>;
  replied?: boolean;
  deferred?: boolean;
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
  interface Entry {
    interaction: Deletable;
    /** When the interaction can no longer delete. */
    expiresAt: number;
    timer?: NodeJS.Timeout;
    busy: number;
  }
  const messages = new Map<string, Entry>();

  function record(message: string, interaction: Deletable): void {
    const expiresAt = Date.now() + TOKEN_USABLE_MS;
    const entry = messages.get(message);
    if (entry === undefined) messages.set(message, { interaction, expiresAt, busy: 0 });
    else Object.assign(entry, { interaction, expiresAt });
  }

  function countDown(message: string): void {
    const entry = messages.get(message);
    if (entry === undefined || entry.busy > 0) return;
    clearTimeout(entry.timer);
    // Sooner than usual when the interaction would be too old by then.
    const wait = Math.max(0, Math.min(afterMs, entry.expiresAt - Date.now()));
    entry.timer = setTimeout(() => {
      messages.delete(message);
      entry.interaction.deleteReply().catch((err: unknown) => {
        // Usually the member dismissed it already.
        logger.debug({ err }, 'could not delete an unused panel');
      });
    }, wait);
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
      let succeeded = false;
      try {
        await handle();
        succeeded = true;
      } finally {
        // A handler that failed may still have answered, and then its interaction is the newest.
        if (answered !== undefined && (succeeded || answered.replied === true || answered.deferred === true))
          record(message, answered);
        if (known !== undefined) known.busy -= 1;
        countDown(message);
      }
    },
  };
}
