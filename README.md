# bookorbit-bot

A Discord bot that integrates with my Bookorbit server.

## Status

Early setup, in TypeScript with discord.js on Node 24 LTS. So far there is a throwaway dev BookOrbit to build
against (`dev/`), the safety switches for the real server (`src/bookorbit/safety.ts`), and the project skeleton.
Skeleton functions throw `NotImplementedError` naming the issue that will fill them in.
Coding conventions are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Roadmap

The planned order of the issues. A workflow redraws this graph whenever an issue is opened, closed or reopened.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/giobiba/bookorbit-bot/roadmap/roadmap-dark.svg">
  <img alt="Roadmap: the planned order of the issues, closed ones in green" src="https://raw.githubusercontent.com/giobiba/bookorbit-bot/roadmap/roadmap.svg">
</picture>

The same graph, with any open issues it doesn't place yet, is in the pinned Roadmap issue (#41).

## Layout

```
src/
  index.ts         entry point
  commands/        slash commands (/library)
  interactions/    routing for buttons, selects and forms by customId ("panel:browse:2")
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

Secrets such as the Discord bot token and Bookorbit server credentials go in a local `.env` file, which git ignores. Never commit them.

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
