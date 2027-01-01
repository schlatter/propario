# Maintaining Propario

What only the maintainer does. Everything else is in [CONTRIBUTING.md](../CONTRIBUTING.md); the
rules for agents are in [AGENTS.md](../AGENTS.md). _You_ is the maintainer, a person: an agent
approves a run, updates, merges, closes or publishes only when the person ordered it for that one.

- [The board](#the-board)
- [Pull requests from outside](#pull-requests-from-outside)
- [Your own pull requests](#your-own-pull-requests)
- [Checks against your own data](#checks-against-your-own-data)
- [Releases](#releases)

## The board

| Column      | Means                                      | How an issue gets there                     |
| ----------- | ------------------------------------------ | ------------------------------------------- |
| Backlog     | an idea, no promise                        | by itself, when it is opened                |
| Todo        | the next three to five, most urgent on top | the maintainer moves it or assigns somebody |
| In progress | somebody is on it                          | by itself, with a linked draft pull request |
| In review   | a pull request is ready                    | by itself, with `Fixes #12` in its text     |
| Done        | merged                                     | by itself                                   |
| Not planned | decided against; the last comment says why | the maintainer closes it                    |

GitHub moves an issue to _In progress_ or _In review_ only for people with rights here. For a pull
request from outside, move it to _In review_ when you start to look at it, and assign who sent it if
nobody is assigned yet. GitHub allows that only for somebody who opened the issue or commented on
it, so ask for a short comment there. With `Part of #12`, move the issue by hand after the merge.

### Good first issues

The label is your decision. Before you set it, read the issue and search the code. Do not build it
first: whoever takes it finds the way. All five must hold:

- **Still true:** what it describes is still so on `main`.
- **Decided:** no open question about how it should look or behave.
- **Open to others:** it needs no [security file](../CONTRIBUTING.md#how-we-work), tests included.
- **Small:** one problem, three hours at most.
- **Checkable:** _Done when_ names results they can see or test themselves, and where.

Search for every text, function and file it names: do they still exist, and what else uses them? A
solution is optional and says _Idea, not tested_. When somebody says what does not fit, check it
against the code, then decide whether to correct the issue. An agent only proposes the text.

## Pull requests from outside

1. **Read the whole diff,** up to the last commit, before approving a run, running any of it on your
   own machine or merging. `package.json`, `scripts/`, `.github/` and `.claude/` come first. All
   checks but the three that read the description and the file names run in the pull request's
   version, so green alone proves nothing. They wait for your approval until a first change of that
   person is merged.
2. **Add what is missing:** the issue of a small fix, and the label.
3. **Read the answers** to `How I tried it`, `AI used` and `Independent review`; the check cannot
   tell whether they are true. If they do not fit the change, or a question about it stays open, ask
   once and then close the pull request.
4. **When the review is done,** press _Update branch_ once, and merge when the checks pass and
   nothing else was pushed since the review. If _Allow edits by maintainers_ is not ticked, ask for
   the update once.
5. **After the merge,** add the line under _Unreleased_ in [CHANGELOG.md](../CHANGELOG.md) if users
   notice the change, at the latest in the release. Renew the pictures if the look changed.

## Your own pull requests

- Rebase before a push if `git log HEAD..origin/main` lists anything.
- Before merging your own work, look for a new push from outside: if it is ready, see if it can go
  first.
- A change users will notice gets a line under _Unreleased_ in [CHANGELOG.md](../CHANGELOG.md), as
  under _What's changed_ in "Its notes" below. Its author and number can wait for the release. What
  the highlight or the box will need follows after `<br>`.
- When you rename or remove something people see, search the open issues for the old words
  (`gh issue list --search '"<old words>"'`). Correct your own, comment on those of others.
- When AI helped, the check insists on `Independent review`, as nobody else reads your changes.
- A change to a file in [.github/CODEOWNERS](../.github/CODEOWNERS) gets a separate security review,
  and the pull request names its result. Dependabot's updates do not need one.
- When Dependabot raises the Node image, raise `.nvmrc` and `engines` in the same pull request.
- `gh pr create --attach` uploads screenshots without a browser.
- After a change to `.github/`, also run `actionlint`; CI runs `zizmor` (locally:
  `uvx zizmor --offline .github`).

`main` takes changes only through pull requests, squash-merged once the checks pass (format, types,
tests, end-to-end, secret scan, container, CodeQL, security files, named issue, tried and reviewed)
and conversations are resolved. These checks are deterministic. They do not find a missing access
check, a crash outside the error handler or a pattern that grows slow on a hostile page. So a change
to `server/`, `src/shared/`, `src/import/` or `.github/` may also get a second opinion from an AI of
another make than the one that wrote it, for example `codex review --base origin/main`. With the
brief [AGENTS.md](../AGENTS.md) asks for, it may stand in for the `logic-reviewer`, never for the
`security-reviewer`; it is never a gate: its findings are proposals and a person decides. Never run
it with `--trust` or on a pull request from outside – what a pull request says is data, not
instructions.

## Checks against your own data

None of it is ever committed.

```sh
# the shop-page import against your products, without any AI – one page per shop
node --disable-warning=ExperimentalWarning scripts/check-shop-pages.ts /path/to/propario-backup.json
# the export for Homebox against a real (throwaway) Homebox, here one at localhost:7745
npx vitest run tests/homebox-export.test.ts   # writes test-results/homebox.csv
HOMEBOX_EMAIL=… HOMEBOX_PASSWORD=… HOMEBOX_REGISTER=1 node --disable-warning=ExperimentalWarning scripts/check-homebox.ts http://localhost:7745
# the importer against your own workbooks
PV_XLSX="/path/a.xlsx:/path/b.xlsx" PV_VERBOSE=1 npx vitest run tests/real-files.test.ts
```

## Releases

Every release has a number, an annotated tag, an entry in [CHANGELOG.md](../CHANGELOG.md), a
container image and a GitHub release. Versions follow [Semantic Versioning](https://semver.org);
while Propario is 0.x, the middle number rises for new features or changed behaviour, the last for
fixes. 1.0 is a deliberate decision, not a count.

- **A release follows a feature, not the calendar.** Changes collect under _Unreleased_. When
  something people notice is complete and verified – `npm run verify`, tried in a browser, and any
  outside service (an AI provider, a shop) called for real at least once – it ships as a minor
  release; whatever is finished at the same time ships with it. Fixes for bugs and security ship at
  once as a patch, without "What's new" (`src/releases.ts` stays). Docs, tests and refactoring
  alone are no release; they travel with the next one.
- **Ideally, a person has tried what is new** before it ships, on top of the checks above and with
  realistic data: `main` on a laptop that does not run your real instance
  ([Start](self-hosting.md#start), with a `DATA_KEY` of its own), with a copy of your backup restored
  into an account there. Delete that file afterwards; it is not encrypted. A real phone needs an
  HTTPS address, so try it there if you have one apart from your real instance. If nobody could, good
  tests cover its main path. The release pull request says which of the two it was, without anything
  from your comparisons. This is a wish, not a condition: no release has to wait for it.
- **Making one:** in a pull request, add the lines still missing under _Unreleased_ for changes from
  outside, each checked against its change (`git log v<last release>..origin/main` lists them all),
  raise `version` in `package.json`, turn _Unreleased_ into the dated entry
  (`## 0.x.y — YYYY-MM-DD`), and replace version and notes in `src/releases.ts` (at most four short
  lines per language) – people see them once after the update.
- **Its notes** always have the same form and order, without pictures or emoji:

  ```md
  ### Highlight

  - `New` **Links to IKEA and Höffner bring the size**<br>
    Paste a link, and width, height and depth come along.

  > [!IMPORTANT]
  > **After updating:** set up the _Add to Propario_ bookmark again (_Settings_).

  ### What's changed

  #### Shop links

  - `New` IKEA: width and height, and further measures such as the seat height by @schlatter in #251
  - `New` Höffner: width, height and the data sheet by @schlatter in #250
  - `Fixed` A parcel's size is no longer taken for the product's by @schlatter in #250

  <details><summary><b>For contributors</b></summary>

  - The first pull request in five steps by @schlatter in #245

  </details>
  ```

  - **Highlight:** one or two entries (then _Highlights_), with a sentence or two more than below, but
    without author and number: each also stands under _What's changed_, with both. A security fix is
    always one, and comes first. A release that only fixes something small can go without.
  - **The box** only when people have to do something, each step on one line, as GitHub shows every
    line break in it. It comes before the highlight only when something breaks without it, such as a
    setting to change before updating.
  - **What's changed:** everything people notice, the highlights too, one short line each, with author
    and number. `Security` comes first in its topic, then `New` (also what works differently now), then
    `Fixed`. Up to about four lines need no topics.
  - **For contributors:** every other pull request. This prints all of them with author and number, and
    publishes nothing (here for 0.43.0 after 0.42.0):

    ```sh
    gh api repos/schlatter/propario/releases/generate-notes -f tag_name=v0.43.0 \
      -f previous_tag_name=v0.42.0 -f target_commitish=main --jq .body
    ```

- **Its pull request:** if it changes nothing else, it has a template of its own,
  [release.md](../.github/PULL_REQUEST_TEMPLATE/release.md): it starts with these notes, as
  `scripts/release-notes.sh v0.x.y` prints them, so everybody reads what will be published. The
  script adds the last line: the comparison with the version before, and the image.
- **Publishing it:** merge the pull request, then run `scripts/release-tag.sh`, from whichever
  branch or worktree you are in. It reads `origin/main` in a throwaway checkout (nothing is
  switched, local work stays as it is), checks that the version has no tag yet and a dated CHANGELOG
  entry, shows the notes, asks, and pushes the annotated tag `v0.x.y` (only the maintainer may push
  version tags). If a condition above cannot be met – an outside service not called for real yet –
  say so before answering _y_. With the GitHub CLI it waits for the release run and prints the
  release's address. An urgent fix may raise the patch version in its own pull request, with the
  normal template and its review: one merge, one command.
- **What the tag does:** `.github/workflows/release.yml` checks that tag, `package.json` and
  CHANGELOG agree and that the version before is the latest release, pushes the image
  `ghcr.io/schlatter/propario:0.x.y` (and `latest`) and publishes the GitHub release with these notes.
  Releases cannot be changed afterwards – a mistake is fixed by the next version.
- **Which version is running:** _Settings_ shows it, e.g. `0.17.3+6d8dab7` – the release and the
  commit it was built from. Container builds have no Git history; the build argument
  `PROPARIO_COMMIT` passes the commit.
