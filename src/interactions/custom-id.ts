// Every button, select and form carries a customId of the form "<area>:<action>[:<arg>...]",
// for example "panel:browse:2". The router picks a handler by area.
import { notImplemented } from '../shared/not-implemented.js';

export interface CustomId {
  area: string;
  action: string;
  args: string[];
}

/** Builds a customId string. Discord caps customIds at 100 characters. */
export function encodeCustomId(_id: CustomId): string {
  notImplemented('encodeCustomId (#2)');
}

/** Parses a customId string, or returns undefined when it is not one of ours. */
export function decodeCustomId(_raw: string): CustomId | undefined {
  notImplemented('decodeCustomId (#2)');
}
