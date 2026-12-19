import { PermissionFlagsBits } from 'discord.js';
import { expect, it } from 'vitest';

import { inviteUrl } from './invite-url.js';

it('invites the application as a bot with slash commands and only the permissions it uses', () => {
  const url = new URL(inviteUrl('123456789012345678'));

  expect(url.origin + url.pathname).toBe('https://discord.com/oauth2/authorize');
  expect(url.searchParams.get('client_id')).toBe('123456789012345678');
  expect(url.searchParams.get('scope')?.split(' ').sort()).toEqual(['applications.commands', 'bot']);
  expect(BigInt(url.searchParams.get('permissions') ?? '-1')).toBe(
    PermissionFlagsBits.SendMessages | PermissionFlagsBits.EmbedLinks | PermissionFlagsBits.AttachFiles,
  );
});
