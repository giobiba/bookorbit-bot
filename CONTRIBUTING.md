# Contributing

## Coding conventions

ESLint (`npm run lint`) and Prettier (`npm run format`) enforce all of these. `npm run lint -- --fix` fixes
import order and some others automatically.

1. **Lint preset:** typescript-eslint `strict-type-checked`, plus `strict-boolean-expressions`. Numbers and
   booleans may go straight into template strings; objects, `null`, `undefined` and `unknown` may not.
   ```ts
   if (id !== null) { … }   // not: if (id)
   log(`Book ${book.id}`);  // fine: a number
   ```
2. **Formatting:** Prettier with semicolons, single quotes, trailing commas and 110-character lines.
3. **File and folder names:** kebab-case: `not-implemented.ts`, `custom-id.ts`, `book-requests.test.ts`.
4. **Exports:** named only, never `export default` (except `eslint.config.js`, which must be).
5. **Types:** `interface` for object shapes, `type` for unions and everything else.
   ```ts
   interface Book {
     id: number;
     title: string;
   }
   type Area = 'panel' | 'admin';
   ```
6. **Fixed sets of values:** string unions, never `enum`. When the values are needed at runtime, derive the
   union from an `as const` array:
   ```ts
   const AREAS = ['panel', 'admin', 'link'] as const;
   type Area = (typeof AREAS)[number];
   ```
7. **Return types:** written on every function. Arrow functions passed straight into a call are exempt:
   `books.map((b) => b.id)`.
8. **Imports:** sorted automatically into three groups: `node:` built-ins, packages, then our own files.
9. **`any`:** never. Take `unknown` and narrow it. Every `eslint-disable` comment must say why after `--`:
   ```ts
   // eslint-disable-next-line @typescript-eslint/no-explicit-any -- discord.js typing gap, see #NN
   ```
10. **Missing values:** `undefined` (or an optional field) in our own code. `null` from discord.js, BookOrbit or
    SQLite is converted to `undefined` where it enters our code.

**Identifier names:** camelCase for variables, functions and properties; PascalCase for types, interfaces and
classes; UPPER_CASE only for module-level constants such as `AREAS`.

**Placeholders:** until an issue fills it in, a function body is `notImplemented('name (#issue)')`, or
`return notImplementedAsync('name (#issue)')` in a function that returns a promise.

## Logging and errors

- Log through `logger` from `src/shared/logger.ts`, never `console`. Put values in the object and keep the
  message fixed: `logger.info({ bookId }, 'book fetched')`, not ``logger.info(`fetched ${bookId}`)``.
- Name fields that hold an email `email`, and secrets `apiKey`, `token`, `linkCode`, `password` or
  `authorization`: those are always masked. Anything that looks like an email, key or token is masked too.
- The interaction, member and server are added to every line by the router; don't add them yourself.
- For a failure the member should hear about, throw `new UserFacingError('NOT-LINKED', { cause })`. Add a
  code to `USER_ERRORS` when none fits. Never put runtime values in what the member sees.

## Testing

Every change checks which tests it needs and adds them in the same PR. Tests use
[Vitest](https://vitest.dev) and sit next to the code they test: `custom-id.ts` → `custom-id.test.ts`.

| Command                    | Runs                                                             |
| -------------------------- | ---------------------------------------------------------------- |
| `npm test`                 | Unit and feature tests. Fast, no network. CI runs these.         |
| `npm run test:watch`       | The same, re-running on every save.                              |
| `npm run test:coverage`    | The same, with a coverage report in `coverage/` and the floor.   |
| `npm run test:integration` | `*.integration.test.ts` against the dev BookOrbit. Not in PR CI. |

**Feature tests** run a real handler with fakes from `src/testing/` in place of BookOrbit and Discord:

```ts
import { FakeBookOrbit } from '../testing/fake-bookorbit.js';
import { fakeButton } from '../testing/fake-interactions.js';
import { SAMPLE } from '../testing/sample-data.js';

it('opens the search form', async () => {
  const bookOrbit = new FakeBookOrbit(); // fresh sample data: 2 libraries, 7 books, 3 users
  const click = fakeButton({ customId: 'panel:search' });
  await handleSearchButton(click.interaction, bookOrbit);
  expect(click.replies).toMatchObject([{ kind: 'showModal', payload: { custom_id: 'search:form' } }]);
});
```

- Feature code takes a `BookOrbitApi` (`src/bookorbit/api.ts`), never `BookOrbitClient` directly, so tests can
  pass a `FakeBookOrbit`. Its state (`books`, `requests`, …) and `calls` are public for checks, and
  `failNext(method, error)` tests error paths.
- The interaction fakes record every `reply`, `update`, `showModal`, etc. as Discord JSON. Like Discord, they
  refuse a second reply. If a handler needs a member the fakes don't have yet, add it to
  `fake-interactions.ts`.
- Timers (the Undo window, link-code expiry): use `vi.useFakeTimers()` and `vi.advanceTimersByTimeAsync()`.
- Logs: during tests the shared logger writes to memory, not the screen. `captureLogs()`
  (`src/testing/log-capture.ts`) gives the current test's lines as pino objects (`level` 30 info, 40 warn,
  50 error), already masked. A failing test prints its lines.
- Every test fails if the logger had to mask an email, a BookOrbit API key or a token by pattern, meaning code
  put one in a message or in a field not named for it, and if any raw one still reaches the output
  (`src/testing/setup/logs.ts`). No test has to ask for this check. A test of the masking itself calls
  `allowPatternMasking()` first.
- Log capture is one per test, so tests that log can't use `it.concurrent`; the setup file refuses it.

**Integration tests** check `BookOrbitClient` against the real API of the dev BookOrbit
([dev/README.md](dev/README.md)). Run `npm run dev:up` and `npm run dev:seed` first. They:

- take the server URL, write key and bot account from `dev/.state/seed-output.json`, which `npm run dev:seed`
  writes, never from `.env` or `.env.dev`;
- refuse to start if that URL uses the real BookOrbit's port, read from `BOOKORBIT_URL` in `.env` (skipped when
  there is no `.env`);
- refuse to start unless the server accepts that key as the seed's bot account. The real BookOrbit, which also
  runs on this PC, has never seen the dev key, so it fails this check whatever its address;
- read the seeded data but never change it. Anything a test creates gets a `taggedTitle()` and is removed in
  `afterEach`; a sweep at the start of each run removes leftovers from a crashed run. `npm run dev:reset`
  restores everything if needed.

`vitest.config.js` needs a default export, like `eslint.config.js`.

## Issues and labels

Every piece of work starts from an issue, opened with one of the forms (blank issues are turned off):

| Form    | Label     | For                                                         | Branch and commit types                                    |
| ------- | --------- | ----------------------------------------------------------- | ---------------------------------------------------------- |
| Feature | `feature` | something members or admins can do with the bot             | `feat`                                                     |
| Bug     | `bug`     | the bot does something wrong                                | `fix`                                                      |
| Chore   | `chore`   | setup, tooling, CI, docs, tests, refactors, everything else | `chore`, `ci`, `build`, `docs`, `test`, `refactor`, `perf` |

Every issue has exactly one of those three labels; `revert` can follow any of them. Feature and chore issues share one
layout: **What to build** (the behaviour, from the user's side), **Acceptance criteria** (a `- [ ]` list), **Out of scope** and **Decisions** (product decisions live in #1 and `docs/adr/`),
plus **Mockup** for features. Bugs have **What happened**, **Expected**, **Steps to reproduce** and **Logs**.

After opening an issue, set in the sidebar:

- **Milestone:** the roadmap phase (`1 · Foundation` … `5 · Admin flows`). No milestone means unplanned; an
  issue joins a phase only when asked for.
- **Relationships → Blocked by:** the issues that must land first. This is the roadmap's dependency arrow, and it
  is informational: nothing stops a merge.

**Triage labels** say who can pick an issue up: new issues get `needs-triage`; `needs-info` waits on the reporter;
`ready-for-agent` is fully specified and can be built without questions; `ready-for-human` needs a decision or a
person; `wontfix` is closed without work. An issue has one of them at a time. Domain words follow `GLOSSARY.md`, and
hard-to-reverse decisions are recorded in `docs/adr/` (numbered `0001-slug.md`).

`decision` and `roadmap` mark the Decisions log (#1) and the Roadmap issue (#41), and `release` marks the issue
that completes a release.

The roadmap (`scripts/roadmap.mjs`, run by the Roadmap workflow) reads these: it redraws when an issue with a
milestone changes, and every 15 minutes for "blocked by" edits, which fire no event. It is a visuals-only script, so ESLint,
Prettier and Vitest skip it.

**PR labels** are set by the PR labels workflow from the title, and change when the title does: `feat` gives
`feature`, `fix` gives `bug`, any other type gives `chore` plus a label named after the type (`ci`, `docs`, …),
and a scope gives `scope:<scope>`. `ci(deps): bump actions/checkout` gets `chore`, `ci` and `scope:deps`.
Dependabot adds `dependencies`, `javascript` and `github_actions` itself.

**Changing labels or milestones:** edit `scripts/labels.mjs`, then run `node scripts/labels.mjs --dry-run` and,
if the plan looks right, `node scripts/labels.mjs` (both need `GITHUB_TOKEN`). It renames labels listed in
`RENAMES`, so issues keep them, and only deletes labels listed in `DELETE`. A new scope in
`scripts/git-conventions.mjs` gets its `scope:` label on the next run.

## Git conventions

These apply to everyone, Claude sessions included. `npm install` sets up git hooks (husky) that check commit
messages and branch names; CI checks PR titles and branch names (see "Continuous integration").

### Branches

`<type>/<issue>-<slug>`, with the issue number zero-padded to 5 digits and a kebab-case slug:

```text
feat/00005-request-book
fix/00003-search-timeout
ci/00021-ci
```

Every branch starts from an issue; open one first if there isn't one.

### Commits

[Conventional Commits](https://www.conventionalcommits.org/): `type(scope): subject`. The subject is imperative,
starts lowercase and the whole header is at most 128 characters. That is the hard limit the checks enforce; aim for
90 or fewer, so a title that runs a little long still passes. The body, if any, explains why.

```text
feat(commands): add /library panel
fix(bookorbit): retry on 502
test: cover the request flow with the fakes
```

**Types** (shared with branch names): `feat`, `fix`, `test`, `docs`, `refactor`, `chore`, `ci`, `build`, `perf`,
`revert`. There is no `style`: Prettier handles formatting.

**Scopes** are optional, and must be one of: `bookorbit`, `config`, `commands`, `interactions`, `storage`, `shared`, `dev`, `docker`,
`deps`. A PR that adds a new `src/` folder adds its scope to `scripts/git-conventions.mjs`.

Issue numbers go in the PR body, not in commits.

### Pull requests

- **One issue per PR.** The body starts with `Closes #N`; the PR template lays out the rest.
- **Title:** a Conventional Commit header. PRs are squash-merged, so the title becomes the commit on `main`.
- **Tests:** the template's Tests section lists unit, feature (Discord and BookOrbit fakes) and integration (dev
  BookOrbit) tests. Tick each kind written, or say why it isn't needed.
- **Target:** every PR targets `main`, never another branch.
- **Dependent work:** only when the next issue needs code that hasn't merged yet. Branch from the parent's
  branch, still target `main`, and open the PR as a **draft** whose body says `Depends on #N` at the top. Until
  the parent merges, the draft's diff also shows the parent's changes, which is why it stays a draft. Chains are at
  most 2 PRs long. Once the parent squash-merges, rebase onto `main`, force-push and mark the PR ready:
  ```sh
  git fetch origin
  git rebase --onto origin/main <old parent tip> <your branch>
  git push --force-with-lease
  ```

### Merging and `main`

- Squash merge only; merge commits and rebase merging are turned off. Branches are deleted on merge.
- Never push to `main` directly: every change goes through a PR. The `main` ruleset enforces this, blocks
  force pushes and deletion, requires linear history and resolved review conversations; the pre-push hook
  catches it earlier.
- The squash commit is the PR title, with GitHub's ` (#N)` added, and an empty body.
- A PR merges only when the required checks `verify` and `conventions` pass on a branch that is up to date
  with `main`. When it falls behind, press **Update branch** on the PR. "Enable auto-merge" merges it
  once the checks pass.
- Dependabot branches (`dependabot/...`) are the one exception to the branch naming rule, and their PR titles skip
  the header length limit, since Dependabot writes its own (grouped updates run long).

### Continuous integration

GitHub Actions runs two workflows. Both are required checks on `main`.

| Check         | Workflow                               | Runs on                         | Does                                                                                                                                                 |
| ------------- | -------------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `verify`      | `.github/workflows/ci.yml`             | PRs to `main`, pushes to `main` | `npm ci`, then `lint`, `format:check`, `typecheck`, `build`, `test:coverage` and [actionlint](https://github.com/rhysd/actionlint) on the workflows. |
| `conventions` | `.github/workflows/pr-conventions.yml` | PRs, including title edits      | `scripts/check-pr.mjs`: the title against commitlint, counting the ` (#N)` GitHub adds, and the branch name.                                         |

- Every step of `verify` runs even when an earlier one fails, so one run lists every problem. To reproduce
  it locally, run the same npm scripts.
- **Coverage floor:** 80% of statements, branches and lines (`vitest.config.js`), with no floor on functions
  while placeholders count against it (#57).
- **`docker` job:** builds the image with the Node version from `.nvmrc` (no push), then starts it with no
  settings and checks that it exits with code 1 and lists the missing ones.
- **Not in CI:** integration tests against the dev BookOrbit (a nightly run is planned).
- Actions are pinned to major tags, which Dependabot updates. The actionlint image tag in `ci.yml` is bumped
  by hand.

## Public repo

The repo is public, and so is everything in its history, issues and PRs. Never commit or post:

- tokens, API keys, passwords or `.env` contents (the dev values in `dev/dev.env` are deliberately public);
- real hostnames, IP addresses, Tailscale names (`*.ts.net`), domains or paths on your own machine: write
  `<real-server-folder>` or `example.com` instead;
- real emails or Discord names of members: use `example.com`/`example.test` addresses and made-up names;
- links to private documents or sessions.

Commit with your GitHub noreply address, and keep "Keep my email addresses private" on in GitHub's email
settings. If something private gets pushed, rotate it first, then see [SECURITY.md](SECURITY.md).

## Editor setup

WebStorm settings that everyone shares are committed under `.idea/`; everything else there (`workspace.xml`,
data sources, shelves) stays ignored. `.gitignore` lists the shared files, so a new one has to be added there.

- **Node and TypeScript:** the system Node 24 and the project's `node_modules/typescript`, the IDE defaults.
- **ESLint and Prettier:** both read the repo's config. Nothing runs on save: format with Reformat Code
  (Ctrl+Alt+L, which uses Prettier) and let the hooks and CI catch the rest.
- **Run configurations:** `Bot (dev)` runs `src/index.ts` with `.env.dev` and can be debugged; `Vitest unit` and
  `Vitest integration` run the two test projects (integration needs `dev:up` first); `dev:up`, `dev:down`,
  `dev:seed` and `dev:status` drive the dev BookOrbit.
- **Plugins:** WebStorm asks to install the required ones (Claude Code, GitToolBox) when the project opens.

Other editors work too: the configs above are plain npm scripts.
