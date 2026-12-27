## What and why

<!-- One or two sentences. -->

Fixes #

<!-- The issue's number. Only one step of it: "Part of #12". None, such as a typo or a release: "No issue: <reason>". -->
<!-- Maintainer, when it touches a file in .github/CODEOWNERS: "Security review: <verdict, what was found>". -->

## Tried and reviewed

How I tried it:
AI used:
Independent review:

<!-- Answer on the same line; a check asks for it.
How I tried it: where (phone, browser, server) and what you saw.
AI used: "none", or which tool, for what.
Independent review, when AI helped: who or which AI that did not write the change, what it found, what you did about it. -->

<!-- A screen changed? Drag in a picture from before and one from after, at phone width, from the
demo or with invented data. Nothing to see: "No visible change: <reason>". -->

## Checklist

- [ ] `npm run verify` passes (format, types, unit tests, end-to-end story)
- [ ] Changes to who may see or change what have a test in `server/access.test.ts`
- [ ] New texts exist in `src/i18n/en.ts` and `src/i18n/de.ts`
- [ ] Looked at in a browser at 390 px and desktop width, light and dark
- [ ] No personal data, real workbooks, databases or secrets in the diff
- [ ] A line under _Unreleased_ in `CHANGELOG.md` if users notice the change
