# bookorbit-bot

[![CI](https://github.com/giobiba/bookorbit-bot/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/giobiba/bookorbit-bot/actions/workflows/ci.yml)

A Discord bot that lets the members of a Discord server search, request and suggest changes to books on a
BookOrbit server, from one private `/library` panel. Terms are defined in [GLOSSARY.md](GLOSSARY.md) and
hard-to-reverse decisions are in [docs/adr/](docs/adr/).

## Status

Early setup, in TypeScript with discord.js on Node 24 LTS. So far there is a throwaway dev BookOrbit to build
against (`dev/`), the safety switches for the real server (`src/bookorbit/safety.ts`), and the project skeleton.
Skeleton functions throw `NotImplementedError` naming the issue that will fill them in.
Coding conventions are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Roadmap

The planned order of the issues, read from their phase milestones and "blocked by" links. A workflow redraws
this graph whenever an issue in it changes.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/giobiba/bookorbit-bot/roadmap/roadmap-dark.svg">
  <img alt="Roadmap: the planned order of the issues, closed ones in green" src="https://raw.githubusercontent.com/giobiba/bookorbit-bot/roadmap/roadmap.svg">
</picture>

The same graph, with the open issues that have no phase yet, is in the pinned Roadmap issue (#41).

## Layout

```
src/
  index.ts         entry point
  commands/        slash commands (/library)
  interactions/    routing for buttons, selects and forms by customId ("panel:search:2")
  panel/           the /library panel: its screens, loading and caching
  config/          settings from the environment, checked at startup
  bookorbit/       BookOrbit API client and safety switches
  storage/         the bot's own SQLite data
  shared/          small helpers used everywhere
  testing/         fakes and helpers for tests (not built)
```

## Development

```powershell
npm install
npm run dev:reset   # fresh, seeded dev BookOrbit at http://localhost:3100, mail at http://localhost:8025
npm test                  # unit and feature tests (Vitest); test:watch, test:coverage
npm run test:integration  # against the dev BookOrbit only (see CONTRIBUTING.md)
npm run lint        # ESLint (typescript-eslint, with type-aware promise checks)
npm run format      # Prettier
npm run build       # compile to dist/
npm run dev         # run the bot from source with .env.dev, restarting on changes
```

See [dev/README.md](dev/README.md) for the dev server and [dev/DISCORD_DEV_BOT.md](dev/DISCORD_DEV_BOT.md)
for the separate Discord dev bot and the read-only and dry-run switches.

## Configuration

The bot runs in Docker and reads its settings from the container's environment; `.env.example` lists them
all with comments. At startup it checks every setting and, if any is wrong, prints all the problems and exits
with code 1 without starting. Secret values are never printed. Never commit real values.

| Setting                                      | Default                       | Meaning                                                                   |
| -------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------- |
| `DISCORD_BOT_TOKEN`, `DISCORD_CLIENT_ID`     | required                      | The Discord bot.                                                          |
| `DISCORD_GUILD_ID`                           | global commands               | Register slash commands on one server only.                               |
| `BOOKORBIT_URL`                              | required                      | Where the bot calls BookOrbit's API, such as `http://bookorbit-app:3000`. |
| `BOOKORBIT_PUBLIC_URL`                       | unset: no links               | Where members open BookOrbit in a browser.                                |
| `BOOKORBIT_API_KEY`                          | required                      | The bot account's API key.                                                |
| `BOOKORBIT_READ_ONLY`, `BOOKORBIT_DRY_RUN`   | `true`, `false`               | Safety switches, see `src/bookorbit/safety.ts`.                           |
| `SMTP_HOST`, `_PORT`, `_SECURE`, `_FROM`     | unset: no email linking       | Mail for link codes. Set one and all four are required.                   |
| `SMTP_USER`, `SMTP_PASSWORD`                 | no auth                       | Both or neither.                                                          |
| `UNDO_WINDOW`                                | `1h`                          | How long removals can be undone, `1m` to `7d`. Servers can set their own. |
| `DATABASE_PATH`                              | `./data/bookorbit-bot.sqlite` | The bot's SQLite file.                                                    |
| `LOG_LEVEL`, `LOG_PRETTY`, `LOG_HASH_SECRET` | see [Logs](#logs)             |                                                                           |

**Running it.** BookOrbit must be up first: the bot joins its `bookorbit_default` network and reaches it by
container name. Then, from a checkout with your `.env` filled in:

```sh
NODE_VERSION=$(cat .nvmrc) docker compose up -d --build
```

`NODE_VERSION` has no default, so the image always uses the Node version CI tests. The bot's data lives in the
`bookorbit-bot-data` volume, and compose always points `DATABASE_PATH` at it.

Some features depend on optional settings, and the bot logs which ones are off at startup:

- **Without `BOOKORBIT_PUBLIC_URL`**, the bot shows no links to BookOrbit. Leave it empty when BookOrbit is
  only reachable on your network. Do not point `BOOKORBIT_URL` at the public address instead: calls through a
  reverse proxy can fail on home routers (no NAT hairpinning) or be blocked by an auth layer in front of it.
- **Without SMTP**, members cannot link their account by email; a BookOrbit admin links them by hand.

**Setting up the Discord application.** Create it once at https://discord.com/developers/applications (turn off
Public Bot, no privileged intents), copy its Application ID into `DISCORD_CLIENT_ID` and its bot token into
`DISCORD_BOT_TOKEN`. At startup the bot registers `/library` on every server and logs an invite link; open it as a server admin to
add the bot. New global commands can take a while to show up. The dev bot is set up the same way, see
[dev/DISCORD_DEV_BOT.md](dev/DISCORD_DEV_BOT.md).

`DISCORD_GUILD_ID` registers the commands on one server only, which shows up at once. Use it for development and
leave it unset in production. When it is unset, the bot also removes any per-server copies of its commands left
by an earlier run.

**Setting up the bot's BookOrbit account.** Do this once on your BookOrbit, as an admin, before starting the
bot:

1. Create a user for the bot, such as `discord-bot`. Not a superuser: its key sits in the bot's settings.
2. Give it these permissions: `api_keys`, `library_download`, `library_upload`, `library_edit_metadata`,
   `library_delete_books`, `book_request_access`, `manage_book_requests`, `manage_users` and
   `notification_access`.
3. Give it access to every library members should see, with **editor** access where members may edit or
   Give it no others: until accounts are linked (#11), every member can browse all the bot can open.
   remove books (BookOrbit gives new users viewer).
4. Sign in as the bot and create an API key with **write** access and the same permissions ticked (all but
   `api_keys`). Put it in `BOOKORBIT_API_KEY`.

A key can only ever use the permissions ticked when it was created, and they can't be changed later. If you
add a permission to the bot's account afterwards, create a new key and replace the old one.

**Secrets from files.** `DISCORD_BOT_TOKEN`, `BOOKORBIT_API_KEY`, `SMTP_PASSWORD` and `LOG_HASH_SECRET` can
be read from a file instead, as with Docker secrets: set `DISCORD_BOT_TOKEN_FILE=/run/secrets/discord_token`.
Setting both a variable and its `_FILE` is an error.

**SMTP and TLS.** `SMTP_SECURE=true` for port 465 (TLS from the start), `false` for 587 or 25 (STARTTLS). The
bot refuses a mismatch on those ports; other ports are taken as set.

**Self-signed BookOrbit certificate.** Mount the CA certificate into the container and point Node at it,
rather than turning certificate checks off:

```yaml
environment:
  NODE_EXTRA_CA_CERTS: /certs/ca.pem
volumes:
  - ./ca.pem:/certs/ca.pem:ro
```

**Storage.** `DATABASE_PATH` is a SQLite file, so keep it on a volume on the same machine as the bot, never on
a network share (NFS, SMB): SQLite's file locking is unreliable there and the file can be corrupted. Back it
up by copying the volume while the bot is stopped.

## Logs

The bot writes one JSON line per event to stdout. Docker keeps it; read it with `docker logs -f bookorbit-bot`
(`--since 1h` to limit). Emails show as tags such as `[email:3f9a1c]` and secrets as `[apiKey]`/`[token]`; to
find a member's lines, get their tag and search for it:
`docker exec bookorbit-bot node dist/shared/log-tag.js member@example.com` (or
`LOG_HASH_SECRET=... npm run log-tag -- member@example.com` in a checkout).

| Setting           | Default                      | Meaning                                                   |
| ----------------- | ---------------------------- | --------------------------------------------------------- |
| `LOG_LEVEL`       | `info`                       | `debug` adds BookOrbit calls; also `warn`, `error`, …     |
| `LOG_PRETTY`      | on when stdout is a terminal | Readable lines instead of JSON.                           |
| `LOG_HASH_SECRET` | random each start            | Key for email tags. Set it so tags match across restarts. |

Docker does not rotate logs by default. In the bot's compose service, add:

```yaml
logging:
  driver: json-file
  options: { max-size: 10m, max-file: '5' }
```

When something fails, the member sees a private message with a code (`BO-DOWN`, `NOT-LINKED`, …, listed in
`src/shared/user-errors.ts`) and a ref such as `K7Q2XM`; search the logs for the ref to find the error.

## Security and licence

Report vulnerabilities privately, as described in [SECURITY.md](SECURITY.md). Released under the
[MIT licence](LICENSE).
