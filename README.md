# bookorbit-bot

A Discord bot that integrates with my Bookorbit server.

## Status

Early setup, in TypeScript with discord.js on Node 24 LTS. So far there is a throwaway dev BookOrbit to build
against (`dev/`), the safety switches for the real server (`src/bookorbit/safety.ts`), and the project skeleton.
Skeleton functions throw `NotImplementedError` naming the issue that will fill them in.
Coding conventions are in [CONTRIBUTING.md](CONTRIBUTING.md).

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
