# Contributing

Thank you for helping. Propario is small on purpose; this page explains what keeps it that way and
everything you need to work on the code. What only the maintainer does, such as releases, is in
[docs/maintaining.md](docs/maintaining.md). Please follow our
[code of conduct](docs/CODE_OF_CONDUCT.md).

## Your first pull request in five steps

1. **Pick an issue.** Start with a
   [good first issue](https://github.com/schlatter/propario/contribute): small, with where to look
   and when it is done. Comment on one nobody is assigned to, and it is yours. Say in a sentence
   how you would do it, and start. If something in the issue is wrong, say that too; wait for an
   answer only if it needs a decision or a [security file](#how-we-work). A typo or another small
   fix may come straight as a pull request.
2. **Fork and [set up](#set-up),** and make a branch from the newest `main`.
3. **Change it, and run `npm run verify`.** Try it yourself: did it do what the issue asks? Leave
   the [security files](#how-we-work) out; a check refuses them.
4. **Open the pull request and fill in the template.** Name the issue (`Fixes #12`), or for a typo
   `No issue: typo`. If AI helped, add one independent review if you can get one. A draft is fine
   while you work: press _Ready for review_ when you are done.
5. **The maintainer tries it, reviews it and merges it.** You do not have to keep up with `main`,
   and you leave `CHANGELOG.md` out; the maintainer does both.

- [How we work](#how-we-work)
- [Pull requests](#pull-requests)
- [Set up](#set-up)
- [Principles](#principles-in-order)
- [How the code is organised](#how-the-code-is-organised)
- [Rules that keep it right](#rules-that-keep-it-right)
- [Tests and checks](#tests-and-checks)

## How we work

On the [board](https://github.com/users/schlatter/projects/1), _Todo_ is what comes next. Anything
users notice, or that needs a decision, has an issue there.

- **Joining in:** when you comment on an issue, the maintainer assigns you. If nothing happens for
  two weeks, it is free again. `help wanted` is larger than a good first issue; `design first`
  means: drafts or a decision come before the code.
- **An idea of your own:** open an issue first and say what you would like to do and when it would
  help.
- **What does not fit:** accounts with e-mail or password, tracking, third-party scripts, a switch
  that turns a protection off, disguised requests or ways around a bot wall, a feature that only
  works with AI, a new dependency nobody asked for.
- **Without an issue:** for a small fix from outside, the maintainer adds the issue; until then a
  check blocks the merge. A typo, a release, or a small change by the maintainer to the docs or to
  how we work says `No issue: <reason>`.
- **A suspected vulnerability never becomes an issue:** [report it privately](SECURITY.md).
- **Security files** are the maintainer's: the paths in [.github/CODEOWNERS](.github/CODEOWNERS),
  among them the server, sync, the dependencies and the workflows, and every file in the root except
  the texts. A pull request from somebody else that touches one fails its check. If you need one
  changed, say so in the issue; the maintainer does it, after a separate security review.
- **AI is welcome, used well.** A change AI helped with gets one independent review before you ask
  for ours, if you can get one: by a person, or by an AI in a new session that did not write it and
  gets only the issue and the diff. Check what it finds, and fix or answer it. Once, on the finished
  change, is enough; only if you fix a serious finding or change something else later (not just
  spelling or layout), let it look at that part again.
  If you cannot get one, leave the line empty: we review your change in any case.
- **Never put personal data** into issues, commits or tests: no real names, workbooks, exports or
  screenshots of private comparisons. Test fixtures use invented people and products.

## Pull requests

- Keep it to one change. Branch from the newest `main` (in a fork, press _Sync fork_ on GitHub
  first): `git fetch origin && git switch -c <name> origin/main`.
- **The issue:** `Fixes #12` closes it with the merge, `Part of #12` leaves it open,
  `No issue: <reason>` says why there is none. A check asks for one of the three.
- **What matters first:** who notices, the risk and what it touches, then the problem and the
  solution. _Please look at_ is the place for doubts and questions.
- **Three lines a check asks for:** `How I tried it`, `AI used` with the tool, and the model and
  version if you can see them, such as "Claude Code, Opus 5.6", and, when AI helped,
  `Independent review`; without that one it only warns you. When the answers do not fit the change,
  or a question about it stays open, the maintainer asks once and then closes the pull request.
- **Before-and-after screenshots are optional.** When a `.tsx` or `.css` file under `src/` changes,
  a check suggests them, or a line `No visible change: <reason>`; it does not block the merge. Use
  the demo or invented data. `node .claude/skills/verify/look.mjs <folder> [steps.mjs]` takes them
  ([how](.claude/skills/verify/SKILL.md)); one or two that show the change are enough.
- **The checks:** those that read the description and the names of the changed files answer at once.
  The others wait for the maintainer's approval until one of yours is merged; after that they start
  by themselves. They run in your version, so the maintainer reads the whole diff in any case.
- **Your branch may fall behind `main`.** Leave it: when the review is done, the maintainer presses
  _Update branch_ once and squash-merges when the checks pass and conversations are resolved. Please
  keep _Allow edits by maintainers_ ticked for that. As your fork contains our workflows, GitHub
  adds _and access to secrets_: whoever may write here could then also reach the secrets and other
  branches of your fork. It needs no secrets, so keep none in it. Without the tick, the maintainer
  asks you to update once, at the end. Only a conflict, or a check that fails after the update,
  still needs you.

By contributing you agree that your contribution is licensed under the AGPL-3.0-or-later.

## Set up

```sh
nvm use            # the Node.js version in .nvmrc (fnm use works too)
npm ci
npx playwright install --only-shell chromium   # the browser the tests use
pre-commit install --hook-type pre-commit --hook-type pre-push
npm run dev        # http://localhost:5173; the terminal shows the one-time setup link
```

The hooks need [pre-commit](https://pre-commit.com/#install) (`pipx install pre-commit` or
`brew install pre-commit`). They refuse commits with a private e-mail address, because a commit
shows it to everyone for good. Use the address GitHub gives you (_Settings → Emails_):
`git config user.email <id>+<name>@users.noreply.github.com`.

Development data lives in `./data/` and is **encrypted as in production**: the first `npm run dev`
makes a key and keeps it in `.dev-data-key` (both git-ignored). Keep that file; without it `./data/`
cannot be read. To open data from a production backup, start with its key: `DATA_KEY=… npm run dev`,
never with a new one on every start. To start over, move `./data/` aside.

The hooks run on every commit: gitleaks and `scripts/check-repo-policy.sh` (no databases, workbooks,
exports or `private/`, plus any terms you list, one per line, in the git-ignored
`private/denylist.txt`). Before every push they check all outgoing commits, messages and tags the
same way and run `npm run verify`.

**One Node.js version**, set in `.nvmrc`; a test checks that `engines` in `package.json` and the
Dockerfile agree.

## Principles, in order

1. **KISS.** The simplest thing a person can read, review and operate. No new dependency, service,
   abstraction or setting without a concrete problem it solves. One way to do a thing: no setting
   where a good default will do. Every option is one more path to test, document and keep working.
2. **Security and privacy by design.** Private by default, shared on purpose.
   [SECURITY.md](SECURITY.md) is the baseline and every change keeps it true. When a change touches
   personal data, answer first: do we need to store it, can we store less, and is it encrypted,
   exported and deleted with the account? Protection is never an option: nothing switches off
   encryption, passkeys, HTTPS or the CSP, not even for development. Development runs like
   production (the same server, checks and encryption), different only where a laptop needs it, such
   as localhost or a key of its own.
3. **Think big, build small.** Do not block the future (more languages, other storage, more people),
   but build only what is needed now.

What Propario wants to be, and how it looks and speaks: [docs/brand.md](docs/brand.md).

## How the code is organised

```
server/        Node server: HTTP, passkeys, sessions, access rules, guests, sync, pictures
               (plain TypeScript that Node runs directly)
src/shared/    record shapes, validation and merge rules used by browser and server
src/db/        browser cache (Dexie), repository functions, backups
src/sync.ts    every change: shown at once, sent to the server, taken back if refused
src/domain/    value parsing, requirement checks, filters, duels, display helpers
src/import/    Excel and table import (SheetJS)
src/pages/     screens; src/pages/project/ holds the table, the details and the tabs
src/i18n/      en.ts (source) and de.ts – TypeScript enforces complete translations
src/demo.ts    the demo: invented comparisons that never reach the server
e2e/           the end-to-end story (Playwright, virtual passkeys, axe), the website, the screenshots
docs/          user guide, self-hosting, import rules, design guide, maintaining, pictures
```

Words: the interface says _comparison_, the code says `project` ([GLOSSARY.md](GLOSSARY.md)).

## Rules that keep it right

- `server/` runs as plain TypeScript: erasable syntax only, relative imports with `.ts`.
- Every function that crosses user boundaries takes the acting person's id and checks the role
  itself (`projectRole`, `requireRole` in `server/store.ts`); "not found" is also the answer for
  "not yours". Changes to who may see or change what need a test in `server/access.test.ts`.
- Every input is checked in `src/shared/records.ts` before it reaches the database. Record contents
  are stored encrypted (`server/crypto.ts`); secrets only as hashes.
- Schema changes are appended to `server/migrations.ts`; released migrations are never edited.
- Texts live in `src/i18n/en.ts` (source) and `de.ts`. No hard-coded user-facing strings. No German?
  A machine translation is fine: say so in the pull request, and the maintainer corrects it.
- UI: own design tokens in `src/styles/app.css` (light and dark), no component or icon library, no
  third-party scripts, fonts or images; WCAG 2.1 AA.
- A shop page is read once, never crawled; no disguised client, no getting past a bot wall.

## Tests and checks

```sh
npm run verify       # format check, types, unit tests, the whole story in a real browser
npm test             # unit and integration tests (server logic on in-memory SQLite)
npm run test:e2e     # builds, starts the production server, runs e2e/ with passkeys and axe
npm run screenshots  # renews docs/images/ and public/landing/ from the demo, light and dark
npm run test:visual:update  # keeps new pictures for the looks test (after npm run build)
npm run build:site   # the website: the start page and the demo, for /propario/ (src/site.ts)
```

The end-to-end server takes a port of its own per checkout, so worktrees can test at the same time.
If two get the same one (`EADDRINUSE`), choose another: `E2E_PORT=5100 npm run test:e2e`.

The end-to-end story runs axe on every page in both themes. Look at UI changes at 390 px and at
desktop width, in light and dark, in English and German; after a visible change, run
`npm run screenshots` and commit the pictures that changed (in a pull request from outside, leave
out `public/landing/`; the maintainer renews those). For container changes: `docker build .`.

`e2e/visual.spec.ts` compares a few screens of the demo with the pictures in
`e2e/visual.spec.ts-snapshots/` and finds things on top of each other or too big for a phone. After
a change meant to be seen, look at the new pictures, keep them with `npm run test:visual:update` and
commit them. They are made on Linux, so other systems skip this comparison: say in the pull request
that the look changed, and the maintainer renews them.

When a browser test fails in CI, its pictures are on the run's page for a week, under _Artifacts_:
`failed-browser-tests`.

The website is the start page (`src/pages/Overview.tsx`) and the demo, without a server;
`.github/workflows/pages.yml` publishes it on every change to `main`.
