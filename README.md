# bookorbit-bot

A Discord bot that integrates with my Bookorbit server.

## Status

Early setup, in TypeScript with discord.js. So far there is a throwaway dev BookOrbit to build against
(`dev/`) and the safety switches for the real server (`src/bookorbit/safety.ts`).

## Development

```powershell
npm install
npm run dev:reset   # fresh, seeded dev BookOrbit at http://localhost:3100, mail at http://localhost:8025
npm test
```

See [dev/README.md](dev/README.md) for the dev server and [dev/DISCORD_DEV_BOT.md](dev/DISCORD_DEV_BOT.md)
for the separate Discord dev bot and the read-only and dry-run switches.

## Configuration

Secrets such as the Discord bot token and Bookorbit server credentials go in a local `.env` file, which git ignores. Never commit them.
