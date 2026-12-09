import type { Interaction } from 'discord.js';
import { MessageFlags } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';

import { ReadOnlyModeError } from '../bookorbit/safety.js';
import { UserFacingError } from '../shared/user-errors.js';
import { FAKE_GUILD_ID, FAKE_MEMBER, fakeButton, fakeSlashCommand } from '../testing/fake-interactions.js';
import type { LogLine } from '../testing/log-capture.js';
import { allowPatternMasking, captureLogs } from '../testing/log-capture.js';
import { describeAction, runInteraction } from './router.js';

let lines: LogLine[] = [];

beforeEach(() => {
  lines = captureLogs();
});

describe('describeAction', () => {
  it('names commands and the area and action of a customId, without its arguments', () => {
    expect(describeAction(fakeSlashCommand({ commandName: 'library' }).interaction)).toBe('/library');
    expect(describeAction(fakeButton({ customId: 'panel:browse:2:secret' }).interaction)).toBe(
      'panel:browse',
    );
  });
});

describe('runInteraction', () => {
  it('logs one labelled line when the handler succeeds', async () => {
    const click = fakeButton({ customId: 'panel:browse:2' });
    await runInteraction(click.interaction, () => Promise.resolve());
    expect(lines).toEqual([
      expect.objectContaining({
        level: 30,
        msg: 'interaction done',
        ok: true,
        ms: expect.any(Number) as number,
        action: 'panel:browse',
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
    const click = fakeButton({ customId: 'panel:browse' });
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
    const click = fakeButton({ customId: 'panel:browse' });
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
    const click = fakeButton({ customId: 'panel:browse' });
    await click.interaction.reply('first');
    // A fake that rejects followUp, as Discord does once the interaction token has expired.
    Object.assign(click.interaction, { followUp: () => Promise.reject(new Error('Unknown interaction')) });
    await expect(
      runInteraction(click.interaction, () => Promise.reject(new Error('boom'))),
    ).resolves.toBeUndefined();
    expect(lines.map((l) => l.msg)).toEqual(['interaction failed', 'could not send the error reply']);
  });
});
