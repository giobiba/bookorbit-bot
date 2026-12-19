import { PermissionFlagsBits } from 'discord.js';

/** What the bot posts and shares: replies, book cards (embeds) and cover images. Nothing else. */
const PERMISSIONS =
  PermissionFlagsBits.SendMessages | PermissionFlagsBits.EmbedLinks | PermissionFlagsBits.AttachFiles;

/** The link a Discord server admin opens to add the bot, with slash commands and only the permissions it uses. */
export function inviteUrl(clientId: string): string {
  const url = new URL('https://discord.com/oauth2/authorize');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('scope', 'bot applications.commands');
  url.searchParams.set('permissions', PERMISSIONS.toString());
  return url.toString();
}
