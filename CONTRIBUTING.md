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

## Git conventions

These apply to everyone, Claude sessions included. `npm install` sets up git hooks (husky) that check commit
messages and branch names; CI checks PR titles and branch names (#21).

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
starts lowercase and the whole header is at most 72 characters. The body, if any, explains why.

```text
feat(commands): add /library panel
fix(bookorbit): retry on 502
test: cover the request flow with the fakes
```

**Types** (shared with branch names): `feat`, `fix`, `test`, `docs`, `refactor`, `chore`, `ci`, `build`, `perf`,
`revert`. There is no `style`: Prettier handles formatting.

**Scopes** are optional, and must be one of: `bookorbit`, `commands`, `interactions`, `storage`, `shared`, `dev`,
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
- Never push to `main` directly: every change goes through a PR. Branch protection needs a paid plan on a private
  repo, so this is a convention, backed by the pre-push hook.
