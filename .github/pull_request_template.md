Fixes #

<!-- The issue's number. Only one step of it: "Part of #12". None, such as a typo or a release: "No issue: <reason>".
What a label already shows, such as "bug", needs no words. -->

| Who notices | Risk | Touches |
| ----------- | ---- | ------- |
|             |      |         |

<!-- For example: | Everybody who restores a backup | **High:** data can be lost | Saved data, a screen | -->

### Problem

<!-- What went wrong or was missing? One or two sentences. -->

### Solution

<!-- What is different now, in one or two sentences anybody understands. -->

**How it works:**

<!-- For somebody who is about to read the code: the approach and why this one, the main files or
functions, and changes to stored data, the API or dependencies. Three to six lines or points. -->

<details>
<summary><b>Before and after (optional)</b></summary>

| Before | After |
| ------ | ----- |
|        |       |

</details>

<!-- If screenshots help show the change, drag a picture into each cell at phone width, from the demo or with invented data.
With write access, `gh pr create --attach` uploads them too (.claude/skills/verify/SKILL.md).
You can delete this fold if you have no screenshots. If the screen looks the same, you can explain why with "No visible change: <reason>". -->

### Please look at

<!-- Where to start reading, what you are unsure about, and any question or note for the maintainer.
A suspected vulnerability does not belong here: report it privately (SECURITY.md).
Nothing special: delete this section. -->

### Tried and reviewed

- **How I tried it:**
- **AI used:**
- **Independent review:**

<!-- Answer on the same line; a check asks for it.
How I tried it: where (phone, browser, server) and what you saw. If the issue has "Done when" points, go
through them and name, on the same line, any you did not check.
AI used: "none", or the tool, and the model and version if you can see them, such as "Claude Code, Opus 5.6".
Independent review, when AI helped: who or which AI that did not write the change, what it found, what you did about it.
One round is enough. From outside: if you cannot get one, leave it empty; the maintainer reviews your change anyway.
Maintainer, when it touches a file in .github/CODEOWNERS, one more: "- **Security review:** <verdict, what was found>". -->

> [!NOTE]
> **Known limits:**

<!-- What it does not do, or what you left as it is, and why. Nothing: delete the box. -->

### Before you send it

<!-- Tick what is true and delete what does not apply.
From outside: keep "Allow edits by maintainers" ticked. If your branch falls behind main, leave it: the maintainer
updates it once, when the review is done. The maintainer also writes the line in CHANGELOG.md. -->

- [ ] A new test fails without this change
- [ ] Saves or loads data: I tried what happens when it stops halfway or offline
- [ ] Changes a screen: I looked at it on phone and desktop, light and dark, English and German
- [ ] Changes who may see or change what: `server/access.test.ts` covers it
- [ ] The guide says what people will notice, and so does `CHANGELOG.md` (_Unreleased_; not from outside)
- [ ] It holds no personal data or secrets: no real names, workbooks, databases or private pictures
