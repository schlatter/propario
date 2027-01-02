---
name: user-test
description: Look at the app with fresh eyes. Agents play a first-time and a long-time user with real tasks in the running app, a strong independent reviewer tries to refute what they found, and one short report says what is wrong and where people get stuck. On request only, before a release or after a larger redesign.
argument-hint: '[first-time] [long-time] [what to look at this time]'
disable-model-invocation: true
---

# User test

People to play: $ARGUMENTS (`first-time`, `long-time` or both; empty: both).

It finds what tests and reviews of a change cannot: where a person gets stuck, and what the app says
wrongly on the way. For one change use `verify`, for rules in the code the `logic-reviewer`.

**Cost,** measured: 160k to 220k tokens for the first-time user, 260k to 330k for the long-time user,
270k to 350k for the reviewer (Opus). Say so in one line before you start.

## 1. Fresh eyes

The same person with the same tasks finds the same things. Before each run, look at "Runs" at the end
and change, in `people/`:

- **What is bought,** and the links: one shop that gives everything, one with very long titles, one
  product without a link. Real pages, each read once.
- **Two or three areas** the last runs did not touch: importing a table, working with an AI, swipe and
  duel with two people, size comparison and 3D, _Bought_ and a replacement, pictures, settings, a guest
  becoming an account, restoring a backup, LEGO.
- **The screen or language,** now and then: the newcomer on a computer, English, dark. Besides
  `people/`, set it in the run folder once the server is ready, for the reviewer too: `contextOptions`
  in `first-time.json` (`"locale": "en-GB"`, `"colorScheme": "dark"`).

Tasks say what the person wants, never where it is or what it is called in the app. What changed since
the last run (`CHANGELOG.md`) belongs into a task, without saying that it is new.

## 2. Serve the app

1. `git status --short` and `git rev-parse --short HEAD`: note the commit, and uncommitted app changes.
2. `npm ci` if `node_modules` is missing, then `npm run build`, always: an old build tests an old app.
3. `ls ~/.playwright/cli.config.json` must find nothing, and `env | grep -cE
'^(PLAYWRIGHT_MCP_|PWTEST_)'` must print 0: such settings can bring a real browser's saved data
   into the test. Otherwise stop and tell the person, without printing the values.
4. **Run id:** date, commit and a few random letters, such as `0102-3efab21-x7k`. It is part of every
   folder and session name, because opening a session under a name in use closes the other one. Run
   folder: `/tmp/propario-user-test/<run id>/`.
5. For each person and for the reviewer, in the background, a server of its own:
   `exec node --disable-warning=ExperimentalWarning .claude/skills/user-test/serve.mjs <run folder>/<name>`.
   It prints `Ready`, the address and an invitation after about ten seconds. Keep the task's id. It is
   the production server with throwaway data: Ada's year with Propario (`seed.mjs`).

## 3. Play

One background `Agent` per person, at the same time: `subagent_type: "general-purpose"`, `model:
"sonnet"`. The prompt holds only this, with absolute paths:

> Read `<repo>/.claude/skills/user-test/tester.md` and
> `<repo>/.claude/skills/user-test/people/<person>.md`, and nothing else in the repository. Be this
> person. Repository: `<repo>`. Address: `<address>`. Invitation: `<invitation>` (first-time only).
> Config: `<run folder>/<person>/<person>.json`. Session: `ut-<person>-<run id>`. Your folder:
> `<run folder>/<person>/shots`.

Add nothing about the app, known problems or what you hope to learn: the tester would find what it was
told. If tasks were not tried, let the same agent finish them in a new session on the same server.

Meanwhile look at what the servers printed (lines without `[audit]`) and at `auto/console*.log` in the
run folder: an error nobody noticed is a finding too.

## 4. Review

Write **all** findings into `<run folder>/findings.md`, one line each with an id, also the opinions and
those you would drop, without your view of them. Save the issues:
`gh issue list --state all --limit 1000 --json number,title,state,labels,author,body > <run folder>/issues.json`.

Then one new agent, `model: "opus"`, on its **fresh** server (the testers changed their data):

> Read `<repo>/.claude/skills/user-test/reviewer.md` and do what it says. Repository: `<repo>`. Findings:
> `<run folder>/findings.md`. Issues: `<run folder>/issues.json` (large: query it with `jq`). Address:
> `<address>`. Invitation: `<invitation>`. Configs: `<run folder>/review/long-time.json` and
> `first-time.json`. Sessions: `ut-review-a-<run id>` and `ut-review-p-<run id>`. Your folder:
> `<run folder>/review`.

Check its names of files, functions and texts yourself before you pass them on. Where you disagree, say
so in the report.

## 5. Report

Write `<run folder>/report.md`, at most about 60 lines, and show the person the verdict and the
findings:

- **Verdict:** two or three sentences a non-engineer understands.
- **Findings,** worst first: what the person wanted, what happened, who loses what, the reviewer's
  verdict. None is a valid result.
- **Dropped:** one line with the reasons (decided so, petty, tracked).
- **Tasks** that were blocked or needed a detour, and **what went well:** three lines at most.
- **Limits:** commit, language, screens. Always: agents in Chromium that had the project's notes in
  view, so no proof of what a real newcomer understands. Not tested: Safari, a real phone, a real
  passkey prompt, screen readers, a real proxy.

**Issues only when the person orders them,** by the rules in `AGENTS.md`: one per cause, in the sections
of `.github/ISSUE_TEMPLATE/task.yml`, checked with `scripts/check-repo-policy.sh --text`, and only
with what was seen. Spell out the path of each `--body-file`. A suspected vulnerability goes to the
person alone, and not into "Runs" either.

## 6. Clean up and learn

Also when a step failed: close this run's sessions (`npx playwright cli -s=<session> close`) and stop
each server by its task id. Never use `pkill`, `close-all` or `kill-all`: other sessions may be testing
too. Leave the run folder.

Then add a line to "Runs", and correct this skill where it misled somebody: a finding that only the
invented data caused is a fault in `seed.mjs`, a task nobody could understand one in `people/`.

## Runs

| Date and commit     | People and purchase                                                                              | Areas                                                                                                                            | Result                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 2027-01-02, 3efab21 | Lin, phone: headphones. Ada, computer then phone: a sofa.                                        | Joining, links, requirements, side by side, decision, guest link, order, return, sharing, backup, phone                          | 22 findings: 13 in 10 issues (#353 to #362), 1 comment (#268), 8 dropped   |
| 2027-01-02, 94505d9 | Lin, phone, English, dark: a desk. Ada, computer then phone: lamps, sofa, a new washing machine. | Shop that refuses, size and 3D, swipe, AI answer, guest, table import, pictures, replacement, export, access taken back, restore | 31 findings: 12 in 10 issues (#366 to #375), 7 already tracked, 12 dropped |
