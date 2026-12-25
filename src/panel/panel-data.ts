// Loads and remembers what the /library panel shows. The numbers are the same for every member, so one
// copy is kept for everyone: reused as it is for TILES_CACHE_MS, then still shown at once while it is
// fetched again (the caller decides what to do with an old copy). Nothing here is per member: the panel
// shows what the bot's own BookOrbit access allows, and #18 adds per-member checks on top.
import type { BookOrbitApi } from '../bookorbit/api.js';
import { logger } from '../shared/logger.js';
import { MAX_LIBRARIES, type PanelTiles } from './panel-view.js';

/** How long loaded numbers are reused before they are fetched again. */
export const TILES_CACHE_MS = 60_000;

export interface Cached {
  tiles: PanelTiles;
  /** True while it is still within TILES_CACHE_MS. */
  fresh: boolean;
}

export class PanelData {
  readonly #bookOrbit: BookOrbitApi;
  readonly #now: () => number;
  #cached: { tiles: PanelTiles; loadedAt: number } | undefined;
  #loading: Promise<PanelTiles> | undefined;

  constructor(bookOrbit: BookOrbitApi, now: () => number = Date.now) {
    this.#bookOrbit = bookOrbit;
    this.#now = now;
  }

  /** What is remembered, if anything, and whether it is still fresh. */
  peek(): Cached | undefined {
    if (this.#cached === undefined) return undefined;
    const { tiles, loadedAt } = this.#cached;
    return { tiles, fresh: this.#now() - loadedAt < TILES_CACHE_MS };
  }

  /** Fetches the numbers. Callers asking while one fetch runs share it. Rejects when BookOrbit fails. */
  load(): Promise<PanelTiles> {
    this.#loading ??= this.#fetch().finally(() => {
      this.#loading = undefined;
    });
    return this.#loading;
  }

  async #fetch(): Promise<PanelTiles> {
    const bot = await this.#bookOrbit.getMe();
    const [total, recent, libraries] = await Promise.all([
      this.#bookOrbit.countBooks(),
      this.#bookOrbit.listRecentBooks(1),
      this.#bookOrbit.listLibraries(bot.id),
    ]);
    const sorted = libraries
      .map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (sorted.length > MAX_LIBRARIES) {
      logger.warn({ libraries: sorted.length, shown: MAX_LIBRARIES }, 'too many libraries for the select');
    }
    const newest = recent.at(0);
    const tiles: PanelTiles = {
      total,
      ...(newest === undefined ? {} : { newest: { title: newest.title, addedAt: newest.addedAt } }),
      libraries: sorted.slice(0, MAX_LIBRARIES),
    };
    this.#cached = { tiles, loadedAt: this.#now() };
    return tiles;
  }
}
