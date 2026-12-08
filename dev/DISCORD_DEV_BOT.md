# Discord dev bot

Use a second Discord bot for development, in a private test server, so half-finished commands
never show up for real users and the real bot's token is never on a dev setup.

## One-time setup

1. **Create a test server.** In Discord, add a server (for example "BookOrbit Bot Dev") with just
   you in it. Turn on Developer Mode (User Settings, Advanced), then right-click the server and
   Copy Server ID. That is `DISCORD_GUILD_ID` below.
2. **Create the dev application.** At https://discord.com/developers/applications, choose New
   Application and name it so it can't be mistaken for the real one, such as "BookOrbit Bot (dev)".
   Give it a different avatar too.
3. **Get its token.** On the Bot page, Reset Token and copy it. That is the dev
   `DISCORD_BOT_TOKEN`. Turn off Public Bot so nobody else can add it. Slash commands need no
   privileged intents, so leave those off.
4. **Invite it to the test server only.** On OAuth2, URL Generator, tick the `bot` and
   `applications.commands` scopes, and under bot permissions tick Send Messages, Embed Links and
   Attach Files. Open the generated URL and pick the test server.
5. **Copy the Application ID** from General Information. That is `DISCORD_CLIENT_ID`.

## Dev settings

Keep the dev bot's settings in `.env.dev` at the repo root (git ignores every `.env.*` file):

```dotenv
# Dev Discord bot, test server only
DISCORD_BOT_TOKEN=<dev bot token>
DISCORD_CLIENT_ID=<dev application id>
# Register slash commands on the test server only: they appear instantly and nowhere else.
DISCORD_GUILD_ID=<test server id>

# Dev BookOrbit from dev/compose.yml
BOOKORBIT_URL=http://localhost:3100
# "write" key from dev/.state/seed-output.json (it changes on every dev:reset)
BOOKORBIT_API_KEY=<bok_... write key>
BOOKORBIT_READ_ONLY=false
BOOKORBIT_DRY_RUN=false
```

The real bot keeps its own token and the real server's settings in `.env`. Never put the real token
in `.env.dev`, or the dev token in `.env`.

## Safety switches for the real server

`src/bookorbit/safety.ts` wraps every HTTP call the bot makes to BookOrbit:

- **`BOOKORBIT_READ_ONLY`** is on unless set to `false`. The bot refuses anything that could change
  the library (approving requests, editing, deleting, uploading) before the request leaves the bot.
  Browsing and searching still work. This is the default so a missing setting can't cause damage.
- **`BOOKORBIT_DRY_RUN=true`** logs each change the bot would make and answers it with a fake
  success, without sending it. Use it to walk through a command against real data and read the log.

Read-only wins if both are on. For a first run against the real server:

1. Create a BookOrbit API key with **Read** access and use it as `BOOKORBIT_API_KEY`, with
   `BOOKORBIT_READ_ONLY=true`. The server then refuses writes too, even if the bot's own guard had
   a bug. The seeded `discord-dev-bot-read` key on the dev server shows this: a write with it gets
   a 403.
2. When commands look right, switch to a **Write** key with `BOOKORBIT_READ_ONLY=false` and
   `BOOKORBIT_DRY_RUN=true`, and check the log for what would have changed.
3. Only then turn dry-run off.
