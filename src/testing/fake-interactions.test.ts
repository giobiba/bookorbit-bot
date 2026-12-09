import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { describe, expect, it } from 'vitest';

import {
  FAKE_ADMIN,
  FAKE_GUILD_ID,
  FAKE_MEMBER,
  fakeButton,
  fakeModalSubmit,
  fakeSelect,
  fakeSlashCommand,
} from './fake-interactions.js';

describe('fake interactions', () => {
  it('record replies as Discord JSON, builders included', async () => {
    const { interaction, replies } = fakeSlashCommand({ commandName: 'library' });
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId('panel:search').setLabel('Search').setStyle(ButtonStyle.Primary),
    );
    await interaction.reply({ content: 'Your library', components: [row], flags: MessageFlags.Ephemeral });
    await interaction.followUp('Done');

    expect(replies).toMatchObject([
      {
        kind: 'reply',
        payload: {
          content: 'Your library',
          flags: MessageFlags.Ephemeral,
          components: [{ components: [{ custom_id: 'panel:search', label: 'Search' }] }],
        },
      },
      { kind: 'followUp', payload: { content: 'Done' } },
    ]);
  });

  it('refuse a second reply, like Discord', async () => {
    const { interaction } = fakeButton({ customId: 'panel:search' });
    await interaction.deferUpdate();
    await expect(interaction.update({ content: 'x' })).rejects.toThrow(/already replied/);
    await interaction.editReply({ content: 'x' });
    expect(interaction.replied).toBe(true);
  });

  it('refuse edits and follow-ups after a modal, which creates no message', async () => {
    const { interaction, replies } = fakeButton({ customId: 'panel:search' });
    const input = new TextInputBuilder().setCustomId('query').setStyle(TextInputStyle.Short);
    const modal = new ModalBuilder()
      .setCustomId('search:form')
      .setTitle('Search')
      .addLabelComponents(new LabelBuilder().setLabel('Title').setTextInputComponent(input));
    await interaction.showModal(modal);
    expect(interaction.replied).toBe(true);
    await expect(interaction.editReply('x')).rejects.toThrow(/answered with a modal/);
    await expect(interaction.followUp('x')).rejects.toThrow(/answered with a modal/);
    await expect(interaction.reply('x')).rejects.toThrow(/already replied/);
    expect(replies).toHaveLength(1);
  });

  it('leave the interaction unanswered when a payload cannot be sent', async () => {
    const { interaction, replies } = fakeSlashCommand({ commandName: 'library' });
    await expect(interaction.reply({ content: 'x', nonce: 1n } as never)).rejects.toThrow();
    expect(interaction.replied).toBe(false);
    await interaction.reply('ok');
    expect(replies).toEqual([{ kind: 'reply', payload: { content: 'ok' } }]);
  });

  it('refuse an edit after the reply was deleted, but allow a follow-up', async () => {
    const { interaction } = fakeSlashCommand({ commandName: 'library' });
    await interaction.deferReply();
    await interaction.deleteReply();
    expect(interaction.replied).toBe(false);
    await expect(interaction.editReply('x')).rejects.toThrow(/Unknown Message/);
    await interaction.followUp('still here');
  });

  it('refuse an edit before any reply', async () => {
    const { interaction } = fakeSlashCommand({ commandName: 'library' });
    await expect(interaction.editReply('x')).rejects.toThrow(/not replied to yet/);
  });

  it('record a modal as its JSON, checked by discord.js like the real thing', async () => {
    const { interaction, replies } = fakeButton({ customId: 'panel:search' });
    const input = new TextInputBuilder().setCustomId('query').setStyle(TextInputStyle.Short);
    const modal = new ModalBuilder()
      .setCustomId('search:form')
      .setTitle('Search')
      .addLabelComponents(new LabelBuilder().setLabel('Title').setTextInputComponent(input));
    await interaction.showModal(modal);
    expect(replies).toMatchObject([
      { kind: 'showModal', payload: { custom_id: 'search:form', title: 'Search' } },
    ]);
  });

  it('carry who, where and what', () => {
    const select = fakeSelect({ customId: 'panel:library', values: ['1'], user: FAKE_ADMIN });
    expect(select.interaction.user.id).toBe(FAKE_ADMIN.id);
    expect(select.interaction.guildId).toBe(FAKE_GUILD_ID);
    expect(select.interaction.values).toEqual(['1']);
    expect(select.interaction.isStringSelectMenu()).toBe(true);
    expect(select.interaction.isButton()).toBe(false);

    const dm = fakeButton({ customId: 'x', guildId: null });
    expect(dm.interaction.inGuild()).toBe(false);
    expect(dm.interaction.user.id).toBe(FAKE_MEMBER.id);
  });

  it('read slash command options and form fields', () => {
    const command = fakeSlashCommand({ commandName: 'library', options: { query: 'moby', page: 2 } });
    expect(command.interaction.options.getString('query')).toBe('moby');
    expect(command.interaction.options.getInteger('page')).toBe(2);
    expect(command.interaction.options.getString('missing')).toBeNull();
    expect(() => command.interaction.options.getString('missing', true)).toThrow(/Missing/);
    const fraction = fakeSlashCommand({ commandName: 'library', options: { page: 2.5 } });
    expect(() => fraction.interaction.options.getInteger('page')).toThrow(/not an integer/);
    expect(fraction.interaction.options.getNumber('page')).toBe(2.5);

    const form = fakeModalSubmit({ customId: 'search:form', fields: { query: 'whale' } });
    expect(form.interaction.fields.getTextInputValue('query')).toBe('whale');
    expect(() => form.interaction.fields.getTextInputValue('other')).toThrow(/No text input/);
  });
});
