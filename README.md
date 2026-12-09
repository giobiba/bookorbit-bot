# bookorbit-bot

A Discord bot that integrates with my Bookorbit server.

## Status

Early setup, in TypeScript with discord.js on Node 24 LTS. So far there is a throwaway dev BookOrbit to build
against (`dev/`), the safety switches for the real server (`src/bookorbit/safety.ts`), and the project skeleton.
Skeleton functions throw `NotImplementedError` naming the issue that will fill them in.
Coding conventions are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Roadmap

The planned order of the issues. A workflow redraws this graph whenever an issue is opened, closed or reopened.

<!-- roadmap:start (written by scripts/roadmap.mjs, do not edit by hand) -->

**4 of 23** planned issues closed. Green: closed. Blue: release point. An arrow means the issue at its tail lands first.

```mermaid
flowchart TD
  subgraph p1["1 · Foundation"]
    i13["#13 Scaffold"]
    i22["#22 Dev environment"]
    i20["#20 Logging, errors"]
    i15["#15 Config, secrets"]
    i23["#23 Testing setup"]
  end
  subgraph p2["2 · Core services"]
    i16["#16 API client"]
    i17["#17 Commands"]
    i19["#19 SQLite storage"]
    i24["#24 Email sending"]
    i21["#21 CI"]
  end
  subgraph p3["3 · Identity"]
    i11["#11 Link account"]
    i18["#18 Permissions"]
    i14["#14 Docker"]
  end
  subgraph p4["4 · Member panel"]
    i2["#2 /library panel"]
    i3["#3 Search + card"]
    i4["#4 Browse<br/><b>Release 1: read-only</b>"]
    i5["#5 Request a book"]
    i6["#6 My requests<br/><b>Release 2: requests</b>"]
  end
  subgraph p5["5 · Admin flows"]
    i12["#12 Server setup"]
    i7["#7 Admin channel"]
    i8["#8 Suggest edit"]
    i9["#9 Remove + Undo"]
    i10["#10 Share + DMs<br/><b>Release 3: complete</b>"]
  end
  i13 --> i20
  i13 --> i15
  i13 --> i23
  i22 --> i23
  i20 --> i16
  i15 --> i16
  i15 --> i17
  i15 --> i19
  i15 --> i24
  i23 --> i21
  i16 --> i11
  i17 --> i11
  i19 --> i11
  i24 --> i11
  i19 --> i14
  i11 --> i18
  i18 --> i2
  i2 --> i3
  i3 --> i4
  i3 --> i5
  i5 --> i6
  i17 --> i12
  i19 --> i12
  i12 --> i7
  i18 --> i7
  i3 --> i8
  i7 --> i8
  i3 --> i9
  i7 --> i9
  i8 --> i10
  i9 --> i10
  classDef done fill:#dafbe1,stroke:#1a7f37,stroke-width:2px,color:#1f2328
  classDef release fill:#ddf4ff,stroke:#0969da,stroke-width:2px,color:#1f2328
  class i13,i22,i20,i23 done
  class i4,i6,i10 release
```

<!-- roadmap:end -->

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
