// Labels for every log line written while the bot handles one interaction (#20). The router opens a
// context per interaction, and the logger adds its fields to each line, so code deeper down (the
// BookOrbit client, storage) never has to pass them along.
import { AsyncLocalStorage } from 'node:async_hooks';

export interface LogContext {
  interactionId: string;
  userId: string;
  /** Absent for a DM. */
  guildId?: string;
  /** What was used, such as "/library" or "panel:browse". */
  action: string;
}

const storage = new AsyncLocalStorage<LogContext>();

/** Runs `fn` with `context` attached to every log line it writes, including in awaited calls. */
export function withLogContext<T>(context: LogContext, fn: () => T): T {
  return storage.run(context, fn);
}

/** The context of the interaction being handled, if any. */
export function currentLogContext(): LogContext | undefined {
  return storage.getStore();
}
