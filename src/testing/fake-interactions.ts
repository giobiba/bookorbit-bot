// Fake Discord interactions for feature tests: a member's slash command, button click, select pick or
// form submit, without Discord. Each builder returns the interaction to hand to the bot's handler and
// a transcript of everything the bot sent back:
//
//   const click = fakeButton({ customId: 'panel:search' });
//   await handleInteraction(click.interaction);
//   expect(click.replies).toMatchObject([{ kind: 'showModal', payload: { custom_id: 'search:form' } }]);
//
// The fakes hold only what our handlers use. When a handler needs another member, add it here.
// Like Discord and discord.js, they refuse a second reply, a modal after a reply, any edit or follow-up
// after a modal, and an edit after the reply was deleted; `replied` and `deferred` change as in
// discord.js. Replies resolve to undefined, not a Message: a handler that uses the returned message
// needs that added here first.
import type {
  ButtonInteraction,
  ChatInputCommandInteraction,
  ModalSubmitInteraction,
  StringSelectMenuInteraction,
} from 'discord.js';

export const REPLY_KINDS = [
  'reply',
  'deferReply',
  'editReply',
  'deleteReply',
  'followUp',
  'update',
  'deferUpdate',
  'showModal',
] as const;
export type ReplyKind = (typeof REPLY_KINDS)[number];

/** One thing the bot sent. Builders are turned into Discord's JSON, so fields are snake_case. */
export interface RecordedReply {
  kind: ReplyKind;
  payload: Record<string, unknown>;
}

export interface FakeDiscordUser {
  id: string;
  username: string;
}

export const FAKE_MEMBER: FakeDiscordUser = { id: '100000000000000002', username: 'member' };
export const FAKE_ADMIN: FakeDiscordUser = { id: '100000000000000001', username: 'admin' };
export const FAKE_GUILD_ID = '200000000000000001';

interface BaseOptions {
  user?: FakeDiscordUser;
  /** The server the interaction comes from; `null` for a DM. */
  guildId?: string | null;
}

export interface Fake<T> {
  /** Typed as the real discord.js interaction, ready for a handler. */
  interaction: T;
  replies: RecordedReply[];
}

type Area = 'command' | 'button' | 'select' | 'modal';

let nextInteractionId = 1;

function fakeInteraction(
  area: Area,
  options: BaseOptions,
  extra: Record<string, unknown>,
): {
  base: Record<string, unknown>;
  replies: RecordedReply[];
} {
  const replies: RecordedReply[] = [];
  // modalShown: a modal is a response but creates no message, so nothing can be edited or followed up.
  // deleted: the reply message is gone, so it can't be edited.
  const state = { replied: false, deferred: false, modalShown: false, deleted: false };
  const first = (kind: ReplyKind, arg: unknown, deferred = false): Promise<void> => {
    if (state.replied || state.deferred || state.modalShown) {
      return Promise.reject(new Error(`Interaction already replied to (${kind} after an earlier reply)`));
    }
    // Build the payload first, so a payload that can't be sent leaves the interaction unanswered.
    const payload = tryPayload(arg);
    if (payload instanceof Error) return Promise.reject(payload);
    // As in discord.js: a modal counts as replied too.
    state.modalShown = kind === 'showModal';
    state.replied = !deferred;
    state.deferred = deferred;
    replies.push({ kind, payload });
    return Promise.resolve();
  };
  const later = (kind: ReplyKind, arg: unknown): Promise<void> => {
    if (state.modalShown) {
      return Promise.reject(new Error(`Interaction answered with a modal (${kind} needs a message reply)`));
    }
    if (!state.replied && !state.deferred) {
      return Promise.reject(new Error(`Interaction not replied to yet (${kind} needs a reply first)`));
    }
    if (kind === 'editReply' && state.deleted) {
      return Promise.reject(
        new Error('Unknown Message: the reply was deleted (editReply after deleteReply)'),
      );
    }
    const payload = tryPayload(arg);
    if (payload instanceof Error) return Promise.reject(payload);
    // As in discord.js: only editReply marks the interaction replied; followUp and deleteReply don't.
    if (kind === 'editReply') state.replied = true;
    if (kind === 'deleteReply') state.deleted = true;
    replies.push({ kind, payload });
    return Promise.resolve();
  };
  const guildId = options.guildId === undefined ? FAKE_GUILD_ID : options.guildId;
  const isComponent = area === 'button' || area === 'select';
  const base: Record<string, unknown> = {
    id: String(nextInteractionId++),
    user: options.user ?? FAKE_MEMBER,
    guildId,
    createdTimestamp: Date.now(),
    locale: 'en-US',
    get replied(): boolean {
      return state.replied;
    },
    get deferred(): boolean {
      return state.deferred;
    },
    inGuild: () => guildId !== null,
    isRepliable: () => true,
    isChatInputCommand: () => area === 'command',
    isButton: () => area === 'button',
    isStringSelectMenu: () => area === 'select',
    isModalSubmit: () => area === 'modal',
    isMessageComponent: () => isComponent,
    isAutocomplete: () => false,
    reply: (arg: unknown) => first('reply', arg),
    deferReply: (arg?: unknown) => first('deferReply', arg, true),
    editReply: (arg: unknown) => later('editReply', arg),
    deleteReply: () => later('deleteReply', undefined),
    followUp: (arg: unknown) => later('followUp', arg),
    ...(isComponent || area === 'modal'
      ? {
          update: (arg: unknown) => first('update', arg),
          deferUpdate: () => first('deferUpdate', undefined, true),
        }
      : {}),
    ...(area === 'modal' ? {} : { showModal: (arg: unknown) => first('showModal', arg) }),
    ...extra,
  };
  return { base, replies };
}

/** Turns what a handler passed (a string, options with builders, a ModalBuilder) into plain JSON. */
function toPayload(arg: unknown): Record<string, unknown> {
  if (arg === undefined) return {};
  if (typeof arg === 'string') return { content: arg };
  return JSON.parse(JSON.stringify(arg)) as Record<string, unknown>;
}

/** Like toPayload, but hands back the error instead of throwing, as discord.js rejects instead. */
function tryPayload(arg: unknown): Record<string, unknown> | Error {
  try {
    return toPayload(arg);
  } catch (err) {
    return err instanceof Error ? err : new Error(String(err));
  }
}

export interface SlashCommandOptions extends BaseOptions {
  commandName: string;
  subcommand?: string;
  /** Option values by name. */
  options?: Record<string, string | number | boolean>;
}

export function fakeSlashCommand(options: SlashCommandOptions): Fake<ChatInputCommandInteraction> {
  const values = options.options ?? {};
  const get = (
    name: string,
    type: 'string' | 'number' | 'boolean',
    required = false,
    integer = false,
  ): unknown => {
    if (!Object.hasOwn(values, name)) {
      if (required) throw new Error(`Missing required option "${name}"`);
      return null;
    }
    const value = values[name];
    if (typeof value !== type) throw new Error(`Option "${name}" is not a ${type}`);
    if (integer && !Number.isInteger(value)) throw new Error(`Option "${name}" is not an integer`);
    return value;
  };
  const { base, replies } = fakeInteraction('command', options, {
    commandName: options.commandName,
    options: {
      getSubcommand: (required = true): string | null => {
        if (options.subcommand === undefined && required) throw new Error('No subcommand');
        return options.subcommand ?? null;
      },
      getString: (name: string, required?: boolean) => get(name, 'string', required) as string | null,
      getInteger: (name: string, required?: boolean) => get(name, 'number', required, true) as number | null,
      getNumber: (name: string, required?: boolean) => get(name, 'number', required) as number | null,
      getBoolean: (name: string, required?: boolean) => get(name, 'boolean', required) as boolean | null,
    },
  });
  return { interaction: base as unknown as ChatInputCommandInteraction, replies };
}

export interface ComponentOptions extends BaseOptions {
  customId: string;
  /** The id of the slash command whose reply holds the clicked control; its own message when left out. */
  commandId?: string;
  /** The components on the message, as Discord's JSON; none when left out. */
  components?: object[];
}

/** What handlers read from the message a button or select sits on. */
function fakeMessage({ commandId, components = [] }: ComponentOptions): Record<string, unknown> {
  const id = `message-${commandId ?? String(nextInteractionId++)}`;
  return {
    id,
    interactionMetadata: commandId === undefined ? null : { id: commandId },
    components: components.map((c) => ({ toJSON: () => c })),
  };
}

export function fakeButton(options: ComponentOptions): Fake<ButtonInteraction> {
  const { base, replies } = fakeInteraction('button', options, {
    customId: options.customId,
    message: fakeMessage(options),
  });
  return { interaction: base as unknown as ButtonInteraction, replies };
}

export interface SelectOptions extends ComponentOptions {
  values: string[];
}

export function fakeSelect(options: SelectOptions): Fake<StringSelectMenuInteraction> {
  const { base, replies } = fakeInteraction('select', options, {
    customId: options.customId,
    values: options.values,
    message: fakeMessage(options),
  });
  return { interaction: base as unknown as StringSelectMenuInteraction, replies };
}

export interface ModalSubmitOptions extends ComponentOptions {
  /** Text input values by their customId. */
  fields: Record<string, string>;
}

export function fakeModalSubmit(options: ModalSubmitOptions): Fake<ModalSubmitInteraction> {
  const { base, replies } = fakeInteraction('modal', options, {
    customId: options.customId,
    message: fakeMessage(options),
    // Our forms are only opened from a button on a message.
    isFromMessage: () => true,
    fields: {
      getTextInputValue: (customId: string): string => {
        if (!Object.hasOwn(options.fields, customId)) {
          throw new Error(`No text input "${customId}" in modal ${options.customId}`);
        }
        return options.fields[customId];
      },
    },
  });
  return { interaction: base as unknown as ModalSubmitInteraction, replies };
}
