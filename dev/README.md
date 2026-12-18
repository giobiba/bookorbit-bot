# Dev BookOrbit

A throwaway BookOrbit for building and testing the bot, so nothing ever runs against the real
library until it is ready. It runs in Docker next to the real server without touching it.

| | Dev (this folder) | Real server |
|---|---|---|
| Compose project | `bookorbit-dev` | `bookorbit` |
| Containers | `bookorbit-dev-app`, `-db`, `-mailpit` | `bookorbit-app`, `bookorbit-db` |
| BookOrbit URL | http://localhost:3100 (this PC only) | http://localhost:3000 |
| Data | Docker volumes `bookorbit-dev_db`, `_appdata`, `_books` | `<real-server-folder>\data`, `\books` |
| Network | `bookorbit-dev_default` | `bookorbit_default` |
| Email | Mailpit, http://localhost:8025 (nothing leaves the PC) | real SMTP |

BookOrbit is pinned to the same version as the real server (3.12.0). Set `DEV_APP_IMAGE` to try
another version, and `DEV_APP_PORT` / `DEV_MAILPIT_PORT` / `DEV_MAILPIT_SMTP_PORT` if 3100, 8025 or 1025 are taken.

## Commands

Needs Docker Desktop and Node 24+. Run from the repo root.

```powershell
npm run dev:up       # start BookOrbit, Postgres and Mailpit
npm run dev:seed     # add ebooks, test users, bot API keys and Mailpit mail settings
npm run dev:reset    # wipe everything and start fresh, seeded (about 20 seconds)
npm run dev:down     # stop, keeping the data
npm run dev:wipe     # stop and delete the data
npm run dev:logs     # follow BookOrbit's logs
npm run dev:status   # list the dev containers
```

Each command goes through `dev/devenv.mjs`, which always uses the `bookorbit-dev` project, so a
reset can only delete the dev volumes. The volumes and network also have fixed `bookorbit-dev_*` names
in `compose.yml`, so even running `docker compose` on that file by hand under another project name
can't reach the real server's network or data. Still, prefer the npm commands.

## What the seed creates

- **Six public-domain ebooks** from Project Gutenberg (Frankenstein, Alice in Wonderland, Sherlock
  Holmes, The Time Machine, Dorian Gray, Moby Dick) in a library called "Public Domain". They are
  downloaded once into `dev/.cache/ebooks` and reused on every reset. Change the list with
  `DEV_GUTENBERG_IDS` in `dev/dev.env`.
- **Three accounts**, with the passwords in `dev/dev.env`:
  - `admin`: the superuser.
  - `member`: an ordinary reader (download, request books, send by email).
  - `discordbot`: the account the dev bot acts as (browse, upload, edit, delete, manage requests,
    manage users, API keys). Seeding again updates its permissions on an existing server.
- **Two API keys for `discordbot`**: `discord-dev-bot-read` (read-only on the server side) and
  `discord-dev-bot-write`. Their tokens are written to `dev/.state/seed-output.json`, which git
  ignores. A reset makes new ones.
- **Mail through Mailpit**: BookOrbit's system and default mail provider points at Mailpit, so
  password resets and send-to-Kindle mails show up at http://localhost:8025.

The seed can be run again at any time; it reuses whatever already exists.

The seeder runs in a `node:22-alpine` container (about 170 MB). That image is downloaded when a seed
starts and deleted as soon as it ends, so it takes no space between seeds. Each seed therefore
downloads it again, which adds a few seconds.

The values in `dev/dev.env` are public on purpose: they only open this disposable server. Never use
them on the real one.

## Pointing the bot at it

See [DISCORD_DEV_BOT.md](DISCORD_DEV_BOT.md) for the separate Discord dev bot, and the safety
switches that keep the real server safe.

API docs for this BookOrbit version are at http://localhost:3100/api/docs while the dev server runs
(Swagger is turned on here only).
