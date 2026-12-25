// Every button, select and form carries a customId of the form "<area>:<action>[:<arg>...]",
// for example "panel:search:2". The router picks a handler by area.

export interface CustomId {
  area: string;
  action: string;
  args: string[];
}

/** Discord's limit on a customId. */
export const MAX_CUSTOM_ID_LENGTH = 100;

const NAME = /^[a-z][a-z0-9-]*$/;

/** Builds a customId string. Throws when a part is empty or holds ":", or the result is over 100 characters. */
export function encodeCustomId({ area, action, args }: CustomId): string {
  if (!NAME.test(area)) throw new Error(`customId area must be lower-case words, got "${area}"`);
  if (!NAME.test(action)) throw new Error(`customId action must be lower-case words, got "${action}"`);
  for (const arg of args) {
    if (arg === '' || arg.includes(':')) throw new Error(`customId arguments can't be empty or hold ":"`);
  }
  const raw = [area, action, ...args].join(':');
  if (raw.length > MAX_CUSTOM_ID_LENGTH) {
    throw new Error(`customId is ${raw.length} characters; Discord allows ${MAX_CUSTOM_ID_LENGTH}`);
  }
  return raw;
}

/** Parses a customId string, or returns undefined when it is not one of ours. */
export function decodeCustomId(raw: string): CustomId | undefined {
  if (raw.length > MAX_CUSTOM_ID_LENGTH) return undefined;
  const parts = raw.split(':');
  if (parts.length < 2) return undefined;
  const [area, action, ...args] = parts;
  if (!NAME.test(area) || !NAME.test(action)) return undefined;
  if (args.some((arg) => arg === '')) return undefined;
  return { area, action, args };
}
