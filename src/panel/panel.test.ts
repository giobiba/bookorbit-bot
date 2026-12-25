import { MessageFlags } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BookOrbitHttpError } from '../bookorbit/errors.js';
import { decodeCustomId } from '../interactions/custom-id.js';
import { UserFacingError } from '../shared/user-errors.js';
import { FakeBookOrbit } from '../testing/fake-bookorbit.js';
import type { Fake, RecordedReply } from '../testing/fake-interactions.js';
import { fakeButton, fakeSelect, fakeSlashCommand } from '../testing/fake-interactions.js';
import type { LogLine } from '../testing/log-capture.js';
import { captureLogs } from '../testing/log-capture.js';
import { SAMPLE } from '../testing/sample-data.js';
import { createPanel, PANEL_TIMEOUT_MS } from './panel.js';
import { TILES_CACHE_MS } from './panel-data.js';

interface Component {
  custom_id?: string;
  label?: string;
  disabled?: boolean;
  style?: number;
  emoji?: { name: string };
  options?: { label: string; value: string; default?: boolean }[];
}

interface Node {
  type: number;
  content?: string;
  components?: Component[];
}

/** The text displays and the controls of one reply, as Discord would receive them. */
function view(reply: RecordedReply): { texts: string[]; components: Component[] } {
  const payload = reply.payload as { flags: number; components: { components: Node[] }[] };
  const nodes = payload.components[0].components;
  return {
    texts: nodes.flatMap((n) => (n.content === undefined ? [] : [n.content])),
    components: nodes.flatMap((n) => n.components ?? []),
  };
}

/** The tile lines without their padding: "headline | headline | headline", then the same for the labels. */
function tiles(reply: RecordedReply): string[] {
  const unpad = (line: string): string =>
    line
      .replace(/^(### |-# )/, '')
      .replaceAll('**', '')
      .split(/[\u2000-\u200a]+/)
      .join(' | ');
  return view(reply).texts[1].split('\n').map(unpad);
}

/** The line under the tiles, if the panel has one. */
function status(reply: RecordedReply): string {
  return view(reply).texts[2] ?? '';
}

function control(reply: RecordedReply, label: string): Component {
  const found = view(reply).components.find((c) => c.label === label);
  if (found === undefined) throw new Error(`No "${label}" in the panel`);
  return found;
}

function select(reply: RecordedReply): Component | undefined {
  return view(reply).components.find((c) => c.options !== undefined);
}

function refresh(reply: RecordedReply): Component | undefined {
  return view(reply).components.find((c) => c.emoji?.name === '🔄');
}

/** Every control that can be clicked. */
function enabled(reply: RecordedReply): string[] {
  return view(reply)
    .components.filter((c) => c.disabled !== true)
    .map((c) => c.label ?? c.emoji?.name ?? 'select');
}

let lines: LogLine[];

beforeEach(() => {
  lines = captureLogs();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-20T12:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

async function openPanel(
  panel: ReturnType<typeof createPanel>,
): Promise<Fake<ReturnType<typeof fakeSlashCommand>['interaction']>> {
  const command = fakeSlashCommand({ commandName: 'library' });
  await panel.open(command.interaction);
  return command;
}

describe('opening the panel', () => {
  it('replies privately with the tiles, a select and the three buttons, then edits in the numbers', async () => {
    const bookOrbit = new FakeBookOrbit();
    bookOrbit.addedAt.set(SAMPLE.mobyDickId, '2026-12-18T12:00:00.000Z');
    const open = await openPanel(createPanel(bookOrbit));

    expect(open.replies.map((r) => r.kind)).toEqual(['reply', 'editReply']);
    expect(open.replies[0].payload.flags).toBe(MessageFlags.Ephemeral | MessageFlags.IsComponentsV2);
    const done = open.replies[1];
    expect(tiles(done)).toEqual([
      '7 | Moby Dick; Or, The Whale | –',
      'books | newest book · 2d ago | no requests made',
    ]);
    expect(view(done).texts[0]).toBe('## BookOrbit library\nFind a book, or ask the admins to add one.');
    expect(select(done)?.options).toEqual([
      expect.objectContaining({ label: 'Library: All libraries', value: 'all', default: true }),
      expect.objectContaining({ label: 'Library: Public Domain', value: '1' }),
      expect.objectContaining({ label: 'Library: Staff Only', value: '2' }),
    ]);
    expect(enabled(done)).toEqual(['select', 'Search', 'Recently added', 'My requests']);
    expect(control(done, 'Search').style).toBe(1);
    expect(control(done, 'Recently added').style).toBe(2);
    expect(refresh(done)).toBeUndefined();
  });

  it('shows "…" and the fetching texts, everything disabled, while nothing is cached', async () => {
    const bookOrbit = new FakeBookOrbit();
    vi.spyOn(bookOrbit, 'countBooks').mockReturnValue(new Promise(() => undefined));
    const panel = createPanel(bookOrbit);
    const command = fakeSlashCommand({ commandName: 'library' });
    void panel.open(command.interaction);
    await vi.advanceTimersByTimeAsync(0);

    const [loading] = command.replies;
    expect(tiles(loading)).toEqual([
      '… | … | …',
      'counting books | fetching your newest books | fetching your requests',
    ]);
    expect(status(loading)).toBe('Waiting for BookOrbit to respond…');
    expect(enabled(loading)).toEqual([]);
    expect(select(loading)?.disabled).toBe(true);
  });

  it('replies at once with the cached numbers when they are fresh, and does not call BookOrbit again', async () => {
    const bookOrbit = new FakeBookOrbit();
    const panel = createPanel(bookOrbit);
    await openPanel(panel);
    bookOrbit.calls.length = 0;

    vi.advanceTimersByTime(TILES_CACHE_MS - 1);
    const second = await openPanel(panel);
    expect(second.replies.map((r) => r.kind)).toEqual(['reply']);
    expect(tiles(second.replies[0])[0]).toBe('7 | Staff Handbook | –');
    expect(bookOrbit.calls).toEqual([]);
  });

  it('shows old numbers at once, enabled, and edits when the refetch answers', async () => {
    const bookOrbit = new FakeBookOrbit();
    const panel = createPanel(bookOrbit);
    await openPanel(panel);
    bookOrbit.books.push({ id: 50, libraryId: 1, title: 'Dracula', authors: ['Bram Stoker'] });

    vi.advanceTimersByTime(TILES_CACHE_MS);
    const second = await openPanel(panel);
    const [early, late] = second.replies;
    expect(tiles(early)[0]).toBe('7 | Staff Handbook | –');
    expect(enabled(early)).toEqual(['select', 'Search', 'Recently added', 'My requests']);
    expect(tiles(late)[0]).toBe('8 | Dracula | –');
  });

  it('shows the failed state with a refresh button after 10 seconds, keeping older numbers', async () => {
    const bookOrbit = new FakeBookOrbit();
    const panel = createPanel(bookOrbit);
    await openPanel(panel);
    vi.advanceTimersByTime(TILES_CACHE_MS);
    vi.spyOn(bookOrbit, 'countBooks').mockReturnValue(new Promise(() => undefined));

    const command = fakeSlashCommand({ commandName: 'library' });
    const opened = panel.open(command.interaction);
    await vi.advanceTimersByTimeAsync(PANEL_TIMEOUT_MS - 1);
    expect(command.replies).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await opened;

    const failed = command.replies[1];
    expect(tiles(failed)[0]).toBe('7 | Staff Handbook | –');
    expect(status(failed)).toContain('Could not fetch BookOrbit. Retry with 🔄.');
    expect(enabled(failed)).toEqual(['🔄']);
    expect(select(failed)?.disabled).toBe(true);
    expect(select(failed)?.options?.map((o) => o.label)).toEqual(['Library: All libraries']);
    expect(lines.some((l) => l.msg === 'BookOrbit did not answer for the panel in time')).toBe(true);
  });

  it('shows "–" for the tiles that were never cached when the first load fails', async () => {
    const bookOrbit = new FakeBookOrbit();
    bookOrbit.failNext('countBooks', new BookOrbitHttpError(500, 'POST', '/books/query'));
    const open = await openPanel(createPanel(bookOrbit));

    const failed = open.replies[1];
    expect(tiles(failed)).toEqual(['– | – | –', 'books | newest book | your requests']);
    expect(enabled(failed)).toEqual(['🔄']);
    expect(lines.some((l) => l.msg === 'could not load the panel from BookOrbit')).toBe(true);
  });

  it('refresh goes back to loading, then to the numbers, or back to failed if it fails again', async () => {
    const bookOrbit = new FakeBookOrbit();
    bookOrbit.failNext('countBooks', new Error('boom'));
    const panel = createPanel(bookOrbit);
    const open = await openPanel(panel);
    const refreshId = refresh(open.replies[1])?.custom_id ?? '';
    expect(refreshId).toBe('panel:refresh:all');

    const again = fakeButton({ customId: refreshId });
    await panel.handle(again.interaction, decodeCustomId(refreshId) ?? { area: '', action: '', args: [] });
    expect(again.replies.map((r) => r.kind)).toEqual(['update', 'editReply']);
    expect(status(again.replies[0])).toBe('Waiting for BookOrbit to respond…');
    expect(tiles(again.replies[1])[0]).toBe('7 | Staff Handbook | –');

    bookOrbit.failNext('countBooks', new Error('boom'));
    vi.advanceTimersByTime(TILES_CACHE_MS);
    const failing = fakeButton({ customId: refreshId });
    await panel.handle(failing.interaction, { area: 'panel', action: 'refresh', args: ['all'] });
    expect(enabled(failing.replies[1])).toEqual(['🔄']);
  });

  it('shares one fetch between members opening the panel at the same time', async () => {
    const bookOrbit = new FakeBookOrbit();
    const panel = createPanel(bookOrbit);
    await Promise.all([openPanel(panel), openPanel(panel)]);
    expect(bookOrbit.calls.filter((c) => c === 'countBooks')).toHaveLength(1);
  });
});

interface SlowRefetch {
  panel: ReturnType<typeof createPanel>;
  command: ReturnType<typeof fakeSlashCommand>;
  opened: Promise<void>;
  commandId: string;
  answer: () => void;
}

describe('a refetch that answers after a newer click on the same panel', () => {
  /** A panel opened with old numbers, its refetch held back until `answer` is called. */
  async function openWithSlowRefetch(): Promise<SlowRefetch> {
    const bookOrbit = new FakeBookOrbit();
    const panel = createPanel(bookOrbit);
    await openPanel(panel);
    vi.advanceTimersByTime(TILES_CACHE_MS);
    let answer: (total: number) => void = () => undefined;
    vi.spyOn(bookOrbit, 'countBooks').mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const command = fakeSlashCommand({ commandName: 'library' });
    const opened = panel.open(command.interaction);
    await vi.advanceTimersByTimeAsync(0);
    return {
      panel,
      command,
      opened,
      commandId: command.interaction.id,
      answer: () => {
        answer(7);
      },
    };
  }

  it('leaves the screen the member opened meanwhile', async () => {
    const { panel, command, opened, commandId, answer } = await openWithSlowRefetch();
    const click = fakeButton({ customId: 'panel:search:all', commandId });
    await panel.handle(click.interaction, { area: 'panel', action: 'search', args: ['all'] });
    answer();
    await opened;
    expect(command.replies.map((r) => r.kind)).toEqual(['reply']);
  });

  it('keeps the library picked meanwhile', async () => {
    const { panel, command, opened, commandId, answer } = await openWithSlowRefetch();
    const pick = fakeSelect({ customId: 'panel:library', values: ['2'], commandId });
    const picked = panel.handle(pick.interaction, { area: 'panel', action: 'library', args: [] });
    await vi.advanceTimersByTimeAsync(0);
    answer();
    await Promise.all([opened, picked]);
    expect(command.replies.map((r) => r.kind)).toEqual(['reply']);
    expect(control(pick.replies[1], 'Search').custom_id).toBe('panel:search:2');
  });

  it("still edits when the newer click is on the member's other panel", async () => {
    const { panel, command, opened, answer } = await openWithSlowRefetch();
    const click = fakeButton({ customId: 'panel:search:all' });
    await panel.handle(click.interaction, { area: 'panel', action: 'search', args: ['all'] });
    answer();
    await opened;
    expect(command.replies.map((r) => r.kind)).toEqual(['reply', 'editReply']);
  });
});

describe('libraries', () => {
  it('shows the one library in a disabled select, with no status line', async () => {
    const bookOrbit = new FakeBookOrbit();
    bookOrbit.users.find((u) => u.id === SAMPLE.botId)?.libraryAccess.pop();
    const open = await openPanel(createPanel(bookOrbit));
    const done = open.replies[1];
    expect(select(done)).toMatchObject({
      disabled: true,
      options: [{ label: 'Library: Public Domain', value: '1', default: true }],
    });
    expect(status(done)).toBe('');
    expect(tiles(done)[0]).toBe('6 | Moby Dick; Or, The Whale | –');
    expect(enabled(done)).toEqual(['Search', 'Recently added', 'My requests']);
  });

  it('says so and disables Search and Recently added when there are none', async () => {
    const bookOrbit = new FakeBookOrbit();
    bookOrbit.users.find((u) => u.id === SAMPLE.botId)?.libraryAccess.splice(0);
    const open = await openPanel(createPanel(bookOrbit));
    const done = open.replies[1];
    expect(select(done)).toBeUndefined();
    expect(status(done)).toContain('No libraries available.');
    expect(tiles(done)).toEqual(['0 | – | –', 'books | newest book | no requests made']);
    expect(enabled(done)).toEqual(['My requests']);
  });

  it('offers at most 24 libraries and logs a warning when there are more', async () => {
    const bookOrbit = new FakeBookOrbit();
    const bot = bookOrbit.users.find((u) => u.id === SAMPLE.botId);
    for (let id = 10; id < 40; id++) {
      bookOrbit.libraries.push({ id, name: `Library ${id}` });
      bot?.libraryAccess.push({ libraryId: id, accessLevel: 'viewer' });
    }
    const open = await openPanel(createPanel(bookOrbit));
    expect(select(open.replies[1])?.options).toHaveLength(25);
    expect(lines.filter((l) => l.msg === 'too many libraries for the select')).toEqual([
      expect.objectContaining({ level: 40, libraries: 32, shown: 24 }),
    ]);
  });

  it('carries the picked library in the buttons, without storing it', async () => {
    const bookOrbit = new FakeBookOrbit();
    const panel = createPanel(bookOrbit);
    await openPanel(panel);

    const pick = fakeSelect({ customId: 'panel:library', values: ['2'] });
    await panel.handle(pick.interaction, { area: 'panel', action: 'library', args: [] });
    expect(pick.replies.map((r) => r.kind)).toEqual(['update']);
    const picked = pick.replies[0];
    expect(
      select(picked)
        ?.options?.filter((o) => o.default === true)
        .map((o) => o.value),
    ).toEqual(['2']);
    expect(view(picked).components.flatMap((c) => (c.custom_id === undefined ? [] : [c.custom_id]))).toEqual([
      'panel:library',
      'panel:search:2',
      'panel:recent:2',
      'panel:requests:2',
    ]);
    // The tiles still cover all libraries.
    expect(tiles(picked)[0]).toBe('7 | Staff Handbook | –');

    // A new /library starts over.
    const reopened = await openPanel(panel);
    expect(control(reopened.replies[0], 'Search').custom_id).toBe('panel:search:all');
  });

  it('falls back to all libraries when the picked one is gone', async () => {
    const bookOrbit = new FakeBookOrbit();
    const panel = createPanel(bookOrbit);
    await openPanel(panel);
    const click = fakeButton({ customId: 'panel:home:99' });
    await panel.handle(click.interaction, { area: 'panel', action: 'home', args: ['99'] });
    expect(control(click.replies[0], 'Search').custom_id).toBe('panel:search:all');
  });
});

describe('buttons', () => {
  it.each([
    ['search', 'Search'],
    ['recent', 'Recently added'],
    ['requests', 'My requests'],
  ])(
    '%s replaces the panel with a coming-soon screen and a Back button that keeps the library',
    async (action, title) => {
      const panel = createPanel(new FakeBookOrbit());
      const click = fakeButton({ customId: `panel:${action}:2` });
      await panel.handle(click.interaction, { area: 'panel', action, args: ['2'] });

      expect(click.replies.map((r) => r.kind)).toEqual(['update']);
      const screen = view(click.replies[0]);
      expect(screen.texts).toEqual([`## ${title}\nComing soon.`]);
      expect(screen.components).toEqual([
        expect.objectContaining({ label: '‹ Back to panel', custom_id: 'panel:home:2' }),
      ]);
    },
  );

  it('Back brings the panel back in the same message', async () => {
    const panel = createPanel(new FakeBookOrbit());
    const click = fakeButton({ customId: 'panel:home:2' });
    await panel.handle(click.interaction, { area: 'panel', action: 'home', args: ['2'] });
    expect(click.replies.map((r) => r.kind)).toEqual(['update', 'editReply']);
    expect(view(click.replies[1]).texts[0]).toContain('## BookOrbit library');
  });

  it('treats a customId it cannot read as an expired panel', async () => {
    const panel = createPanel(new FakeBookOrbit());
    for (const [action, args] of [
      ['search', ['nope']],
      ['search', []],
      ['unknown', ['all']],
    ] as const) {
      const click = fakeButton({ customId: `panel:${action}` });
      await expect(
        panel.handle(click.interaction, { area: 'panel', action, args: [...args] }),
      ).rejects.toThrow(UserFacingError);
      expect(click.replies).toEqual([]);
    }
    const pick = fakeSelect({ customId: 'panel:library', values: ['nope'] });
    await expect(
      panel.handle(pick.interaction, { area: 'panel', action: 'library', args: [] }),
    ).rejects.toThrow(UserFacingError);
  });
});
