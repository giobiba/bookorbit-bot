import jpeg from 'jpeg-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BookOrbitHttpError } from '../bookorbit/errors.js';
import { decodeCustomId } from '../interactions/custom-id.js';
import { createInteractionHandler } from '../interactions/router.js';
import { UserFacingError } from '../shared/user-errors.js';
import { FakeBookOrbit } from '../testing/fake-bookorbit.js';
import type { RecordedReply } from '../testing/fake-interactions.js';
import { fakeButton, fakeModalSubmit, fakeSelect } from '../testing/fake-interactions.js';
import { captureLogs } from '../testing/log-capture.js';
import { SAMPLE } from '../testing/sample-data.js';
import { createPanel, type Panel } from './panel.js';

interface Control {
  custom_id: string;
  label?: string;
  disabled?: boolean;
  options?: { label: string; value: string }[];
}

interface Node {
  content?: string;
  components?: (Node & Control)[];
  accessory?: { media: { url: string } };
}

interface Payload {
  components: { components: Node[] }[];
  files?: { name: string }[];
}

function payload(reply: RecordedReply): Payload {
  return reply.payload as unknown as Payload;
}

function nodes(reply: RecordedReply): Node[] {
  return payload(reply).components[0].components;
}

/** Every text in the message, in order. */
function texts(reply: RecordedReply): string[] {
  const walk = (node: Node): string[] => [
    ...(node.content === undefined ? [] : [node.content]),
    ...(node.components ?? []).flatMap(walk),
  ];
  return nodes(reply).flatMap(walk);
}

function controls(reply: RecordedReply): Control[] {
  return nodes(reply)
    .filter((n) => n.accessory === undefined)
    .flatMap((n) => n.components ?? []);
}

function control(reply: RecordedReply, label: string): Control {
  const found = controls(reply).find((c) => c.label === label);
  if (found === undefined) throw new Error(`No "${label}" in the message`);
  return found;
}

/** The titles listed on the page. */
function titles(reply: RecordedReply): string[] {
  return texts(reply).flatMap((t) => /^(?!\*\*)(.*)\n-# /.exec(t)?.slice(1) ?? []);
}

interface Member {
  click(customId: string): Promise<RecordedReply>;
  search(customId: string, term: string): Promise<RecordedReply>;
}

/** One member's panel message, clicked the way Discord would. */
function session(bookOrbit = new FakeBookOrbit(), panel: Panel = createPanel(bookOrbit)): Member {
  const commandId = 'command-1';
  return {
    async click(customId: string): Promise<RecordedReply> {
      const click = fakeButton({ customId, commandId });
      const id = decodeCustomId(customId);
      if (id === undefined) throw new Error(`Bad customId ${customId}`);
      await panel.handle(click.interaction, id);
      return click.replies[click.replies.length - 1];
    },
    async search(customId: string, term: string): Promise<RecordedReply> {
      const submit = fakeModalSubmit({ customId, commandId, fields: { term } });
      const id = decodeCustomId(customId);
      if (id === undefined) throw new Error(`Bad customId ${customId}`);
      await panel.submit(submit.interaction, id);
      return submit.replies[submit.replies.length - 1];
    },
  };
}

beforeEach(() => {
  captureLogs();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-20T12:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

const COVER = jpeg.encode({ width: 2, height: 3, data: Buffer.alloc(24, 0xff) }, 90).data;

/** The sample library with Moby Dick added yesterday and Frankenstein ten days ago. */
function datedBookOrbit(): FakeBookOrbit {
  const bookOrbit = new FakeBookOrbit();
  bookOrbit.addedAt.set(SAMPLE.mobyDickId, '2026-12-19T12:00:00Z');
  bookOrbit.addedAt.set(SAMPLE.frankensteinId, '2026-12-10T12:00:00Z');
  bookOrbit.addedAt.set(SAMPLE.staffHandbookId, '2025-01-01T00:00:00Z');
  return bookOrbit;
}

describe('the list', () => {
  it('opens from Search with all books, newest first, five to a page', async () => {
    const list = await session(datedBookOrbit()).click('panel:search:all');

    expect(list.kind).toBe('editReply');
    expect(titles(list)).toHaveLength(5);
    expect(titles(list).slice(0, 2)).toEqual(['Moby Dick; Or, The Whale', 'Frankenstein']);
    expect(texts(list).join('\n')).toContain('**All libraries**\n-# 7 books · newest first');
    expect(control(list, '‹ Prev').disabled).toBe(true);
    expect(control(list, '1 / 2').disabled).toBe(true);
    expect(control(list, '‹ Back to panel').custom_id).toBe('panel:home:all');
    expect(() => control(list, '✕ Clear')).toThrow();
  });

  it.each([
    ['# one', '\\# one'],
    ['- two', '\\- two'],
    ['1984. A year', '1984\\. A year'],
  ])('shows the title %j as written, not as markdown', async (title, shown) => {
    const bookOrbit = datedBookOrbit();
    const moby = bookOrbit.books.find((b) => b.id === SAMPLE.mobyDickId);
    if (moby) moby.title = title;
    expect(titles(await session(bookOrbit).click('panel:search:all'))[0]).toBe(shown);
  });

  it('has no two controls with the same customId', async () => {
    const list = await session().click('panel:search:all');
    const ids = controls(list).map((c) => c.custom_id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('pages with Next and Prev', async () => {
    const member = session(datedBookOrbit());
    const first = await member.click('panel:search:all');
    const second = await member.click(control(first, 'Next ›').custom_id);
    expect(titles(second)).toHaveLength(2);
    expect(control(second, 'Next ›').disabled).toBe(true);
    const back = await member.click(control(second, '‹ Prev').custom_id);
    expect(titles(back)).toEqual(titles(first));
  });

  it('shows the last page when the books of a later one are gone', async () => {
    const bookOrbit = new FakeBookOrbit();
    const list = await session(bookOrbit).click('books:next:all:all:9:n');
    expect(control(list, '2 / 2').disabled).toBe(true);
    expect(titles(list)).toHaveLength(2);
  });

  it('keeps to the library picked on the panel, and names it', async () => {
    const bookOrbit = new FakeBookOrbit();
    const member = session(bookOrbit);
    await member.click('panel:home:2');
    await vi.runAllTimersAsync();
    const list = await member.click('panel:search:2');
    expect(titles(list)).toEqual(['Staff Handbook']);
    expect(texts(list).join('\n')).toContain('**Staff Only**');
  });

  it('shows covers as thumbnails, and lists a book without one', async () => {
    const bookOrbit = datedBookOrbit();
    bookOrbit.thumbnails.set(SAMPLE.mobyDickId, COVER);
    const list = await session(bookOrbit).click('panel:search:all');
    expect(payload(list).files?.map((f) => f.name)).toEqual(['cover-6.png']);
    expect(nodes(list).flatMap((n) => n.accessory?.media.url ?? [])).toEqual(['attachment://cover-6.png']);
    expect(titles(list)).toContain('Frankenstein');
  });

  it('still lists the books when a cover cannot be loaded', async () => {
    const bookOrbit = new FakeBookOrbit();
    bookOrbit.thumbnails.set(SAMPLE.mobyDickId, new Uint8Array([1]));
    bookOrbit.failNext('getThumbnail', new BookOrbitHttpError(500, 'GET', '/books/6/thumbnail', undefined));
    const list = await session(bookOrbit).click('books:next:all:all:0:n');
    expect(titles(list)).toHaveLength(5);
    expect(payload(list).files).toEqual([]);
  });

  it('limits Recently added to the last 30 days', async () => {
    const list = await session(datedBookOrbit()).click('panel:recent:all');
    expect(titles(list)).toEqual(['Moby Dick; Or, The Whale', 'Frankenstein']);
    expect(texts(list).join('\n')).toContain('**Recently added**\n-# 2 books · last 30 days');
  });

  it('says so when nothing was added recently, with no dropdown', async () => {
    const list = await session().click('panel:recent:all');
    expect(texts(list).join('\n')).toContain('No books added in the last 30 days.');
    expect(controls(list).some((c) => c.options !== undefined)).toBe(false);
  });
});

describe('searching', () => {
  it('opens a one-field form, then lists the matches with Clear', async () => {
    const member = session();
    const list = await member.click('panel:search:all');
    const form = await member.click(control(list, '🔍 Search').custom_id);
    expect(form.kind).toBe('showModal');

    const found = await member.search(form.payload.custom_id as string, ' melville ');
    expect(titles(found)).toEqual(['Moby Dick; Or, The Whale']);
    expect(control(found, '🔍 melville')).toBeDefined();
    expect(texts(found).join('\n')).toContain('Results for “melville”');

    const cleared = await member.click(control(found, '✕ Clear').custom_id);
    expect(titles(cleared)).toHaveLength(5);
  });

  it('keeps the term while paging and after the placeholder screens', async () => {
    const member = session();
    const found = await member.search('books:query:all:all:0:n', 'the');
    const filter = await member.click(control(found, 'Filter').custom_id);
    expect(texts(filter)).toEqual(['## Filter\nComing soon.']);
    const back = await member.click(control(filter, '‹ Back to list').custom_id);
    expect(titles(back)).toEqual(titles(found));
  });

  it('finds a book by its ISBN, with or without hyphens', async () => {
    const bookOrbit = new FakeBookOrbit();
    bookOrbit.details.set(SAMPLE.mobyDickId, { isbn: '9780142437247' });
    const found = await session(bookOrbit).search('books:query:all:all:0:n', '978-0142437247');
    expect(titles(found)).toEqual(['Moby Dick; Or, The Whale']);
  });

  it('searches only recent books from Recently added', async () => {
    const found = await session(datedBookOrbit()).search('books:query:recent:all:0:n', 'staff');
    expect(titles(found)).toEqual([]);
    expect(texts(found).join('\n')).toContain('No books match.');
  });

  it('shows everything again when the form is submitted empty', async () => {
    const list = await session().search('books:query:all:all:0:n', '  ');
    expect(titles(list)).toHaveLength(5);
  });

  it('expires a searched list whose term is no longer known, as after a restart', async () => {
    await expect(session().click('books:next:all:all:1:s')).rejects.toThrow(UserFacingError);
  });
});

describe('the dropdown', () => {
  it('opens a coming-soon screen for the book, with a way back', async () => {
    const bookOrbit = new FakeBookOrbit();
    const panel = createPanel(bookOrbit);
    const pick = fakeSelect({ customId: 'books:pick:all:all:0:n', values: ['1'] });
    await panel.handle(pick.interaction, { area: 'books', action: 'pick', args: ['all', 'all', '0', 'n'] });
    expect(texts(pick.replies[0])).toEqual(['## Book\nComing soon.']);
    expect(control(pick.replies[0], '‹ Back to list').custom_id).toBe('books:back:all:all:0:n');
  });
});

describe('through the router', () => {
  it('handles a list button and the search form', async () => {
    const handle = createInteractionHandler({ panel: createPanel(new FakeBookOrbit()) });
    const click = fakeButton({ customId: 'books:search:all:all:0:n' });
    await handle(click.interaction);
    expect(click.replies.map((r) => r.kind)).toEqual(['showModal']);

    const submit = fakeModalSubmit({ customId: 'books:query:all:all:0:n', fields: { term: 'dune' } });
    await handle(submit.interaction);
    expect(submit.replies.map((r) => r.kind)).toEqual(['deferUpdate', 'editReply']);
  });

  it('tells the member privately when BookOrbit fails', async () => {
    const bookOrbit = new FakeBookOrbit();
    bookOrbit.failNext('listBooks', new BookOrbitHttpError(503, 'POST', '/books/query', undefined));
    const handle = createInteractionHandler({ panel: createPanel(bookOrbit) });
    const click = fakeButton({ customId: 'panel:search:all' });
    await handle(click.interaction);
    expect(click.replies.map((r) => r.kind)).toEqual(['deferUpdate', 'followUp']);
  });
});

describe('while a list loads', () => {
  const thumbnail = { type: 11, media: { url: 'https://cdn.test/cover-6.jpg', proxy_url: 'https://x' } };
  const onScreen = [
    {
      type: 17,
      components: [
        { type: 9, components: [{ type: 10, content: 'Moby' }], accessory: thumbnail },
        { type: 1, components: [{ type: 3, custom_id: 'books:pick:all:all:0:n', options: [] }] },
        {
          type: 1,
          components: [
            { type: 2, style: 1, custom_id: 'panel:search:all' },
            { type: 2, style: 5, url: 'https://bookorbit.test' },
          ],
        },
      ],
    },
  ];

  async function search(bookOrbit: FakeBookOrbit): Promise<RecordedReply[]> {
    const click = fakeButton({ customId: 'panel:search:all', components: onScreen });
    const handle = createInteractionHandler({ panel: createPanel(bookOrbit) });
    await handle(click.interaction);
    return click.replies;
  }

  it('disables every button and dropdown until the new screen is there', async () => {
    const [locked, list] = await search(new FakeBookOrbit());

    expect(locked.kind).toBe('update');
    const [cover, select, buttons] = nodes(locked);
    expect(cover.accessory).toEqual({ type: 11, media: { url: 'https://cdn.test/cover-6.jpg' } });
    expect(select.components).toMatchObject([{ disabled: true }]);
    expect(buttons.components?.map((c) => c.disabled)).toEqual([true, undefined]);
    expect(list.kind).toBe('editReply');
    expect(titles(list)).toHaveLength(5);
  });

  it('unlocks the screen again when loading fails', async () => {
    const bookOrbit = new FakeBookOrbit();
    bookOrbit.failNext('listBooks', new BookOrbitHttpError(503, 'POST', '/books/query', undefined));
    const replies = await search(bookOrbit);

    expect(replies.map((r) => r.kind)).toEqual(['update', 'editReply', 'followUp']);
    const [cover, ...rest] = nodes(replies[1]);
    expect(cover.accessory).toEqual({ type: 11, media: { url: 'https://cdn.test/cover-6.jpg' } });
    expect(rest).toEqual(onScreen[0].components.slice(1));
  });
});

describe('an unused panel', () => {
  it('is deleted five minutes after the last click', async () => {
    const panel = createPanel(new FakeBookOrbit());
    const click = fakeButton({ customId: 'panel:search:all', commandId: 'c' });
    await panel.handle(click.interaction, { area: 'panel', action: 'search', args: ['all'] });
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(click.replies.map((r) => r.kind)).toEqual(['deferUpdate', 'editReply', 'deleteReply']);
  });
});

describe('a screen that cannot be shown', () => {
  it('unlocks the old one when Discord refuses the new one', async () => {
    const click = fakeButton({ customId: 'panel:search:all', components: [{ type: 17, components: [] }] });
    const edit = click.interaction.editReply.bind(click.interaction);
    const refused = vi.fn(edit).mockRejectedValueOnce(new Error('refused'));
    Object.assign(click.interaction, { editReply: refused });
    const panel = createPanel(new FakeBookOrbit());
    await expect(
      panel.handle(click.interaction, { area: 'panel', action: 'search', args: ['all'] }),
    ).rejects.toThrow('refused');
    expect(refused).toHaveBeenCalledTimes(2);
  });

  it('keeps paging the old search when a new one fails', async () => {
    const bookOrbit = new FakeBookOrbit();
    const member = session(bookOrbit);
    const found = await member.search('books:query:all:all:0:n', 'melville');
    bookOrbit.failNext('listBooks', new BookOrbitHttpError(503, 'POST', '/books/query', undefined));
    await expect(member.search('books:query:all:all:0:s', 'wells')).rejects.toThrow(BookOrbitHttpError);
    const again = await member.click(control(found, 'Filter').custom_id);
    const back = await member.click(control(again, '‹ Back to list').custom_id);
    expect(titles(back)).toEqual(['Moby Dick; Or, The Whale']);
  });
});

describe('button icons', () => {
  it('uses the uploaded icons in place of the text symbols', async () => {
    const icons = { search: '11', filter: '22', clear: '33' };
    const click = fakeButton({ customId: 'panel:search:all', components: [] });
    const panel = createPanel(new FakeBookOrbit(), { icons: () => icons });
    await panel.handle(click.interaction, { area: 'panel', action: 'search', args: ['all'] });
    const list = click.replies.at(-1);
    if (list === undefined) throw new Error('no reply');
    expect(control(list, 'Search')).toMatchObject({ emoji: { id: '11' } });
    expect(control(list, 'Filter')).toMatchObject({ emoji: { id: '22' } });
  });
});

describe('long text', () => {
  it('cuts a long search term so the list stays its usual width', async () => {
    const found = await session(new FakeBookOrbit()).search('books:query:all:all:0:n', 'a'.repeat(80));
    expect(control(found, `🔍 ${'a'.repeat(19)}…`)).toBeDefined();
    expect(JSON.stringify(found.payload)).toContain(`Results for “${'a'.repeat(29)}…”`);
    expect(JSON.stringify(found.payload)).not.toContain('a'.repeat(30));
  });
});

describe('an older click that fails', () => {
  it('leaves the newer screen alone', async () => {
    const bookOrbit = new FakeBookOrbit();
    let fail: (err: Error) => void = () => undefined;
    vi.spyOn(bookOrbit, 'listBooks').mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
    );
    const panel = createPanel(bookOrbit);
    const id = { area: 'panel', action: 'search', args: ['all'] };
    const older = fakeButton({
      customId: 'panel:search:all',
      components: [{ type: 17, components: [] }],
      commandId: 'c',
    });
    const newer = fakeButton({
      customId: 'panel:search:all',
      components: [{ type: 17, components: [] }],
      commandId: 'c',
    });
    const first = panel.handle(older.interaction, id);
    await panel.handle(newer.interaction, id);
    fail(new Error('timed out'));
    await expect(first).rejects.toThrow('timed out');
    // Only the lock: nothing puts the old screen back.
    expect(older.replies).toHaveLength(1);
  });
});
