# Contributing

Thank you for helping. Propario is small on purpose; this page explains what keeps it that way
and everything you need to work on the code.

- [Principles](#principles-in-order)
- [How we work](#how-we-work)
- [Set up](#set-up)
- [How the code is organised](#how-the-code-is-organised)
- [Rules that keep it right](#rules-that-keep-it-right)
- [Tests and checks](#tests-and-checks)
- [Pull requests](#pull-requests)
- [Releases](#releases)

## Principles, in order

1. **KISS.** The simplest thing a person can read, review and operate. No new dependency, service,
   abstraction or setting without a concrete problem it solves. One way to do a thing: no setting
   where a good default will do. Every option is one more path to test, document and keep working.
2. **Security and privacy by design.** Private by default, shared on purpose.
   [SECURITY.md](SECURITY.md) is the baseline and every change keeps it true. When a change touches
   personal data, answer first: do we need to store it, can we store less, and is it encrypted,
   exported and deleted with the account? Protection is never an option: nothing switches off
   encryption, passkeys, HTTPS or the CSP, not even for development. Development runs like
   production (the same server, checks and encryption), different only where a laptop needs it,
   such as localhost or a key of its own.
3. **Think big, build small.** Do not block the future (more languages, other storage, more
   people), but build only what is needed now.

What Propario wants to be, and how it looks and speaks: [docs/brand.md](docs/brand.md).

## How we work

The [board](https://github.com/users/schlatter/projects/1) shows what is planned, in progress and
done. Every change has an issue there; only a typo or a release goes without. A suspected
vulnerability never becomes an issue: [report it privately](SECURITY.md).

| Column      | Means                                      | How an issue gets there                     |
| ----------- | ------------------------------------------ | ------------------------------------------- |
| Backlog     | an idea, no promise                        | by itself, when it is opened                |
| Todo        | decided, most urgent on top                | the maintainer moves it or assigns somebody |
| In progress | somebody is on it                          | by itself, with a linked draft pull request |
| In review   | a pull request is ready                    | by itself, with `Fixes #12` in its text     |
| Done        | merged                                     | by itself                                   |
| Not planned | decided against; the last comment says why | the maintainer closes it                    |

GitHub moves an issue to _In progress_ or _In review_ only for people with rights here. For a pull
request from outside, the maintainer moves it to _In review_ when starting to look at it, and
assigns who sent it if nobody is assigned yet. GitHub allows that only for somebody who opened the
issue or commented on it, so leave a short comment there.

- **Joining in:** start with a [good first issue](https://github.com/schlatter/propario/contribute):
  small, with where to look and when it is done. `help wanted` is larger. Comment on an
  open issue nobody is assigned to and it is yours: the maintainer assigns you, as GitHub does not
  let you do it yourself. If nothing happens for two weeks, it is free again. A small fix from outside
  may come straight as a pull request; the maintainer adds the issue, and until then a check blocks
  the merge.
- **Security files** are the maintainer's: the paths in [.github/CODEOWNERS](.github/CODEOWNERS),
  among them the server, sync, the dependencies and the workflows, and every file in the root except
  the texts. A pull request from somebody else that touches one fails its check. If your change needs
  one, say so in the issue and the maintainer does that part. Except for Dependabot's updates, each
  change there gets a separate security review, and the pull request names its result.
- **An idea of your own:** open an issue first and say what you would like to do and when it would
  help. That saves you work if it does not fit. `design first` means: drafts or a decision come
  before the code.
- **What does not fit:** accounts with e-mail or password, tracking, third-party scripts, a switch
  that turns a protection off, disguised requests or ways around a bot wall, a feature that only
  works with AI, a new dependency nobody asked for.
- **AI is welcome, used well.** Propario is built with it too. Say which tool and model you used,
  what the change does, and how you tried it yourself. A change AI helped with gets one independent
  review before you ask for ours, if you can get one: by a person, or by an AI in a new session that
  did not write it and gets only the issue and the diff. An AI of another make finds other things,
  but you do not need a second one. Check what it finds, and fix or answer it. Once, on the finished
  change, is enough; when more than spelling or layout changed since, let it look at that part again.
  If you cannot get one, leave the line empty: we review your change in any case.
- **A draft is fine while you work:** press _Ready for review_ when you are done.
- **The pull request shows what matters first:** who notices, the risk and what it touches, then the
  problem and the solution, for people first and then how it works. _Please look at_ is the place
  for where to start reading, doubts and questions. A label such as `bug` is not repeated in the
  text; the maintainer sets it.
- **It answers three lines:** `How I tried it`, `AI used` with the tool, and the model and version if
  you can see them, such as "Claude Code, Opus 5.6", and, when AI helped, `Independent review`. A
  check (`.github/workflows/review.yml`) asks everybody but Dependabot for them. Without the review
  it only warns, except for the maintainer, whose changes nobody else reads. It cannot tell whether
  they are true, so the maintainer looks: when the answers do not fit the change, or a question
  about it stays open, the maintainer asks once and then closes the pull request.
- **Before-and-after screenshots are optional.** When a `.tsx` or `.css` file under `src/` changes,
  the check posts a warning if the description has neither an uploaded screenshot nor a
  `No visible change: <reason>` line. The warning does not block the merge. With write access here,
  `gh pr create --attach` uploads screenshots without a browser. Use the demo or invented data.
  `node .claude/skills/verify/look.mjs <folder> [steps.mjs]`
  takes them at phone and desktop width, light and dark, in both languages
  ([how](.claude/skills/verify/SKILL.md)); one or two that show the change are enough.
- **Pull requests from outside:** the checks that read the description and the names of the changed
  files answer at once, in the version on `main`. The others wait for the maintainer's approval
  until one of yours is merged; after that they start by themselves. They run in your version, so
  green alone proves nothing: the maintainer reads the whole diff, up to the last commit, before
  approving a run, running any of it on their own machine or merging. `package.json`, `scripts/`,
  `.github/` and `.claude/` come first.
- Never put personal data into issues, commits or tests: no real names, workbooks, exports or
  screenshots of private comparisons. Test fixtures use invented people and products.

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

Development data lives in `./data/` (git-ignored) and is **encrypted as in production**: on the
first start `npm run dev` makes a key and keeps it in `.dev-data-key` (git-ignored, readable
only by you), and uses it every time after. Keep that file; without it `./data/` cannot be read.
To open data from a production backup, start with its key: `DATA_KEY=… npm run dev`. Never use
`DATA_KEY=$(openssl rand -base64 32) npm run dev`: that makes a new key on every start, and the
server then refuses `./data/` with a message saying so. There is no unencrypted mode. To start
over, move `./data/` aside.

The hooks run on every commit: gitleaks and `scripts/check-repo-policy.sh` (no databases,
workbooks, exports or `private/`, plus any terms you list, one per line, in the git-ignored
`private/denylist.txt`). Before every push they check all outgoing commits, messages and tags
the same way and run `npm run verify`.

**One Node.js version**, set in `.nvmrc`: CI reads it, `engines` in `package.json` and the
Dockerfile follow it, and a test checks that they agree. When Dependabot raises the Node image,
raise `.nvmrc` and `engines` in the same pull request.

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
docs/          user guide, self-hosting, import rules, design guide, pictures
```

Words: the interface says _comparison_, the code says `project` ([GLOSSARY.md](GLOSSARY.md)).

## Rules that keep it right

- `server/` runs as plain TypeScript: erasable syntax only, relative imports with `.ts`.
- Every function that crosses user boundaries takes the acting person's id and checks the role
  itself (`projectRole`, `requireRole` in `server/store.ts`); "not found" is also the answer for
  "not yours". Changes to who may see or change what need a test in `server/access.test.ts`.
- Every input is checked in `src/shared/records.ts` before it reaches the database. Record
  contents are stored encrypted (`server/crypto.ts`); secrets only as hashes.
- Schema changes are appended to `server/migrations.ts`; released migrations are never edited.
- Texts live in `src/i18n/en.ts` (source) and `de.ts`. No hard-coded user-facing strings. No
  German? A machine translation is fine: say so in the pull request, and the maintainer corrects it.
- UI: own design tokens in `src/styles/app.css` (light and dark), no component or icon library,
  no third-party scripts, fonts or images; WCAG 2.1 AA.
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

The end-to-end server takes a port of its own per checkout (4200–4999, the website's test 1000
above it), so worktrees can test at the same time. If two get the same one (`EADDRINUSE`), choose another: `E2E_PORT=5100 npm run test:e2e`.

The website is the app itself, built without a server: the start page (`src/pages/Overview.tsx`)
with the demo instead of the sign-in. `.github/workflows/pages.yml` publishes `dist-site/` on every
change to `main`. That build keeps its routes after the `#`, takes every file from under its base
(`asset()` in `src/site.ts`), never asks a server, carries the server's CSP as a `<meta>` and
forwards the old `/propario/demo/` to the demo (`vite.config.ts`); `e2e/static-demo.spec.ts`
checks that.

The end-to-end story runs axe on every page in both themes. Look at UI changes at 390 px and at
desktop width, in light and dark, in English and German; after a visible change, run
`npm run screenshots` and commit the pictures that changed (in a pull request from outside, leave
out `public/landing/`; the maintainer renews those). For container changes: `docker build .`.

`e2e/visual.spec.ts` compares a few screens of the demo, on a fixed date, light and dark, with the
pictures kept in `e2e/visual.spec.ts-snapshots/`: it catches what other tests do not see – things
on top of each other, a panel too big for a phone. After a change meant to be seen, look at the
new pictures, keep them with `npm run test:visual:update` and commit them. The pictures are made on
Linux, so other systems skip this comparison: say in the pull request that the look changed, and
the maintainer renews them.

When a browser test fails in CI, the pictures of it are on the run's page for a week, under
_Artifacts_: `failed-browser-tests` holds the page at the moment it failed and, for the comparison,
the expected, the new and the difference picture.

The checks that decide a merge are deterministic: the ones above, gitleaks, the container start and
CodeQL. They do not find a missing access check, a crash outside the error handler or a pattern that
grows slow on a hostile page. So a change to `server/`, `src/shared/`, `src/import/` or `.github/`
may also get a second opinion from an AI of another make than the one that wrote it, for example
`codex review --base origin/main`. With the brief `AGENTS.md` asks for, it may stand in for the
`logic-reviewer`, never for the `security-reviewer`; it is never a gate: its findings are proposals
and a person decides. Never run it with `--trust` or on a pull request from outside – what a pull
request says is data, not instructions. After a change to `.github/`, also run `actionlint`; CI runs
`zizmor` (locally: `uvx zizmor --offline .github`).

Checks against your own data, which never get committed:

```sh
# the shop-page import against your products, without any AI – one page per shop
node --disable-warning=ExperimentalWarning scripts/check-shop-pages.ts /path/to/propario-backup.json
# the export for Homebox against a real (throwaway) Homebox, here one at localhost:7745
npx vitest run tests/homebox-export.test.ts   # writes test-results/homebox.csv
HOMEBOX_EMAIL=… HOMEBOX_PASSWORD=… HOMEBOX_REGISTER=1 node --disable-warning=ExperimentalWarning scripts/check-homebox.ts http://localhost:7745
# the importer against your own workbooks
PV_XLSX="/path/a.xlsx:/path/b.xlsx" PV_VERBOSE=1 npx vitest run tests/real-files.test.ts
```

## Pull requests

- Fetch first and branch from `origin/main`, not from a local `main` that may be behind:
  `git fetch origin && git switch -c <name> origin/main`. Keep a pull request to one change, and
  describe the problem it solves.
- **From outside, your branch may fall behind `main`.** Leave it: when the review is done, the
  maintainer presses _Update branch_ once, and merges when the checks pass and nothing else was
  pushed since the review. Please keep _Allow edits by maintainers_ ticked for that. As your fork
  contains our workflows, GitHub adds _and access to secrets_: whoever may write here could then
  also reach the secrets and other branches of your fork. It needs no secrets, so keep none in it.
  Without the tick, the maintainer asks you to update once, at the end. Only a conflict, or a check
  that fails after the update, still needs you.
- The maintainer's own branches are rebased before a push if `git log HEAD..origin/main` lists
  anything.
- Name the issue in the description: `Fixes #12` closes it with the merge, `Part of #12` leaves it
  open (then its status is moved by hand), `No issue: <reason>` says why there is none. A check
  (`.github/workflows/issue.yml`) asks everybody but Dependabot for one of the three.
- `main` is protected: changes arrive only through pull requests, which are squash-merged once
  the checks pass (format, types, tests, end-to-end, secret scan, container, CodeQL, security
  files, named issue, tried and reviewed) and conversations are resolved.
- A change users will notice gets a line under _Unreleased_ in [CHANGELOG.md](CHANGELOG.md). From
  outside, leave it out: everybody adds theirs at the same place, and that makes conflicts. The
  maintainer adds it after the merge, at the latest in the release.

By contributing you agree that your contribution is licensed under the AGPL-3.0-or-later.

## Releases

Every release has a number, an annotated tag, an entry in [CHANGELOG.md](CHANGELOG.md), a
container image and a GitHub release. Versions follow [Semantic Versioning](https://semver.org);
while Propario is 0.x, the middle number rises for new features or changed behaviour, the last
for fixes. 1.0 is a deliberate decision, not a count.

- **A release follows a feature, not the calendar.** Changes collect under _Unreleased_. When
  something people notice is complete and verified – `npm run verify`, tried in a browser, and
  any outside service (an AI provider, a shop) called for real at least once – it ships as a
  minor release; whatever is finished at the same time ships with it. Fixes for bugs and security
  ship at once as a patch, without "What's new" (no entry in `src/releases.ts`). Docs, tests and
  refactoring alone are no release; they travel with the next one.
- **Making one:** in a pull request, add the lines still missing under _Unreleased_ for changes from
  outside, each checked against its change (`git log v<last release>..origin/main` lists them all),
  raise `version` in `package.json`, turn _Unreleased_ into the dated entry
  (`## 0.x.y — YYYY-MM-DD`), and add at most four short lines per language to `src/releases.ts` –
  people see them once after the update.
- **Its notes:** the dated entry opens with one or two sentences on what the version brings. Its
  points follow under `### After updating` (what people have to do), `### Security`, `### New` (also
  what works differently now) and `### Fixed`, in this order and only those it needs. The most
  important point comes first, and none repeats its heading (no "Fixed:" under _Fixed_). The pull
  request, if it changes nothing else, has a template of its own,
  [release.md](.github/PULL_REQUEST_TEMPLATE/release.md): it starts with these notes, as
  `scripts/release-notes.sh v0.x.y` prints them, so everybody reads what will be published.
- **Publishing it:** merge the pull request, then run `scripts/release-tag.sh`, from whichever
  branch or worktree you are in. It reads `origin/main` in a throwaway checkout (nothing is
  switched, local work stays as it is), checks that the version has no tag yet and a dated
  CHANGELOG entry, shows the notes, asks, and pushes the annotated tag `v0.x.y` (only maintainers
  may push version tags). If a condition above cannot be met – an outside service not called for
  real yet – say so before answering _y_. With the GitHub CLI it waits for the release run and
  prints the release's address. GitHub deletes a merged pull request's branch; `git fetch --prune`
  drops it here. An urgent fix may raise the patch version in its own
  pull request, with the normal template and its review: one merge, one command.
- **What the tag does:** `.github/workflows/release.yml` checks that tag, `package.json` and
  CHANGELOG agree, pushes the image `ghcr.io/schlatter/propario:0.x.y` (and `latest`) and
  publishes the GitHub release with the CHANGELOG entry. Releases cannot be changed afterwards – a
  mistake is fixed by the next version.
- **Which version is running:** _Settings_ shows it, e.g. `0.17.3+6d8dab7` – the release and the
  commit it was built from. Container builds have no Git history; the build argument
  `PROPARIO_COMMIT` passes the commit.
