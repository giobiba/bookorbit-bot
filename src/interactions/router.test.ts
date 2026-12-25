import type { Interaction } from 'discord.js';
import { MessageFlags } from 'discord.js';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { ReadOnlyModeError } from '../bookorbit/safety.js';
import { UserFacingError } from '../shared/user-errors.js';
import {
  FAKE_GUILD_ID,
  FAKE_MEMBER,
  fakeButton,
  fakeModalSubmit,
  fakeSelect,
  fakeSlashCommand,
} from '../testing/fake-interactions.js';
import type { LogLine } from '../testing/log-capture.js';
import { allowPatternMasking, captureLogs } from '../testing/log-capture.js';
import { createInteractionHandler, describeAction, runInteraction } from './router.js';

let lines: LogLine[] = [];

beforeEach(() => {
  lines = captureLogs();
});

describe('describeAction', () => {
  it('names commands and the area and action of a customId, without its arguments', () => {
    expect(describeAction(fakeSlashCommand({ commandName: 'library' }).interaction)).toBe('/library');
    expect(describeAction(fakeButton({ customId: 'panel:search:2:secret' }).interaction)).toBe(
      'panel:search',
    );
  });
});

describe('runInteraction', () => {
  it('logs one labelled line when the handler succeeds', async () => {
    const click = fakeButton({ customId: 'panel:search:2' });
    await runInteraction(click.interaction, () => Promise.resolve());
    expect(lines).toEqual([
      expect.objectContaining({
        level: 30,
        msg: 'interaction done',
        ok: true,
        ms: expect.any(Number) as number,
        action: 'panel:search',
        userId: FAKE_MEMBER.id,
        guildId: FAKE_GUILD_ID,
        interactionId: click.interaction.id,
      }),
    ]);
  });

  it('labels lines written deeper in the handler', async () => {
    const click = fakeButton({ customId: 'panel:search' });
    const { logger } = await import('../shared/logger.js');
    await runInteraction(click.interaction, async () => {
      await Promise.resolve();
      logger.debug('ignored at info');
      logger.info({ bookId: 3 }, 'book fetched');
    });
    expect(lines[0]).toMatchObject({ msg: 'book fetched', action: 'panel:search', userId: FAKE_MEMBER.id });
  });

  it('replies privately with the code and a ref for an expected failure, and logs a warning', async () => {
    const click = fakeButton({ customId: 'panel:search' });
    await runInteraction(click.interaction, () => Promise.reject(new UserFacingError('NOT-LINKED')));
    const log = lines[0] as { level: number; code: string; ref: string };
    expect(log).toMatchObject({ level: 40, msg: 'interaction refused', ok: false, code: 'NOT-LINKED' });
    expect(click.replies).toEqual([
      {
        kind: 'reply',
        payload: {
          content: `Link your BookOrbit account first.\nCode \`NOT-LINKED\` · ref \`${log.ref}\``,
          flags: MessageFlags.Ephemeral,
        },
      },
    ]);
  });

  it('never shows an unexpected error to the member, only INTERNAL and a ref', async () => {
    // The error text holds an email on purpose, to check it is masked in the log.
    allowPatternMasking();
    const click = fakeButton({ customId: 'panel:search' });
    await runInteraction(click.interaction, () =>
      Promise.reject(new Error('SQLITE_CORRUPT at /data/bot.db for a@example.com')),
    );
    const log = lines[0] as { level: number; ref: string; err: { message: string } };
    expect(log).toMatchObject({ level: 50, msg: 'interaction failed', code: 'INTERNAL' });
    expect(log.err.message).toContain('SQLITE_CORRUPT');
    expect(log.err.message).not.toContain('a@example.com');
    const content = String(click.replies[0].payload.content);
    expect(content).not.toContain('SQLITE');
    expect(content).toContain(`Code \`INTERNAL\` · ref \`${log.ref}\``);
  });

  it('logs expected refusals such as read-only mode as warnings', async () => {
    const click = fakeButton({ customId: 'panel:remove' });
    await runInteraction(click.interaction, () =>
      Promise.reject(new ReadOnlyModeError('DELETE', 'http://localhost:3100/api/v1/books/5')),
    );
    expect(lines[0]).toMatchObject({ level: 40, msg: 'interaction refused', code: 'READ-ONLY' });
  });

  it('answers a failed autocomplete with an empty list', async () => {
    const responses: unknown[] = [];
    const autocomplete = {
      id: '9',
      user: FAKE_MEMBER,
      guildId: FAKE_GUILD_ID,
      commandName: 'library',
      responded: false,
      isChatInputCommand: () => false,
      isAutocomplete: () => true,
      isRepliable: () => false,
      respond: (choices: unknown) => {
        responses.push(choices);
        return Promise.resolve();
      },
    } as unknown as Interaction;
    await runInteraction(autocomplete, () => Promise.reject(new Error('boom')));
    expect(responses).toEqual([[]]);
    expect(lines[0]).toMatchObject({ msg: 'interaction failed', action: '/library' });
  });

  it('follows up when the handler already replied or deferred', async () => {
    const command = fakeSlashCommand({ commandName: 'library' });
    await runInteraction(command.interaction, async (i) => {
      if (i.isRepliable()) await i.deferReply({ flags: MessageFlags.Ephemeral });
      throw new TypeError('fetch failed');
    });
    expect(command.replies.map((r) => r.kind)).toEqual(['deferReply', 'followUp']);
    expect(String(command.replies[1].payload.content)).toContain('`BO-DOWN`');
  });

  it('logs, and does not throw, when the error reply itself fails', async () => {
    const click = fakeButton({ customId: 'panel:search' });
    await click.interaction.reply('first');
    // A fake that rejects followUp, as Discord does once the interaction token has expired.
    Object.assign(click.interaction, { followUp: () => Promise.reject(new Error('Unknown interaction')) });
    await expect(
      runInteraction(click.interaction, () => Promise.reject(new Error('boom'))),
    ).resolves.toBeUndefined();
    expect(lines.map((l) => l.msg)).toEqual(['interaction failed', 'could not send the error reply']);
  });
});

describe('createInteractionHandler', () => {
  function setup(): { open: Mock; handlePanel: Mock; handle: (i: Interaction) => Promise<void> } {
    const open = vi.fn().mockResolvedValue(undefined);
    const handlePanel = vi.fn().mockResolvedValue(undefined);
    return {
      open,
      handlePanel,
      handle: createInteractionHandler({ panel: { open, handle: handlePanel, submit: vi.fn() } }),
    };
  }

  it('sends /library to the panel', async () => {
    const { open, handle } = setup();
    const command = fakeSlashCommand({ commandName: 'library' });
    await handle(command.interaction);
    expect(open).toHaveBeenCalledExactlyOnceWith(command.interaction);
  });

  it('sends panel buttons and selects to the panel with the decoded customId', async () => {
    const { handlePanel, handle } = setup();
    const click = fakeButton({ customId: 'panel:search:2' });
    const pick = fakeSelect({ customId: 'panel:library', values: ['2'] });
    await handle(click.interaction);
    await handle(pick.interaction);
    expect(handlePanel).toHaveBeenNthCalledWith(1, click.interaction, {
      area: 'panel',
      action: 'search',
      args: ['2'],
    });
    expect(handlePanel).toHaveBeenNthCalledWith(2, pick.interaction, {
      area: 'panel',
      action: 'library',
      args: [],
    });
  });

  it('tells the member the panel expired for a customId that is not ours or has no handler yet', async () => {
    const { handlePanel, handle } = setup();
    for (const customId of ['garbage', 'unknown:thing:1']) {
      const click = fakeButton({ customId });
      await handle(click.interaction);
      expect(String(click.replies[0].payload.content)).toContain('`EXPIRED`');
    }
    expect(handlePanel).not.toHaveBeenCalled();
  });

  it('tells the member the panel expired for an unknown command', async () => {
    const { handle } = setup();
    const command = fakeSlashCommand({ commandName: 'gone' });
    await handle(command.interaction);
    expect(String(command.replies[0].payload.content)).toContain('`EXPIRED`');
  });

  it('answers a form with an error until forms are built (#18)', async () => {
    const { handle } = setup();
    const submit = fakeModalSubmit({ customId: 'search:form', fields: {} });
    await handle(submit.interaction);
    expect(String(submit.replies[0].payload.content)).toContain('`INTERNAL`');
  });
});
