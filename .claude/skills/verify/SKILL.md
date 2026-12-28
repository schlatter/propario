---
name: verify
description: Look at a change in the running app, on its demo, at phone and desktop width, light and dark, English and German. Also takes the pictures before and after for a pull request and uploads them. Use after a change people see in Propario and before it is called done, instead of writing a browser script from scratch. Not for the test suite (`npm run verify`).
---

# Look at a change in the running app

Skip this for a change nobody sees (server only, tests, docs) and say so.

1. If `node_modules` is missing: `npm ci`.
2. Write the way to the changed view as a small steps file **in the scratchpad**, not in the
   repository. The demo's list of comparisons is already open:

   ```js
   export default async (page, { lang, width }) => {
     await page.getByRole('link', { name: lang === 'de' ? /Sideboard/ : /Living-room sideboard/ }).click()
     await page.getByRole('tab').first().waitFor()
   }
   ```

   Names people see are in `src/i18n/en.ts` and `de.ts`; `e2e/visual.spec.ts` shows more ways
   through the app. Look a name up inside its panel or dialog: a menu entry and its button can
   share the same words. End with a `waitFor` on what the change should show, so a wrong view fails.

3. `node .claude/skills/verify/look.mjs <scratchpad>/look <steps.mjs>` (a few seconds). It starts
   its own server on a free port with throwaway data and exits 1 on a page wider than the screen,
   a page error or a console error.
4. Have the pictures looked at, with what they should show, and fix what is wrong.
5. Report what was looked at and what was not.

## Show it in the pull request

Only when the person ordered the pull request: an upload is public, and may stay so.

1. **Before:** the same view from a throwaway copy of the commit your branch started from. Leave out
   a `waitFor` on something only the change shows. Run this as one command, from the root of the
   repository, with full paths, and not while `npm run dev` or another look is running here:

   ```sh
   from=$(git merge-base origin/main HEAD) && base=$(mktemp -d) &&
     git archive "$from" | tar -x -C "${base:?}" &&
     if git diff --quiet "$from" -- package-lock.json; then ln -s "$PWD/node_modules" "$base/node_modules"; else (cd "$base" && npm ci); fi &&
     (cd "${base:?}" && node .claude/skills/verify/look.mjs <scratchpad>/before <scratchpad>/steps.mjs)
   rm -r "${base:?}"
   ```

   It must print `No problems`: the exit code is only that of `rm`.

2. **Choose** one or two pairs that show the change, the same view and size on both sides; usually
   `390-en-light.png`. When `cmp` finds no difference, the view or the commit is wrong. Have each one
   looked at first: only the demo or invented data.
3. **Upload** (`gh` 2.99 or later, signed in as somebody with write access; a workflow's token cannot).
   Push the branch. Put the pictures next to the text file, name them in the table of the template,
   and attach them; `gh` puts the uploaded address in place of each path:

   ```md
   | ![Before: what to see](./before.png) | ![After: what to see](./after.png) |
   ```

   ```sh
   gh pr create -R schlatter/propario --head <branch> --title '…' --body-file <scratchpad>/pr.md --attach <scratchpad>/before.png --attach <scratchpad>/after.png
   ```

   An error can come after the pull request was opened: look for it before trying again. If a
   picture is missing, run `gh pr edit <n> -R schlatter/propario --body-file <scratchpad>/pr.md` with every
   `--attach` again.

4. **Check** that `gh pr view <n> -R schlatter/propario --json body` holds a
   `https://github.com/user-attachments/assets/` address for each picture and no `./` path.

## What it cannot show

- **Anything behind the sign-in** (accounts, sharing, sync, pictures on the server): extend
  `e2e/journey.spec.ts`, which has virtual passkeys, and run `npm run test:e2e`.
- **Data the demo does not have:** give the demo the data first (`src/demo.ts`).
- **How an iPhone behaves** (zoom into fields, interrupted drags): say it needs a real device.

If this file steered you wrong, correct it in the same change.
