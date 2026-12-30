# Propario – vision, mission and design guide

The short version of what Propario wants to be and how it looks and speaks. Read it before
changing the interface, its texts or the logo. When something here and the code disagree, fix
one of them.

## Vision

**Every bigger purchase becomes a good decision – on your own or together – without spreadsheet
chaos, without advertising, and without anyone else owning your data.**

## Mission

**Propario turns scattered links, data sheets and opinions into one clear comparison: set your
requirements, compare the candidates quickly and calmly, and decide – alone or with the people
it concerns. Self-hosted, private, fast and accessible – and with as little effort as possible.**

## What we hold to

1. **Real problems first.** A feature exists because someone deciding a purchase needs it, not
   because it is possible. Fewer, better things.
2. **Intuition before explanation.** Before adding help, simplify the task: remove unnecessary
   choices, use familiar controls, keep clear labels, put actions where people expect them. Explain
   only what remains. Before someone acts, always say what is shared, what leaves the instance and
   what cannot be undone. Show what a guess rests on.
3. **Calm over clever.** The interface shows facts and lets people judge. Calm before complete: most
   people find many details at once too much, so show what is needed now, and the rest on request.
   No dark patterns, no nudging, no affiliate links. Playful comparing is welcome, but never reward
   continued use, create urgency or steer a purchase.
4. **Private by default.** Data stays on the instance, encrypted at rest, shared only on purpose.
   No third-party scripts, fonts or tracking ([SECURITY.md](../SECURITY.md)).
5. **Quality you can check.** Every change is tested; accessibility (WCAG 2.1 AA) is tested
   automatically; nothing is "done" before `npm run verify` passes.
6. **Simple to run and to read** (KISS). One small server, one database, no services around it.

## Brand

- **Name:** Propario – a blend of the Latin _productum_ (product) and _comparare_ (to compare).
  Written with a capital P, never in capitals, never with a tagline glued to it.
- **Line:** _Compare faster, decide better._ The same words everywhere – the start page's title,
  the README, the website, the app's manifest; translations take theirs from
  `overview.title` in their language file.
- **Character:** a well-made tool – precise, calm, friendly, a little warm. It feels like a
  good workbench, not like a shop and not like a finance app.

### Logo

A **P whose bowl is a magnifying glass**: looking closely before deciding. The handle is set
apart in amber – the find.

- One drawing for everything: [`scripts/icons.ts`](../scripts/icons.ts) writes the favicon
  (also shown in the top bar) and all app icons. Change the logo there, never by hand.
- Always on its petrol tile; the P is white, the handle amber, starting right at the ring.
- Do not recolour, outline, rotate, add effects or put text inside the tile. Minimum size 16 px.
- Next to the name the tile stands left of "Propario", set in the display face.

## Colour

Two colours carry the brand, exactly as in the logo. The tokens live in
[`src/styles/app.css`](../src/styles/app.css) for light and dark; components use tokens only,
never hex values (exceptions: pictures sit on white, the gallery is always dark).

| Role                  | Token                                    | Light     | Dark      | Used for                                                                          |
| --------------------- | ---------------------------------------- | --------- | --------- | --------------------------------------------------------------------------------- |
| **Petrol** – Propario | `--brand`                                | `#1f7a80` | `#5cbcc1` | primary buttons, where you are (navigation, steps), active filters, the shortlist |
| **Amber** – the find  | `--accent`                               | `#f2b33d` | `#f2b33d` | the decision, what is new, what differs, what needs a look                        |
| Met / not met / open  | `--pass`, `--fail`, `--unknown`          |           |           | only the result of a requirement check (red: destructive actions; green: bought)  |
| Neutrals              | `--bg` … `--ink`, slightly petrol-tinted |           |           | everything else                                                                   |
| Deep petrol           | `--brand-deep`                           | `#0f4a4f` | `#0e4448` | only the start page's bands (with `--brand-deep-ink`, `-muted`, `-text`, `-card`) |

Rules:

- **Petrol acts, amber points out.** If it can be clicked to do something, it is petrol. If it
  marks something as special, it is amber. Never both on one element.
- **Medals and confetti** are the one exception: gold, silver and bronze (`--medal-*`) mark the
  first three places from the duels, always with the number, and confetti (`--confetti-*`) falls
  once when a tournament has its winner. Nothing moves where reduced motion is asked for.
- **On a deep band** petrol cannot act: the main action is white (`--brand-deep-card`), the
  others are outlined in white, and petrol as text is `--brand-deep-text`. Cards on a band (the
  sign-in, the commands) keep their own look.
- **Amber is rare.** At most a few amber marks per screen; amber text uses `--accent-text`,
  text on amber uses `--accent-ink`.
- **Green, red and grey mean met, not met, unknown.** Green also marks what was bought, with its word. Red also marks a thumb down: both speak
  against a product. Missing data is grey, never red, unless a requirement asks
  for the field to be filled in. A thumb up is petrol, neutral grey; a
  favourite is a petrol star.
- **Contrast:** text at least 4.5 : 1, icons and lines that carry meaning at least 3 : 1, in
  both themes. Check new colour pairs before using them.
- Light, dark and "like the device" are equal; design and check both.

## Type

- **Bricolage Grotesque** (display): page and section titles, the name, big numbers. Bold,
  used sparingly.
- **Public Sans** (interface): everything else; tabular figures where numbers line up.
- Both are served from the instance, never from a font service. No third face.
- **Type scale (px): 11, 12, 13, 14, 16, 18, 20, 28, 36, 48, 64.** 14 is the body, 12 and 13 the
  small and dense text (tables, notes), 11 only for tiny labels, 16 to 28 for titles, 36 and up
  for big numbers and monograms. Titles that grow with the screen use `clamp()`.

## Shape, space, imagery

- Radius 10 px for surfaces, 6–8 px for controls, round only for dots and avatars.
- Borders separate, shadows only for things that float (menus, dialogs, the drawer, the start
  page's pictures over its bands).
- Touch targets 44 px; generous white space over extra lines and boxes.
- **Spacing scale (px): 1, 2, 4, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64, 80.** For gaps, padding
  and margins, in the CSS and in inline styles. 1 is a hairline only (a pill's top and bottom, the
  seam between segments); 80 keeps room for the floating button. Between two steps, take the
  larger one.
- Both scales are checked by `tests/design-scale.test.ts`, which reads them from this page. A value
  outside them fails the test: use a step, or change the scale here on purpose.
- Product pictures are the stars: on white, uncropped, never tinted.
- The demo's pictures are drawn by [`scripts/demo-pictures.ts`](../scripts/demo-pictures.ts):
  invented products as studio shots in vector – no photo of a real product is shipped. Change
  them there, never in the SVGs.
- Icons are our own simple line glyphs ([`src/ui/Glyph.tsx`](../src/ui/Glyph.tsx)); no icon
  library, no emoji as icons.
- The README's pictures ([`scripts/readme-art.ts`](../scripts/readme-art.ts)) may use fuller
  symbols – our own drawings on a 24 grid with stroke 2 and round ends; never copied from an icon
  set (that would need its license notice). A README stands on its own; the app keeps its glyphs.
  Change them there, never in the SVGs. The start page (`src/pages/Overview.tsx`), which is also
  the website, tells the README's story and draws with the same symbols, kept in one place:
  [`src/shared/symbols.ts`](../src/shared/symbols.ts).

## Patterns

Where things go, so a new screen looks like the others without deciding it again.

**A page**

Every page has the same frame; a new page fills it instead of inventing its own.

- Top left the title (with its count where there is one); top right the one main action, then ⋯
  with the rest (export included). Nothing above the title, no intro paragraph below it.
- Then the toolbar in one row: search, filter, sort, view. Then the data.
- Bottom right, floating, the AI button where one's own AI can help with this page's data
  (`find-ask`). It is optional: the page works without it. Left of it, in a comparison's table, a
  round plus button adds a product: the one action repeated there, because long tables scroll its own away.
- Many things of one kind are a **table**: one row each, dense, so a phone shows a dozen. Cards
  only where the picture decides, and then compact, two side by side on a phone. Where both make
  sense, a view switch next to the sort, cards first.

**Text on screen**

People scan, they do not read. The interface shows facts; the help explains them on request.

- **Symbols, marks and numbers before sentences.** A state is a dot, a tag or a coloured edge;
  a date is a column; a count is a number. Never a sentence that a column could hold.
- **At most one short sentence in the flow** (120 characters, in every language), and only when
  the page cannot be understood without it. An empty state says what to do in one sentence.
- **First make the explanation unnecessary** ("Intuition before explanation" above). Only what is
  still needed and longer goes behind ⓘ ([`src/ui/InfoTip.tsx`](../src/ui/InfoTip.tsx)) next to the
  title or the field, or into the `title` of the action it explains. Its key ends in `Hint`
  (or `info`). The full story belongs in `docs/user-guide.md`, not on the screen.
- **Said in sight, where someone acts:** what is shared, what leaves the instance and what cannot be
  undone. ⓘ may add details, but nobody has to open it to know. Nothing essential stands only in a
  `title`: a phone does not show it.
- `tests/text-length.test.ts` holds every text to this: a longer one fails unless its key ends
  in `Hint`/`info`/`Prompt`. Texts that were longer before the rule are listed there to be
  shortened; the list only shrinks.

**Actions**

- **One main action in sight.** A bar, a card or a row shows the one action most people come for
  (petrol). Everything else goes into ⋯ ([`src/ui/Menu.tsx`](../src/ui/Menu.tsx)). Examples: the
  comparison's top bar, a comparison's card, the selection bar.
- **Order in a ⋯ menu:** the usual actions first, then Export (one entry that opens its formats,
  [`src/ui/ExportChoice.tsx`](../src/ui/ExportChoice.tsx)), then a line, then Delete in red as the
  last entry. Delete always asks first.
- **Closing or clearing is a ✕ at the end** of its bar, or at the top right of a drawer, panel or
  dialog (`CloseButton` in [`src/ui/Dialog.tsx`](../src/ui/Dialog.tsx)). A dialog that is only looked at has no
  second button for it at the bottom. One that saves or asks something keeps its words, such as
  _Cancel_ and _Save_.
- **Only what can be done is offered.** An action that is impossible right now is hidden (a viewer
  sees no Delete); one that needs one more step stays visible but disabled (Compare with one
  product selected).

**Symbols and labels**

- **Icons before text.** Where an action has a clear, familiar symbol, a header, a row or a tight bar
  shows the symbol alone. Menus, and the main action where there is room, show symbol and words.
  Where no symbol is clear, the words stay: a phone has no tooltip to explain a guess.
- **What looks familiar is understood.** Before drawing a new glyph, look how
  [Lucide](https://lucide.dev) shows that meaning, and draw ours after the same idea.
- **A label is short:** what happens and to what, about 25 characters in every language. The rest
  goes into its `title`, behind ⓘ, or into the dialog that follows.
- **How to touch something is shown, not written:** symbols on the thing itself, for a moment, gone
  at the first touch (`GestureHint` in the 3D view).
- **One symbol, one meaning,** everywhere: a balance compares side by side, crossed swords start a
  duel, ⋯ holds more, ✕ closes, clears or takes an entry out of a list, a funnel filters, the
  columns symbol chooses columns, two arrows in a circle fetch again from the shop page, a brick asks Brickset about a LEGO set, a ruler
  is the dimension drawing, a cube 3D, a large picture above small ones the main picture, a star a
  favourite or a rating, a flat hook takes a step or a verdict back, an arrow to the right opens, the arrow down exports or downloads, the bin deletes something for good. A new meaning gets a new glyph in [`src/ui/Glyph.tsx`](../src/ui/Glyph.tsx), never
  a symbol already in use.
- **A button with only a symbol still has a name:** `aria-label` and `title` with the same words
  the wide screen shows (`hide-narrow` hides only the visible text). The accessible name contains
  the visible text, so voice control finds it.
- **On a phone, a button in a bar hides its words only where the symbol is clear on its own;** on a
  wide screen the main action shows its words too. Menu entries always have symbol and words.

**Menus, bars and dialogs**

- **A menu never gets cut off.** Inside something that clips (a card, a table cell, a bar at the
  bottom) it opens `floating`; it then opens where it fits and scrolls if it is taller than the
  room.
- **A bar that appears with a selection** floats at the bottom, says how many are selected and
  shows progress in place of that count while something runs.
- **Text in a menu is ordinary text,** whatever the colour of the bar it opens from.

**Phone (up to 600 px)**

- Touch targets 44 px, the toolbar in one row, the page never scrolls sideways.
- A table may scroll sideways inside its box. Its first columns stay; the product column folds to
  its pictures while the table is scrolled.
- Room goes to the data: tables run from edge to edge, headers stay short.
- Anything positioned inside a scrolling box (screen-reader texts included) has a positioned
  ancestor inside that box, or it stretches the page.

## Voice

- Plain, short, friendly. Say what happens: "Add product", "3 added, 1 updated".
- **Like a person writes, not like a generator.** Concrete over grand: a real purchase, a real
  annoyance (the spreadsheet, the thousand tabs). Commas, colons and full stops, no dashes as
  punctuation in what people read first (start page, README, website). They make a text look
  machine-written. A dash stays where it means "none" in a table or a range like 10–15.
- **Languages:** English is the source – of every text (`src/i18n/en.ts`), the docs and the code.
  German is the first translation (`src/i18n/de.ts`) and addresses people informally.
- Name things as people know them: _comparison_, _product_, _requirement_ – not the code's
  words ([GLOSSARY.md](../GLOSSARY.md)).
- **One action, one name.** The same action has the same label and symbol wherever it appears –
  "Update details" in the details and for several products, "Duplicate", "Delete", "Add
  picture". People recognise it at once, and one text key means one place to change:
  reuse the existing key (`common.*` for actions found in several places) instead of adding a
  second one with the same words. Buttons of one bar share one style.
- Errors say what went wrong and what to do. No blame, no exclamation marks, no jokes in
  error messages.
- Never claim more than we know: a guess is shown as a guess, missing data as missing. A guess
  from people's verdicts (the taste) says what it rests on ("3 of 4") and appears only from a
  minimum of products, so a single product never becomes a preference.

## Checklist for a change people see

- [ ] Solves a real problem; nothing added that is not needed.
- [ ] Works without opening ⓘ: what needed explaining was made simpler first.
- [ ] Uses tokens; petrol acts, amber points out; check colours only for checks.
- [ ] Follows the patterns: the page's frame, one main action in sight, the rest in ⋯, symbols
      keep their meaning.
- [ ] Short: lists of many are tables, states are symbols, at most one sentence in the flow,
      the rest behind ⓘ.
- [ ] Light and dark, 390 px and desktop, English and German looked at.
- [ ] Keyboard, screen reader labels and contrast fine (`npm run verify` runs axe).
- [ ] Texts plain and in both languages; an action that exists elsewhere uses its label and key.
- [ ] A line in `CHANGELOG.md` (from outside, the maintainer adds it).
