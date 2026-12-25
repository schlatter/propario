---
name: verify
description: Look at a change in the running app, on its demo, at phone and desktop width, light and dark, English and German. Use after a change people see in Propario and before it is called done, instead of writing a browser script from scratch. Not for the test suite (`npm run verify`).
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

What it cannot show:

- **Anything behind the sign-in** (accounts, sharing, sync, pictures on the server): extend
  `e2e/journey.spec.ts`, which has virtual passkeys, and run `npm run test:e2e`.
- **Data the demo does not have:** give the demo the data first (`src/demo.ts`).
- **How an iPhone behaves** (zoom into fields, interrupted drags): say it needs a real device.

If this file steered you wrong, correct it in the same change.
