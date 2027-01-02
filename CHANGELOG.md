# Changelog

What each version can do. Newest first. Versions follow [Semantic Versioning](https://semver.org):
while Propario is 0.x, the middle number goes up for new features or changed behaviour, the last
for fixes. See "Releases" in [docs/maintaining.md](docs/maintaining.md).

## Unreleased

- Fixed: Escape in a field of a product's details no longer closes them together with what you typed. The first
  Escape takes the text back, the next one closes the details.
- Fixed: a cell that was only opened and left again no longer overwrites what somebody else changed in it meanwhile.
- Fixed: _Try again_ after a change that was not saved no longer puts it over a newer one of the same value.
- Fixed: on a phone, _Side by side_ and a product's details leave room for the values, also when a shop's name is a
  whole sentence. The name takes at most three lines, and in _Side by side_ the picture scrolls away.
- Fixed: a value with a unit of its own is converted into the unit of its field. Typed or from a table, _1.95 m_ was
  saved as 1.95 cm and _850 g_ as 850 kg. What cannot be converted, such as 3 kg for a height or 24 inches in a field
  in cm, stays text, and no requirement, filter or calculation takes it for a number of the field. That holds for
  such texts already there, too: give the field its unit, and _60 cm_ counts again.
- Fixed: no return deadline is pointed out any more for something that is still on its way or no longer in use. For an
  order, the return and warranty dates are suggested once it has arrived.
- New: bring back one comparison from a backup. _Add comparisons_ lists what is in the file, and only those that are
  no longer there are ticked.
- Fixed: after _Replace my comparisons_, what others share with you is no longer there twice, and products keep the day
  they were found instead of counting as new. Before it starts, you see which comparisons others lose access to.
- Fixed: _Replace my comparisons_ keeps the previous ones when the file lacks fields or requirements that something in
  it needs.
- Fixed: whoever may only view a comparison sees its values as text. Fields, buttons and menu entries whose change would
  be refused are gone; verdicts, stars, swiping and duels stay.

## 0.45.0 — 2027-01-02

### Highlights

- `New` **Side by side: change your choice without starting over**<br>
  Back in the table, the products you compared are still selected. Taking one out is no step for the back button any
  more, and the large view of a picture has the menu _Edit picture_.
- `Fixed` **What you change is kept, also on a slow connection**<br>
  Quick changes one after the other no longer overtake each other. Signing out waits until they are saved, and the
  browser asks before closing while one is not sent.

> [!IMPORTANT]
> **Before updating from version 0.1:** update to 0.44.0 first and move your comparisons there under _Backup_. This version no longer offers it.

### What's changed

#### Side by side

- `New` The large view of a picture has the menu _Edit picture_ too by @schlatter in #330
- `Fixed` Back in the table, the products are still selected, and one step back leads there by @schlatter in #349
- `Fixed` Taking out products no longer ends on an empty page: the last one stays by @schlatter in #349
- `Fixed` A duplicated comparison starts with nothing selected by @schlatter in #349

#### Saving

- `Fixed` Changing the same value several times quickly keeps the last one by @schlatter in #339
- `Fixed` Signing out waits until your last changes are saved, and the browser asks before closing while one is not sent by @schlatter in #339
- `Fixed` Signing out and closing also notice quick changes to offers and reviews by @schlatter in #347
- `Fixed` When a save fails, the newest state from the server stays, not an older one by @schlatter in #347

#### On a phone

- `Fixed` The menus of pictures and comparisons are no longer cut off at the side by @schlatter in #348
- `Fixed` The buttons below the table preview and in the workbook import fit inside their bar by @prathambalehosurr in #331

#### Pictures and 3D

- `Fixed` The person beside the products, in 3D and in the drawing to scale, stands out clearly, also in dark mode by @schlatter in #348
- `Fixed` Somebody who may only view is no longer invited to paste or drop a picture, and gets no error by @Saksham576 in #317
- `Fixed` In Compare, duels and Swipe, screen readers no longer say that a picture can be pasted or dropped there by @prathambalehosurr in #320

#### Settings

- `New` _Backup_ no longer offers to move comparisons from version 0.1 by @schlatter in #342
- `Fixed` _Your AI_ says why the list of models is missing, such as an API key that no longer works by @schlatter in #350

<details><summary><b>For contributors</b></summary>

- A code of conduct, with a private address for reports by @schlatter in #315, #334
- Agents name comments from outside that wait for an answer by @schlatter in #316
- Changelog lines for #317, #320 and #331 by @schlatter in #319, #329, #333
- Code, texts and styles nobody uses are gone, and a test notices new ones by @schlatter in #340
- Logic reviewer: always on Opus by @schlatter in #343
- Tests for three server rules that none covered by @schlatter in #344

</details>

## 0.44.0 — 2026-12-30

### Highlights

- `New` **Start with your own AI: copy once, paste once, then decide**<br>
  A name is enough, a budget and a goal help. The AI proposes a few criteria and up to eight products at once. In the
  preview you make each criterion Must have or Nice to have, or leave it out, and see at once which products fit.
- `New` **Requirements are only _Must have_ or _Nice to have_**<br>
  Every nice-to-have counts the same, and the fit is the share of them a product meets. So the **fit of existing
  comparisons, and the order by it, can change**. The same products are ruled out as before, and nothing stored is
  changed: _Exclusion_ and _Avoid_ are marked _must not_ and _better not_, _Info_ is a note.

### What's changed

#### Starting with your own AI

- `New` One request, copied once: at most seven criteria and up to eight products, without questions first by @schlatter in #309
- `New` The start of a comparison has three steps: the budget stands with the name and the goal by @schlatter in #309
- `Fixed` With an AI connected in Settings, the start card offers to ask it every time by @schlatter in #309
- `Fixed` Requirements an AI proposes without products are checked too, and create their fields by @schlatter in #304
- `Fixed` From a long chat the last tables are taken, and a table that lost its format in copying says so by @schlatter in #304
- `Fixed` An unticked field stays out by @schlatter in #304
- `Fixed` An AI's answer no longer excludes a product, stars it or marks it as bought: it proposes, you decide by @schlatter in #305
- `Fixed` The request no longer states an unwanted budget limit of an older comparison as wanted by @schlatter in #304
- `Fixed` A field's unit stays in the table for your AI, such as _Weight (g)_ by @schlatter in #309

#### Preview of a table

- `New` A level for each criterion, and the products in groups: meets every must-have, not fully known, fails one by @schlatter in #309
- `New` One line per new product, with its price and shop by @schlatter in #308
- `Fixed` It shows when your own table excludes a new product, stars it or marks it as bought by @schlatter in #305
- `Fixed` It names the sites Propario reads after saving, for each new product's link and picture by @schlatter in #306, #308
- `Fixed` The demo no longer says that pictures come from the shop pages: it reads none by @schlatter in #313

#### Requirements

- `New` Only _Must have_ and _Nice to have_, and every nice-to-have counts the same by @schlatter in #297
- `Fixed` A result set by hand goes back to automatic with the third click by @schlatter in #295
- `Fixed` _Depth at most 35 cm_ is checked as 350 mm when the field is in millimetres by @schlatter in #296
- `Fixed` A limit or a column whose unit does not fit its field is no longer taken as a number by @schlatter in #296
- `Fixed` A product you accepted by hand although it is outside the budget stays accepted when the comparison is duplicated or restored by @schlatter in #310

#### What's new

- `Fixed` Space between the entries, so it is clear where each one starts by @schlatter in #278

<details><summary><b>For contributors</b></summary>

- Design guide: intuition before explanation by @schlatter in #281
- How a good first issue is chosen: read and search, do not build it first by @schlatter in #280
- Agents say whether a new issue is a good first issue by @schlatter in #283

</details>

## 0.43.0 — 2026-12-30

### Highlights

- `Security` **The server checks how large a picture is** by @schlatter in #269<br>
  At most 2048 pixels a side, when a picture is saved and when it is shown. The app makes its own pictures much
  smaller, so nothing changes when you add one.
- `New` **Calmer to use: clear symbols, and one menu for a product's pictures** by @schlatter in #265, #271<br>
  A symbol comes before words, labels are short, and a ✕ closes dialogs without input. _Edit picture_ is the
  same in the details and in the large view: main picture, dimension drawing, _For 3D_, add, update, delete.

> [!IMPORTANT]
> **After updating:** if you use the _Add to Propario_ bookmark, set it up again (_Settings_), so that it reads the new shops too.

### What's changed

#### Pictures and 3D

- `Security` The server takes and shows only pictures of at most 2048 pixels a side by @schlatter in #269
- `New` One menu for a product's pictures, _Edit picture_ by @schlatter in #265
- `New` One tap marks a dimension drawing, which then always comes last by @schlatter in #265
- `New` Symbols on the thumbnails show the use of each picture by @schlatter in #265
- `New` A question before a picture is deleted by @schlatter in #265
- `New` Pictures in the details open large on a click, no longer under the mouse by @schlatter in #265
- `New` Symbols on the 3D view show how to turn and zoom, and its buttons are on the picture too by @schlatter in #271
- `Fixed` The 3D view stands in the middle of a wide screen, and is larger there by @schlatter in #265
- `Fixed` _Front photo_ in 3D lets you choose the picture and never replaces the dimension drawing by @schlatter in #262
- `Fixed` A photo of a room is no longer read as a dimension drawing by @schlatter in #262
- `Fixed` Marking works for dimension drawings with many steps or a very thin part by @schlatter in #265

#### Shop links

- `New` Segmüller, Porta, Möbel Boss, JYSK and Roller: width, height and depth by @schlatter in #254
- `New` Also the price from Segmüller, the picture from Roller, the weight from Porta and Möbel Boss by @schlatter in #254

#### Buttons and texts

- `New` Clear symbols before words, and short labels such as _Add from a table_ and _Edit fields_ by @schlatter in #271
- `New` Dialogs without input close with a ✕ at the top right by @schlatter in #271
- `New` A question before removing a passkey or revoking an invitation by @schlatter in #271
- `New` Shorter introductions on _Import_ and _Add from a table_, with the details behind ⓘ by @dcgrosi in #272
- `New` Shorter messages, with the problem and the next step, when your own AI does not answer by @dcgrosi in #227

<details><summary><b>For contributors</b></summary>

- Look for a pull request from outside before our own goes in by @schlatter in #255
- Release notes with a highlight, links to the changes, and who made them by @schlatter in #258
- Ideally, a person tries new features before the release by @schlatter in #261
- Changelog lines for #227 and #272 by @schlatter in #273
- New pictures for the guide and the start page by @schlatter in #275

</details>

## 0.42.0 — 2026-12-29

Links to furniture shops bring the size: width, height and depth now come along from IKEA and Höffner, and
a parcel or carton is no longer taken for the product.

### After updating

- **Set up the _Add to Propario_ bookmark again** (_Settings_), or it still mixes up parcel and product.
- **Bring the products you have up to date:** _Update details_ fills in the sizes that are still empty. A wrong
  size or weight saved earlier stays as it is until you clear it.

### New

- **Links to IKEA bring width and height,** and further measures such as the seat height or the load per shelf.
  The weight stays empty: IKEA states only that of the parcel.
- **Links to Höffner bring width, height and the data sheet,** with doors, shelves and materials.
- With the bookmark, both shops bring the size, but not the further measures and the data sheet.

### Fixed

- **A size in a shop page's structured data is no longer lost** because its text names another one, such as the
  carton's. This holds for every shop.
- **A parcel's size is no longer taken for the product's.** A shop page that lists "Packstück 1" with its
  measures left width and height empty, or filled them with the parcel's.

## 0.41.0 — 2026-12-29

- **Security: a tab left open stops when somebody else signs in in the same browser.** It starts anew as
  the person who is signed in now, instead of going on under the old name.
- **Ask somebody for an opinion, without an account.** In _Share comparison_, enter a name and send the
  guest link. They swipe on any device, and duel as soon as two products are in the running; both show in
  the comparison as _Grace (guest)_. The link works for 14 days, and you can replace or remove it any time.
- **Invite a guest to join, and their verdicts and duel come along.** Whoever owns the comparison and looks
  after the instance finds _Invite to join_ in the guest's row. From then on they see the whole comparison,
  and their verdicts count for which products are in the duels.
- **Fixed: an open page keeps up with the others after you saved something.** It stopped asking for their
  changes every few seconds until you came back to the window.
- **Fixed: the name of somebody who has just joined shows beside their verdicts right away,** also in a page
  that was already open.
- **Fixed: _Update details_ no longer replaces the cheapest offer's price** with the linked shop
  page's price. While an offer has a price, the product keeps that offer's total, its date and its
  shop; everything else is still filled in.
- **Fixed: the ⓘ in the Fields table header shows its text again,** below the header, on a phone
  and on the desktop.
- **Fixed: the ⓘ texts under _Troubleshooting_ (_Settings_) open right above their ⓘ** and stay open
  when the mouse moves onto them.
- **Fixed: a shop page with several products no longer gives one's name with another's price.**
  Name, price, GTIN and sizes come from the product the page is about. When that is not clear, the
  price stays empty. Prices saved earlier stay as they are.
- **Set up the _Add to Propario_ bookmark again** (_Settings_): the one you have cannot always tell a
  page's products apart, so a price may be missing. Propario says so when you use it.
- **More prices are read from shop pages:** such as `999.000000`, `1.299,00 €`, and those in an offer's
  price specification. List prices, prices per litre and member prices are left out there.
- **The troubleshooting texts are shorter:** one short text each in English and German, with
  the details behind the ⓘ.
- **Fixed: the recovery-key card fits a phone in German, and its button says _Copy key_.**
- **The recovery-key texts are shorter:** one short sentence each in English and German, with
  where to keep the key behind the ⓘ.

## 0.40.2 — 2026-12-28

- **Security: a new passkey or recovery key needs a passkey you already have.** Being signed in is no
  longer enough. Right after signing in with the recovery key, you can add one passkey without this, for
  15 minutes.
- **Fixed: in German, the question before a new recovery key shows _Abbrechen_ on a phone again.**

## 0.40.1 — 2026-12-28

- **Security: what people write into a shared comparison is checked more strictly.** Once a
  comparison is shared, new votes, stars and rankings come only from the person themselves. Entries
  a page cannot show are refused, and ones stored earlier no longer break it.
- **Fixed: in the 3D picture dialog the side-view label is no longer cut off** on narrow screens,
  and on touch screens every button in the dialog is at least 44 px high.
- **Fixed: _Replace my comparisons_ loses nothing when it fails.** The old comparisons are deleted only
  once everything in the file is there, pictures included; before, they went first. A file that cannot
  be added completely is taken back, as far as the connection allows.
- **Fixed: a backup says when pictures are missing** instead of leaving them out without a word.
- **Fixed: signing out says when it did not work,** such as without a connection, and a session that
  ended leaves no copy of the comparisons in the browser.
- **A CSV file never runs text as a formula:** such text gets a leading `'`, which an import here takes
  away again.
- **Reading a shop page always ends after 15 seconds,** also when the shop keeps sending a little.

## 0.40.0 — 2026-12-27

- **Requirements can check whether a field is filled in,** for every kind of field, the price and the
  brand: _Set number is filled in_ is met once there is a value and not met while it is empty.
- **Quick filter _Hide bought_** for comparisons that keep growing, such as a LEGO collection. It is kept
  with the comparison.
- **The bar of what was bought stays short:** it names the last three and links to all of them.
- **The round + to add a product is on the desktop too,** bottom right next to _Find and ask_, however
  long the table is.
- **Fixed: _Fill from Brickset_ fills a theme or subtheme that is a choice field.** A theme the field did
  not offer was left out without a word; it is now added as a new choice, shown before it is taken.
- **Fixed: on a phone a requirement and its whole automatic check are visible together.**
- **Fixed: the preview of a pasted table says when a rule cannot be checked automatically,** for example
  because the comparison has no such field.
- **Fixed: people who only view a comparison can filter, sort and arrange its table** for themselves;
  the server refused it before.

## 0.39.0 — 2026-12-27

- **Fields that calculate themselves:** a number field can be worked out from the price and other number
  fields, such as price ÷ pieces × 100 for cents per piece or price ÷ weight for the price per kg. Choose
  _Calculate_ in the _Fields_ tab. It follows its parts, and requirements, sorting and exports use it. LEGO
  sets get _Price per piece_ this way.
- **Requirements can check the brand,** such as _Brand contains LEGO_.
- **Fixed: an automatic check without a value checks nothing** instead of counting as met or not met.
- **Fixed: small numbers are shown with the digits that count,** 0.0046 and not 0.005.
- **Fixed: a table exported from Propario finds its fields again** when their unit is one it does not know.

## 0.38.2 — 2026-12-27

- **LEGO sets have a field for other figures:** _Fill from Brickset_ counts animals and big figures from
  the set's parts list ("6 owls, 1 spider"), apart from the minifigures. A comparison that has LEGO fields
  already gets it in the _Fields_ tab.
- **Fixed: _Fill from Brickset_ also fills your own fields** for set number, list price (RRP, in euros)
  and a piece count called "Teileanzahl (Stk.)" or the like.
- **Fixed: a year is shown as 2024, not as 2,024,** and a set number without a separator too.

## 0.38.1 — 2026-12-27

- **LEGO sets get what they are compared by:** a link to lego.com gives name and set number, although
  LEGO refuses automated access. _Fill from Brickset_ in a set's details reads pieces, minifigures,
  theme, release year and recommended age from the set database Brickset, only when you ask, and
  shows them before anything is taken. The _Fields_ tab offers the same fields, and the details
  link to the set at LEGO, BrickLink and Brickset. Other comparisons stay as they are.

## 0.38.0 — 2026-12-26

- **Fixed: text you typed is no longer lost when it cannot be saved.** Without a connection, or when
  the server has a problem, Propario says so until you decide and sends the change again with _Try
  again_. A field that is still open keeps your text, marked in amber.
- **Fixed: an iPhone no longer zooms into the page when you tap a field,** and the boxes that select
  products in the table are larger on a phone. Small links in the lists are easier to tap.
- **Fixed: a column stops following the pointer** when the system interrupts resizing it.
- **Every page has its own name in the browser tab,** a comparison its own, so tabs and the history
  can be told apart. After moving to another page, screen readers say its heading and the keyboard
  goes on from there.
- **A shared link to the website shows a title and a picture.**
- **Security: links to the server Propario runs on are no longer fetched.** Other services there may
  trust requests from the server itself; such a link is now refused like one into a local network.

## 0.37.0 — 2026-12-24

- **When a shop refuses, the next step stands where the picture is missing:** open the page and
  click the _Add to Propario_ bookmark. It can be set up right there, and it offers to complete the
  product that is already in a comparison.
- **The start page shows the product at first sight:** it opens on a deep petrol band with the
  comparison and a phone beside the line, says under the buttons that Propario is open source, runs
  on your own server and has a demo without an account, and closes on a deep band with the commands
  and the documentation. "One comparison" shows three products side by side, the questions stand in
  one column, and the bands stand out in the dark theme too.
- **Fixed: more comes across from shops that refuse automated access.** An address that starts with
  a number (idealo) gives its name too; a product shared from an app takes its name from the text
  beside the link; and sharing says when a shop refused instead of staying silent.
- **Fixed: the same Amazon product is recognised** through ad links, plain links and short links
  from the app, and an ad's parameters are not kept. A short link only shows its product once
  Propario has followed it; if that is already in the comparison, Propario says so.
- **Fixed: short messages are no longer hidden behind an open product's details.**

## 0.36.0 — 2026-12-18

- **The start page plays the duel:** after the story of the messages, now shorter and visibly a
  mess, four sideboards meet in a boxing ring by price, width and depth, and the winner comes with
  the seconds it took instead of 23 days of chat. The second chat, the swipe drawing and the
  minute counter are gone; the comparison with spreadsheet and tabs and the AI part are updated. The
  question stays in view with the days while you read, and the fighters stand cut out in their
  petrol and amber corners.
- **Fixed: a cookie of another site no longer breaks Propario.** Propario reads only its own
  cookie. Before, a cookie that another app on the same address or domain had set with a plain `%`
  in it made every request fail until that cookie was gone.

## 0.35.1 — 2026-12-12

- **"What's new" can always be closed:** it is decided once per page load whether it shows, so a
  change in the cache (settings arriving from the server) can no longer open it again after
  it was closed.
- **The swiping on the start page runs again:** the minifier had dropped its timing, so only the
  first card, Fjell Kanto, was ever shown. It now takes 8 seconds and repeats. A test guards
  against the same mistake.
- **Days and minutes end with the conversation:** "Day 23" and "22 minutes" are reached when the
  last message appears, not before, however long the chat is.
- **"How you decide" fills in with your scrolling:** the six steps turn petrol one after the
  other as you scroll on, not all within three seconds.

## 0.35.0 — 2026-12-11

- **A new start page, which is also the website:** the story of a purchase as a chat, before and
  with Propario, the six steps from the first link to the purchase, then why, what it promises,
  how to find more, questions and how to start – in English and German. On an instance it holds the sign-in; the website at
  schlatter.github.io/propario is now the app itself with the demo, and the old demo address
  leads there.
- **The demo's prices are down to earth:** sideboards from €149, headphones and vacuums to match.
- **An order that has arrived is bought:** entering _Arrived on_ for something ordered switches it
  to _Bought_.
- **Private sales:** tick _Private sale (no return)_ for what you bought from a private person
  (eBay, Kleinanzeigen, a flea market), and no _Return until_ or _Warranty until_ date is
  suggested; a maker's guarantee that still runs can be typed in.
- **Import: finished comparisons go into the archive, a second run adds nothing twice.** In the
  wizard each sheet can be marked _Import as archived_ (bought ones stay _Bought_
  otherwise), and _Skip sheets already imported_ unticks every sheet whose comparison exists.

## 0.34.1 — 2026-12-09

- **Fixed: "What's new" no longer comes back on every reload.** That a release's notes were seen
  is now kept on the device first, so a settings save the server did not take cannot bring the
  dialog back; and it waits for the saved settings instead of judging by defaults.

## 0.34.0 — 2026-12-08

- **The pictures menu in the large view:** opened large, a picture can be updated, added,
  removed, made the main picture or set for 3D right there, without closing the view first.
- **Much more from a shop page, without AI:** size and weight are now also read from lines in the
  description ("Maße (B x H x T): …", "Product weight: …"), and material, colour and other
  "Label: value" lines fill the fields your comparison has. Variant pickers are no longer taken
  as values, and brand and model are named more cleanly. Set up the _Add to Propario_ bookmark
  again so that it, too, takes size, weight, material and colour from the text.
- **The released image runs on arm64** as well as amd64: a Raspberry Pi 4 or 5 or an ARM server
  can run Propario without building it.
- **Each released image can be checked** before it runs: `gh attestation verify` shows it was
  built by Propario's release workflow from the named commit (see docs/self-hosting.md).

## 0.33.1 — 2026-12-08

- **A crafted shop page no longer stalls the server:** pages built to be slow to read, which
  could have held everyone up for a minute or more, are now read in about a second at most.

## 0.33.0 — 2026-12-08

- **Selecting several products** works as on a computer: Shift-click takes everything from the
  row picked last to this one, Ctrl-click (⌘ on a Mac) on a row picks it without opening or editing anything.
- **Pasting an AI's answer** no longer adds products twice: with a table of products, only the
  table is taken, and pictures and shop icons in the text are never offered as products. Links in
  the table that were copied with backslashes (`\&`) now open the right page.
- **Add from any shop page:** the _Add to Propario_ bookmark (in _Settings_) has your own browser
  read the product page you are on: price, picture and data sheet, also where the shop refuses
  your server. Then pick the comparison.
- **Shared titles:** a product shared from a shop app keeps the shared title as its name when the
  shop page cannot be read.
- **Prices read right in German and English:** cents always show as two digits (_1.279,90 €_),
  fields use your language's decimal sign, and a typed or imported _1.279_ is one thousand two
  hundred and seventy-nine euros, not 1.28 €.
- **Sizes and weights too:** what you type, paste or import is read in your language (in German
  _1,279 kg_ is a little over one kilogram, _1.279 mm_ over a metre), fields, rules and CSV files
  are written that way, and shop pages are read in their own notation.

## 0.32.1 — 2026-12-07

- **The overview of requirements** fills its box instead of stopping halfway.
- **The demo shows the taste:** Ada and Grace lean apart on the price in the sideboard
  comparison, so _Taste so far_ has something to show.

## 0.32.0 — 2026-12-06

- **Taste so far:** below the requirements, what your 👍 and 👎 say you are looking for, per
  field: together and for each person, with how many products each lean rests on, and _people
  differ_ where you lean apart. It follows every verdict; _Add as wish_ turns a lean into a
  requirement.
- **Your AI learns your taste:** _Copy question_ and _Find new products_ include everyone's
  verdicts (as A, B …, never names) and the taste, so suggestions fit what you liked.

## 0.31.0 — 2026-12-05

- **Earlier tournaments are kept:** _New tournament_ keeps your finished one (the last five), to
  open below the duel results.
- **New products since the draw:** the _New tournament_ button stands right by the notice.
- **Unequal tournaments are said:** if someone played without a product others had, the joint
  ranking names it, since that product ranks behind.
## 0.30.0 — 2026-12-05

- **How the joint ranking comes about:** below it, a picture of the steps from everyone's own
  tournament to one ranking.
- **Swipe cards** show yes and no fields as ✓ and ✕, as duels do, instead of the words.

## 0.29.1 — 2026-12-05

- **Updating from a table** now also recognises one with only the product's name and fields the
  comparison already has, such as _Model_ and _.de free_; before, it said it found no table.

## 0.29.0 — 2026-12-05

- **Duels are a knockout tournament**, like a World Cup, with a match for third place. A tree
  shows every duel, and each place says how it came about. Duels from earlier versions stored no
  history and no longer count.
- **Only played places:** the table and the joint ranking use finished tournaments only; equal
  results share a place.
- **Names large:** without a picture, swiping and duels show the name as the card, with more
  fields below.
- **Swipe and Duel keep their word** on the main button on a phone.
- **More fun to decide:** gold, silver and bronze for the first three, a podium and confetti for
  the winner. A tap on a name chooses it, and swiping says when you are half way and how few
  duels are left to the winner.
- **Tied for first?** Each of the tied can be made the decision right there.
- **Invite from a comparison:** the person who looks after the instance can create an invitation
  link in _Share comparison_ for someone without an account; they join and have the comparison
  right away, to view or to edit.
- **Swipe shows symbols:** thumbs and the neutral circle instead of words, on the buttons and on
  the card while you drag it.

## 0.28.0 — 2026-12-04

- **An easier start:** a new comparison asks for its name, what you are looking for and the
  candidates; budget and requirements are marked optional. With a candidate in, **Swipe** is one
  click away. The AI is offered once you have written what you are looking for.
- **New comparison like this** (in a comparison's ⋯): the next purchase of the same kind starts
  with the fields, requirements and budget already set, without the products.
- **Fewer words to learn:** requirements show Must, Important and Wish first, the rarer priorities
  under _More_; the Weight column is gone (the ⓘ on _Priority_ explains the fit). The _Fields_ tab
  shows once a comparison has fields; _Columns_ above the table leads to them.
- **One main action:** the top shows **Swipe** while products wait for your verdict, then
  **Duel**; Duel appears once two products are starred or liked by everyone.
- **Nothing vanishes without a way back:** when a filter hides every product, **Show all** brings
  them back; the filter count only counts what really hides something.
- **Calmer details:** the rarer basics of a product wait under _More details_.
- **ⓘ works on a phone:** a tap opens and closes it, Escape closes it, and it is big enough to hit.
- **Can view swipes and duels too:** a person a comparison is shared with for viewing gives their
  own verdicts, stars and rankings, and counts in the joint ranking; products, requirements and the
  decision stay with those who can edit.
- **Deleting your account** also takes your verdicts, stars and rankings out of comparisons others
  shared with you.
- Writes are limited per account (generous: about five a second over ten minutes); past it, a
  change is not saved and the app says to wait a few minutes.

## 0.27.0 — 2026-11-30

- **Bought** is a table now, one row per purchase, so a phone shows many at once. Its ⋯ exports
  the table (.xlsx, .ods, .csv) and holds the file for Homebox; **Ask AI** at the bottom right
  asks your AI about what you bought.
- **Comparisons:** compact cards, two side by side on a phone, a table view, and sorting: last
  changed, open ones first, decided ones first, or by name.
- Shorter texts: explanations moved behind ⓘ.
- **Move to another comparison:** one or several products move with their pictures, offers,
  comments and purchase; values go into fields of the same name and unit, the rest is kept under
  _Imported extras_. From the selection bar's ⋯ or a product's ⋮.

## 0.26.0 — 2026-11-29

- **Bought:** a new page lists everything bought or ordered across your comparisons, with date,
  price, shop, return and warranty deadlines, and saves it as a file for Homebox, the self-hosted
  home inventory.
- Several products bought in one comparison all show: the bar above the table lists each with
  its date, their rows are marked “Bought” with a green edge, and the start page names the newest
  and how many more.
- A product can be marked as no longer in use (replaced, broken, sold). It stays in its
  comparison, grey, as a reference. Marking a new one as bought offers to retire the one it
  replaces.
- **Add what you have:** things bought in other comparisons come into a new one as references,
  with their pictures, price and the values of fields with the same name.
- The request for your AI asks for every link as a full https:// address, so copying the answer
  no longer leaves just a shop's name where the link should be.
- Fixed: _Import_ now takes a comparison exported as .json whole, its pictures included, instead
  of reading it as a table. A comparison moves to another Propario with its pictures.
- Fixed: the suggested return and warranty deadlines counted from the purchase date; they now
  count from the day it arrived, which switching an order to _Bought_ fills in.

## 0.25.0 — 2026-11-28

- Fixed: a long name of the bought or chosen product made the page wider than a phone; the
  details no longer filled the screen and the “Find and ask” button moved out of sight.
- On a phone, adding a product is a round + at the bottom, left of “Find and ask”.
- On a wide screen the details open in the middle instead of at the right edge.

## 0.24.3 — 2026-11-28

- Security: signing out, signing out everywhere and deleting the account also clear the browser's
  cache, so no picture of a comparison stays behind on a shared device.
- Security: “Reset this browser” clears only when it is opened from Propario itself or typed in;
  sent there by another site, it shows the page and asks first.
- Security: a started registration keeps only a hash of its invitation, never the link itself.
- Security: names may no longer contain control characters or reversed-writing marks; the
  operator's recovery-key command shows stored names escaped.

## 0.24.2 — 2026-11-28

- Security: a malformed request address could stop the server for everyone; it is now answered
  with an error and the server keeps running.
- Security: a picture fetched from a shop page is passed on only as a known picture type that
  Propario names itself, never with the type the shop sends.
- Security: sign-in, recovery and the other small requests accept at most 256 kB; only synced
  changes may be larger.

## 0.24.1 — 2026-11-27

- Fixed: a shop that answers with a captcha page instead of the product (Amazon does so for
  servers in data centres) is now reported as refusing automated access, with the name from the
  address and the hint to copy the picture, instead of “no picture found”.

## 0.24.0 — 2026-11-27

- New: MediaMarkt and Saturn links bring the linked product's name, brand, price, GTIN, colour
  and its full data sheet (dimensions, weight and more), not those of other colours or
  accessories on the same page.
- Changed: product names no longer end in the shop's name, as in “… bei MediaMarkt kaufen”.
- Fixed: a comparison made just as Propario checked the server for news could still vanish for a
  moment, losing what was typed into it, when the check started while its save was on its way
  (0.23.0 fixed only the other order).
- New: in a product's offers, “Cashback (shop)” opens an overview of cashback portals
  (cashback-optimizer.de) to look up the product's shop. A plain link: nothing is fetched or sent
  along, no partner tag.

- New: Amazon links bring their picture (full size, with the gallery), the price, the product's
  name, its brand and GTIN. All of it is on the one product page Propario reads; nothing more is
  fetched.

## 0.23.0 — 2026-11-26

- Fixed: a change made while Propario was checking the server for news could be taken back for a
  moment, and a comparison made just then could vanish until the next check, losing what was
  typed into it.
- New: start with your AI. In a new comparison's first step, “Copy the request” hands what you
  wrote to the AI you use, or your connected AI is asked from there. Its answer brings
  requirements with checkable rules, up to ten candidates with links and values, and open
  questions; you see and tick everything in “Add or update products” before it is saved.
- New: “Add or update products” also reads a requirement table (priority, requirement, rule) and
  adds its requirements with automatic checks, adding number fields where needed.
- New: after “Add or update products”, Propario reads the page of each added product once, as
  for a pasted link: pictures and values still empty come from the shop, what the table said
  stays.
- Changed: links taken from a pasted table lose their tracking parameters (`utm_source=…`) and
  name their shop as the retailer; a rule asking for an exact number is kept as a requirement
  checked by hand.
- Fixed: a pasted table with a single row now recognises its numbers as numbers.
- Changed: “New comparison” opens the comparison at once, without a dialog; its start card asks
  for the name first. Left without anything in it, by closing the card or going back, the new
  comparison is removed again.
- New: instead of an empty table, a new comparison shows four steps: its name and what you are
  looking for, in your own words (each link in it becomes a product with one click), a budget,
  what a product must be and a first candidate. A requirement with a limit and a number, such as
  “Width at most 60 cm”, gets its field and an automatic check; width, height, depth and weight
  are offered with one click. The card stays while you work in it, until you close it.

## 0.22.0 — 2026-11-25

- Changed: on a phone, scrolling the table sideways folds the product column to its pictures, so
  more of the data fits; back at the left edge the names return.
- Changed: the bar for selected products is shorter: “Compare” comes first and is a symbol on a
  phone, updating, loading pictures and deleting sit behind ⋯, and a cross clears the selection.
- New: the selected products can be exported on their own, from the selection bar's ⋯.
- New: Export offers .xlsx, .ods (LibreOffice), .csv (the products as one table) and .json, as one
  short row in the menu; a comparison's card on the start page has the same Export.
- Changed: the duel's symbol is two crossed swords, comparing side by side has a balance.
- Changed: spacing and text sizes follow one scale each (docs/brand.md), so screens line up; a few
  places got a little more room.
- Changed: updating details from the shop page has its own symbol, an open circle; removing a
  person from the list in the settings says “Remove”, as it only takes the name out.
- Changed: a swipe card shows the first four fields whose values fit on one line, so a long text
  no longer makes the card taller; each fact keeps to one line.
- Fixed: the fields table no longer scrolls sideways on a desktop; the Fields tab uses the full
  width like the requirements, and the filled count and type hints line up.
- Fixed: on a phone the requirements kept the empty handle column in view and squeezed the
  description into a sliver, which made rows very tall. The handle folds away now, priority and
  requirement stay in view, in the fields the name does.
- Changed: on the start page a phone folds category and status behind the filter button; the
  “Show archived” box is gone, the status “Archived” shows them.
- Changed: a duel shows the two products first; the drawing to scale waits folded under “Size
  comparison”, with an arrow that shows it opens, and stays open once opened.
- Changed: side by side and in a duel, a product's column grows to 360 px at most and the page
  with it, so on a wide screen the drawing, the table and the choices share one width.
- Fixed: below the side-by-side table the page went on with empty space. Scrolled down, the
  table's box now fills the screen below the top bar and the page ends there.
- Fixed: a duplicated or imported comparison lost its price reference, and its duel rankings
  pointed at the original's products.
- Fixed: on the start page a comparison's ⋯ menu was cut off by its card, so Delete could not be
  reached. Menus that open from a card or a bar now always fit the screen.

## 0.21.0 — 2026-11-25

- Changed: the selection in the table is a symbol (a circle for open, a tick for checked, a cross
  for excluded); its menu names them. Rank, selection and price start narrower.
- Changed: against a price reference the note under a price is short too: “Ref.” on the reference
  itself and the difference alone on the others, like “+€70”; the sentence is its tooltip.
- Changed: the server checks at start that `DATA_KEY` opens the stored data. A different or
  missing key stops it with a message saying what to do, instead of starting and then refusing
  every change and picture. Keep the key you started with; a new one cannot open old data.
- Changed: development stores data encrypted as production does. `npm run dev` makes a key on its
  first start and keeps it in `.dev-data-key`. There is no unencrypted mode.

## 0.20.0 — 2026-11-25

- Changed: the start page says at first sight what Propario is: a help to compare and decide, for
  anything you compare before buying, with AI completely optional. It tells it as a story: you do
  the research, the others swipe, a few duels settle the rest.
- Changed: on a phone the products table leaves more room for the data: a narrower product column
  with a smaller picture and the name in two lines at most, the table from edge to edge, and
  filter field, filter and columns in one row.
- Changed: in a comparison the stage is a coloured dot before its name; select it to change the
  stage. “+ Product” sits next to the filter field, on a phone just “+”. The row above the tabs
  is gone.
- Changed: the filter button shows a funnel instead of a magnifier, “Columns” shows only its
  symbol, and “Load images” moved into the ⋯ menu of the comparison.
- Changed: under a price the difference to the budget is short, like “−€500.01*”; the * is the
  budget's mark in the column head, and the full sentence is its tooltip.
- Changed: the question field in “Find and ask” has no example text. Left empty, it still asks
  which product fits best.
- Fixed: a long product name no longer made the product column, and the others, wider.

## 0.19.0 — 2026-11-24

- Added: “Find and ask”, the button with the Propario sign bottom right in every comparison, to
  find more products. Search: Google Shopping, idealo, Geizhals and Amazon; used and deals: eBay,
  Kleinanzeigen and mydealz – eBay and Kleinanzeigen up to a price that starts at the budget.
  Paste the link of what you found.
- Added: ask your AI by copying – with any subscription: copy the comparison with your question
  or a request for new products, open ChatGPT or Claude at once if you like, and paste the answer
  back in the panel. Its table opens in the preview of “Add or update products”; its product
  links can be ticked and added, and Propario reads each page itself. “Copy for my AI” moved here
  from the ⋯ menu.
- Added: your own AI with an API key – off until you switch it on under Settings → Your AI; then
  Claude or ChatGPT answer right in the panel, searching the web for new products. The key is
  stored encrypted and deleted when you switch off; nothing is sent until you ask. When it does
  not answer, Propario says why – no credit on the API account, its per-minute limit, a deleted
  key. Self-hosters can switch it off with `PROPARIO_AI=off`.
- Known limit: the API needs its own key with credit – a ChatGPT Plus or Claude Pro subscription
  does not include one; with a subscription, copying works.

## 0.18.0 — 2026-11-24

- Added: every release comes with a ready-made container image on ghcr.io and release notes on
  GitHub; self-hosters can run a fixed version instead of building from source.
- Added: a website with a demo that runs in the browser alone – no installation, nothing saved –
  a user guide and a self-hosting guide; the README shows what Propario does.
- Added: Settings and the start page link to the user guide and the source code.
- Changed: the line is now “Compare faster, decide better.”
- Changed: the container runs on Node.js 26. Docker is the one supported way to run Propario.

## 0.17.3 — 2026-11-22

- Changed: in the room view a tap sets the product down where the floor was tapped, not in the
  middle of the screen; the ring only shows until it stands.

## 0.17.2 — 2026-11-22

- Fixed: an ⓘ showed its text only to the mouse and the keyboard – now also when tapped.
- Fixed: a product's photo could stay black on the front in 3D when it had no size of its own.
- Changed: the 3D view is tidier – turning, re-centring and "View in your room" (with an icon) in
  one row; "Put the photo on the front" and "Edit 3D model" below, the editor opening only on
  request, saving only there.
- Changed: a new opening line on the start page.
## 0.17.1 — 2026-11-22

- Changed: the 3D view turns and goes back to the start with arrow symbols; the form and the photo
  on the front explain themselves in short, with an ⓘ for more.
- Changed: in the room view one finger turns the product again (touches from the screen's edges
  stay the phone's); the hints fit one line, the tip about small rooms is gone.
- Changed: the start page shows Propario's logo and name in the opening instead of an example
  product, and steps 3 and 5 show the sizes to scale and the duel as they look now.
## 0.17.0 — 2026-11-22

- Fixed: turning a product in 3D, or dragging a frame or a corner on a picture, could step to
  the next product in the details. Swipes there now belong to the dialog; in the room view one
  finger only taps, turning is for the strip and two fingers.
- Changed: the start page tells a little more per step and shows the room view (AR) as part of
  deciding.
- Added: a photo taken from an angle can be straightened – set the four corners of the front
  (or another side) and it covers that side in 3D and stands in the sizes to scale as if taken
  straight on. "Put the photo on the front" in a product's 3D view leads there. Each face in 3D
  takes the best there is: a straightened photo, a photo of that side, the drawing's lines in the
  product's colour, or the colour alone.
- Changed: the room view's bar is smaller – shorter texts, a thinner strip to turn on, and a petrol
  mark on it that shows where the front is.
- Added: a picture can be set as the product's dimension drawing ("Set for 3D" under Pictures).
  Its front and side view are found by themselves – the product's dark lines told from the
  coloured measures, as IKEA and others draw them – and the form is read from the side at once.
  In 3D the drawing's lines then cover the faces in the product's colour from its photo, instead
  of a photo taken from an angle.
- Changed: the room view leaves touches at the edges of the screen to the phone (its back gesture
  ended the room view), and has a strip to turn the product on.
- Changed: a product's form keeps its size – splitting only moves where it is cut, the top part
  takes the rest, and no part is wider or deeper than the product.
- Added: the form is read from a dimension drawing set as the side view (and the widths from the
  front view) – no typing for most furniture. One picture can show several sides, each with its
  own part, as in IKEA's drawings.
- Changed: the room view is easier to use – swipe or twist with two fingers to turn the product,
  arrows for both ways, the product glides instead of jumping and stays put on an anchor where
  the phone has anchors. "See-through" shows what is behind it; with several products, "Next
  product" puts the next one in the same place to compare in the room. Its name and size stay in
  view, and a tip says that holding the phone sideways shows more of a small room.
- Fixed: in the room view a tap placed nothing, and the hint and buttons sat oddly over the camera
  picture. The product now follows the ring as a preview until a tap sets it down.

## 0.16.0 — 2026-11-22

- Added: side by side and in duels, the products' sizes to scale – from the front, the side and
  above, next to a person for scale. Fields named width, height and depth are found by themselves;
  the space the requirements leave is dashed, and what sticks out is hatched.
- Added: the products can be laid one over the other to scale – two as in a duel, or more, each
  with its own line.
- Added: a picture can be set as the product's front, side or back, with the part that shows the
  product framed by hand or found by itself – a dimension drawing then stands to scale next to the
  others. The marks travel with backups and copies.
- Added: the products in 3D – boxes of their real size, turned with a finger or the mouse, the
  marked pictures on their faces, a person beside them for scale. On phones that support it (Chrome
  on Android with ARCore), one product can be placed in the room through the camera; this is still
  being tried out. three.js is loaded only when the 3D view opens.
- Added: "3D" in a product's details, next to its pictures – and from there the room view.
- Added: a product's form as parts stacked from the floor, backs against the wall – e.g. the base
  and the shallower top of a buffet. Set in its 3D view; drawn in 3D and in the sizes to scale, the
  pictures spread over the parts.
- Changed: the person beside the products has human proportions, in the drawing and in 3D.
- Changed: the start page tells the way to a decision in six short steps, with sorting out by
  swiping and settling it in duels with the sizes to scale; the way into the demo sits in the
  opening, next to the sign-in.
- Security: the Permissions-Policy allows WebXR for this origin only; camera access stays off.

## 0.15.3 — 2026-11-20

- Changed: duels take only the narrow choice – products someone starred, and products everyone
  who gave verdicts likes (with two people: both). The same for everyone, so the joint ranking
  compares like with like.
- Changed back: the duel's pictures sit in the table again, as in 0.15.1; star and verdicts stay.

## 0.15.2 — 2026-11-20

- Changed: in duels the pictures are larger, and side by side each product shows your star and the
  verdicts as in the product table – seen and set right there.

## 0.15.1 — 2026-11-20

- Changed: duels say less – "Which is better?" and "12 duels to first place" in one line – with the
  same progress bar as swiping. The choices carry a ✓ (take this one) instead of arrows, and
  "Later" sits small and grey between them.

## 0.15.0 — 2026-11-20

- Changed: the product tab says how many are shown of all while a filter is on ("14/66").
- Changed: one action, one name – "Update details" also for several products, "Duplicate",
  "Delete", "Back to the table" alike everywhere; "Clear selection" is a button like the others in
  its bar. The design guide holds this as a rule.
- Added: "Reviews" as a kind of exclusion reason.
- Changed: the demo has three comparisons – the sideboard, headphones and a robot vacuum – with
  pictures drawn as studio shots instead of flat drawings.
- Changed: the start page is shorter: the four steps sit side by side (on a phone a row to swipe),
  without the grid paper behind them.

## 0.14.2 — 2026-11-20

- Changed: a product not judged yet shows a grey question mark in a dashed ring instead of the
  neutral symbol, so "not decided" and "neutral" are no longer confused.

## 0.14.1 — 2026-11-20

- Changed: beside one's own verdict, agreement shows as a number ("👍 2") and a different verdict
  as its own small symbol, instead of initials.
- Changed: swiping no longer shows the others' verdicts, so each judges for themselves. The
  heading is smaller with the progress (13/19) beside it; on a phone the card fits one screen.
- Changed: the swipe button has its own symbol; the duel button is petrol like it. In a duel the
  two choices float at the bottom of the screen, where the thumb is.
- Changed: duels are only between one's own preselection – the products one starred or liked
  (starred first); nothing else, nothing excluded. The joint ranking covers what is in anyone's.
- Added: a duel can be put off ("Later", or ↓): its challenger comes back at the end of the place.
- Changed: the table shows each product's place from the duels (joint when several duelled) and is
  sorted by it unless another column is chosen; clicking "Place" twice more returns to the manual
  order, where rows can be moved.

## 0.14.0 — 2026-11-20

- Added: duels. "Duel" in a comparison puts the product holding first place on the left and a
  challenger on the right; choosing the better one moves it up. After n − 1 duels the first place
  is decided, the rest follows if wanted. Everyone duels for themselves; with two or more people a
  joint ranking by the average place is shown, and its first place can become the decision.
- Changed: favourites are personal – everyone stars for themselves (also right on the swipe card).
  Stars set before count for everyone until they change their own.
- Changed: the verdict in the table and the details shows the others' verdicts beside one's own,
  as initials in their verdict's colour.
- Changed: swiping gives the picture more room; a tap shows all pictures large. Dimensions on one
  line, smaller buttons, and what the others said.
- Changed: side by side, every number gets a bar as long as its value and its difference – to the
  best where there is a better direction, otherwise to the first product.

## 0.13.3 — 2026-11-20

- Fixed: after an update the app could hang at the start ("still at cache") on a phone. Another
  window of the app, frozen in the background in the middle of saving, held this browser's copy;
  it opened, but every write waited. The copy now counts as open only once a first write went
  through; otherwise a fresh copy is used after five seconds and filled from the server.

## 0.13.2 — 2026-11-20

- Fixed: a new picture could replace the main picture instead of being added – above all with
  Ctrl+V while the shop picture was still loading, with "Choose picture", or with two quick
  pastes. Every picture change now starts from the product as it is at that moment, one after
  another; a picture someone adds, pastes or drops is always added (the first one becomes the
  main picture). Loading the picture from the shop page again keeps the former one as a further
  picture. With no room left (9 pictures) the details say so instead of dropping the picture.
- Changed: Ctrl+V adds a picture anywhere in the details, not only with the picture selected;
  text fields keep their own paste.
- Changed: the server keeps the newest 7 snapshots instead of 14; older ones belong in the
  server backup.

## 0.13.1 — 2026-11-20

- Changed: the link to the shop page in the details is a filled petrol button, easier to find.
- Added: with a mouse, quiet arrows at the left and right edge of the picture step through a
  product's pictures; the dots below stay.

## 0.13.0 — 2026-11-20

- Changed: the product details fit more into less room. Pictures fill the width of the details
  and are swiped through with a finger – a swipe on a picture shows the next picture, no longer
  the next product. Dots show where you are; a tap opens the gallery.
- Changed: one "Pictures" menu replaces the picture buttons: update picture (from the shop page),
  choose picture, add picture, make main picture, remove.
- Changed: price and its date share one line; width × height × depth follow on one line right
  under it instead of three rows. The fields show as small tiles, two or three side by side; the
  basics sit two side by side on a phone too. The price note field is gone from the details
  (imported notes stay in the table and the exports).
- Changed: the verdict in the details works like in the table – your verdict as a symbol, a tap
  opens 👍 ⊖ 👎 with how many gave each. Final decision, update details, price reference,
  duplicate and delete moved into a ⋮ menu; a decided product is marked in amber under its name.
- Changed: "Export" is one entry in the comparison's menu that opens Excel, JSON and "Copy for
  my AI". Pictures in the table are larger on a phone. Escape in a menu inside the details now
  closes only the menu.

## 0.12.2 — 2026-11-19

- Changed: the verdict column shows only your own verdict as its symbol – neutral and paler while
  you have not given one. A tap opens 👍 ⊖ 👎 with how many gave each (names on hover); choosing
  the marked one again takes it back.

## 0.12.1 — 2026-11-19

- Changed back: the fit has its own column again, and the verdicts too – the rows were too
  tall. The thumb down stays red.
- Added: verdicts are set right in the table – 👍 ⊖ 👎 with how many gave each; one's own is
  marked, a tap sets it or takes it back. The column shows by default.

## 0.12.0 — 2026-11-19

- Changed: the fit moved into the requirements column, under the bars – "Fit 86 % · 3 open" – and
  a product that fails a must says "Must not met" there instead of a percentage that looked
  good. The separate fit column is gone.
- Changed: everyone's verdicts show in the table, under each product's status; a thumb down is
  red, apart from neutral.

- Fixed: adding a product by a link whose shop refuses automated access (Otto answers with a
  bot check) gave no word at all. The app now says why nothing came, and takes what the address
  itself names – the product name and, as in Otto's addresses, width, depth and height – without
  any further request. Only empty fields are filled.

- Changed: **one way to judge a product.** The selection is now _Open_, _Checked_ or
  _Excluded_; a favourite is a star of its own; and everyone gives their verdict – thumbs up,
  neutral or thumbs down – in the details, by swiping or with ↓ for neutral. Giving a verdict
  marks an open product as checked. The separate star ratings per person are gone; ratings
  from an import stay readable in the details. Old favourites read as checked with the star.
- Changed: in the details the shop link sits prominently under the picture, the price shows
  its €, "Update details" and "Final decision" are shorter, and explanations sit behind a quiet
  ⓘ (on hover or focus) instead of under each label.
- Changed: "Check elsewhere" is gone – Geizhals, idealo and Amazon are searched from the
  offers, Stiftung Warentest and Trustpilot from tests & reviews; their texts are shorter.

## 0.11.0 — 2026-11-19

- Changed: in the requirements and the fields, the handle for moving a row sits first in the
  row, where it is picked up.

- Added: **Troubleshooting** in Settings – a detailed log on this device (requests with status
  and duration, saving and syncing, start steps, errors, going to the background, network and
  app-file changes; the last 400 entries, kept across updates) and a **support package** to
  download: version, device, installed or not, service worker, caches, the browser's
  databases, storage, record counts and the log – no contents of comparisons. The error pages
  offer the package too, and with the log on, reports in the server log carry its last lines.

- Fixed: Propario could hang for good while starting, at "opening the data stored in this
  browser" (the server log showed it). A browser database cannot open while its removal is
  pending, and the removal waits for every other window – an installed app frozen in the
  background may never let go. If this browser's copy does not open within 5 seconds, a fresh
  one is used and the data comes again from the server; removing a copy never blocks a start.
- Changed: **Fields** are a compact table like the requirements: name, type, unit, how values
  compare or the choices of a selection, how many products have a value; edited in place,
  moved by their handle (drag or ↑ ↓), the same way as requirements.
- Fixed: an empty scroll bar showed beside the tabs of a comparison on desktop.

- Changed: the app no longer waits for the server before it shows a change. A change appears
  at once and is saved in the background; if it cannot be saved (no connection, refused), it is
  taken back and the app says so. "Saving …" shows when it takes a moment. On a phone whose
  connection needs seconds after waking up, the app felt stuck – above all when swiping, where
  each card waited for the last vote to be saved.
- Added: **your verdict in the details** – the same "Like" / "Not for us" as when swiping,
  changeable there, so a swipe in the wrong direction can be put right; others' verdicts are
  named next to it.
- Changed: the free-text fields of a product say what belongs in them (description, price
  note, overall impression, pros and cons, comments, purchase note), and each person's rating
  note is labelled. "Notes" duplicated "Comments" and is retired: it only shows while it still
  holds text, with a button to move that into the comments.
- Fixed: restoring a backup lost its pictures – the app's own Content-Security-Policy refused
  how they were read.
- Added: a save that takes longer than 15 seconds is reported to the server log
  (`[client] … kind=slow`), to tell connection problems from others.

## 0.10.0 — 2026-11-19

- Added: **What Propario can do** – the start page for visitors (with the sign-in in its
  opening) and a page in the menu: the way to a decision in four steps, each with a small piece
  of the real interface, plus working with your AI and what keeps the data private.
- Added: **Demo** – an invented sideboard comparison with six candidates, pictures and a
  dimension drawing, to try everything without an account. It runs entirely in the browser
  tab: no change and no request reaches the server's data, what needs a server says so, and
  ending the demo (or closing the tab) removes it.
- Fixed: empty cells in the ratings and purchase columns had no name for screen readers.

## 0.9.3 — 2026-11-19

- Fixed: a browser whose storage stopped answering kept Propario blank – the service worker
  waited for it on every app file. It now falls back to the network after two seconds, never
  delays an answer to store a copy, and its own updates no longer wait for a hanging storage.
- Fixed: "Reset this browser" stayed at "Resetting …". The browser now does the reset itself
  (`Clear-Site-Data`, the sign-in stays), and the page checks the result and says clearly
  whether it worked – and what to do if not. It and the error page speak one language, the
  person's, instead of German and English together.
- Fixed: in the gallery, upright pictures – above all further ones, which are stored larger –
  were cut off, especially on a laptop. Every picture now fits whole; the magnifier enlarges
  around the tapped spot and keeps the picture centred instead of moving it to the left.

## 0.9.2 — 2026-11-19

- Fixed: a start that hangs no longer leaves a blank page forever. After 10 seconds Propario
  says which step it hangs at – checking the sign-in, opening the data stored in the browser,
  loading the data – with a reference; a failing server is shown as that instead of the
  sign-in page; requests give up after 30 seconds.
- Added: **Reset this browser** (`/reset.html`), linked from every error page and shown even
  when the app's code does not load: it removes Propario's copy in this browser – cached data,
  app files, service worker – and keeps the sign-in.
- Added: errors and hangs in the browser are reported to the server log with the same reference
  as on screen (`[client] ref=…`), without contents of comparisons.

## 0.9.1 — 2026-11-19

- Changed: in the logo, the magnifying glass's handle now starts right at the ring.
- Fixed: the installed app on Android could show a blank page after an update – the old
  version kept running and failed to load parts that were gone. Coming back to the app, it now
  reloads when a newer version runs; if loading a part fails anyway, it reloads once; anything
  else that breaks shows a page with "Reload" instead of nothing.

## 0.9.0 — 2026-11-19

- **Add or update products** (⋯ in a comparison): paste a table – your AI's answer, rows copied
  from Excel, CSV or Markdown – or choose a file (.xlsx, .csv, .md, .txt, .json). Rows already in
  the comparison (same link, GTIN or name) update their product, the others are added; new
  columns can become fields. A preview shows every change, and only what stays ticked is saved.
  Empty cells clear nothing; comments and pros/cons are added to, not replaced.
- **Round trip with your AI:** "Copy for my AI" ends with the products as a table and asks the
  AI to answer in it, so its suggestions can be pasted straight back.
- **More formats:** the table import for a new comparison also reads CSV, Markdown, text and JSON.
- **New logo:** a P whose bowl is a magnifying glass, in petrol with an amber handle – in the
  favicon, the app icons and the top bar. It stands out on dark tabs and home screens.
  `scripts/icons.ts` draws all icons from one source.
- **One colour concept**, taken from the logo: petrol for actions, where you are and the
  shortlist; amber for the decision, stars, new entries and differences; green, red and grey
  only for requirement checks. Neutrals are tinted to match, in light and dark. Vision, mission
  and the design guide are in `docs/brand.md`.
- Fixed: swiping in the gallery stepped to another product instead of the next picture.

## 0.8.0 — 2026-11-19

- **Further pictures:** up to eight per product besides the main one – added by file, by pasting
  or dropping onto the picture, or from the shop page: when a picture is loaded (or the product
  is updated from its page), a second one from the page's gallery is kept – a dimension drawing
  when there is one: named so in its address, or recognised without AI by its pixels (mostly
  white, thin lines, little colour, no shading) among the last three pictures, where shops tend
  to put it. Further pictures are stored a little larger, so figures stay legible, and travel
  with backups.
- **Gallery:** a click or tap on the product picture opens all pictures full screen, starting
  with the main one; ‹ ›, the arrow keys, a swipe or the thumbnails step through them, and a tap
  shows a picture at full size – also how a phone zooms in. The first picture is the main one,
  marked with a star; the gallery's star makes another one the main picture (it moves to the
  front). Removing the main picture lets the next one take its place.
- **Step through products in the details:** ‹ › in the header, the arrow keys or a swipe on a
  phone move to the previous or next product, in the table's order with its filter and sorting.
- **Only products still in the running by default:** the quick filter "Only eligible" is on
  unless switched off, so excluded products and those failing a must criterion do not distract.
- Fixed: Escape in a dialog opened from the details (the gallery) closed the details too.

## 0.7.0 — 2026-11-18

- **Requirements as a table**, like the products: one compact row per requirement – priority,
  requirement, weight, automatic check, category, details – with fields that look like cells and
  groups as slim rows. Far more fits on the screen; on phones priority and requirement stay in
  view while the rest scrolls sideways.
- **Budget, like a requirement:** at most and – optionally – at least, each with its own
  priority (at most is a must unless chosen otherwise, at least is important), as the first
  group of the table. Both count in the checks, the must count and the fit like any rule; the
  price says "€46 below the minimum".
- **Own price rules into the budget** with one click: "Budget ≤ 800" from an Excel import becomes
  the budget's maximum with its priority, and the rule is removed.
- **Weights visible:** each requirement shows how much it counts – "Filter" for must and
  exclusion, otherwise its weight and its share of the fit ("2 · 25 %").
- **A missing field, created from the requirement:** "Maximale Tiefe 40 cm" offers "New field
  Tiefe (cm)" and sets the check to Tiefe ≤ 40 right away.
- **Requirements move by dragging their handle** (or the arrow keys on it), also into another
  group, which they then join.

## 0.6.0 — 2026-11-18

- **Install as an app:** a web app manifest, app icons (also maskable and monochrome for
  Android) and a small service worker, so Android offers "Install app" and iOS "Add to Home
  Screen". The worker keeps only the app's versioned files – never pages, data or pictures – and
  shows a friendly page when the server cannot be reached, e.g. outside the VPN.
- **Share → Propario:** with the app installed, a product link shared from a shop app or the
  browser lands in Propario; you pick the comparison, it is added – or the existing entry opens
  when the link is already there – and picture and data follow from the shop page.
- **Phones:** the quick filters fold away behind one "Filter" button that counts the active
  filters; the fixed columns are narrower, so more columns stay in view in portrait; search,
  filter and columns share one line.
- **Copy for my AI** (⋯ menu of a comparison): requirements, budget and every product with
  price, fields, verdicts, ratings and notes as text with a question, for the AI you use – no
  key, nothing sent by Propario, no names of people.
- The selection opens as a small menu of coloured pills – open grey, favourite green, excluded
  red; excluded rows get a faint red wash.
- **"3 new"** on a comparison's card opens its table filtered to the new products.
- **Locked out?** Whoever runs the server can issue a new recovery key with
  `node server/recovery-key.ts "Name"`; the old key stops working.
- The product notes field says what it is: seen by everyone in the comparison (it read
  "Personal notes").
- The picture in the details also grows when it appears under a resting mouse pointer.

## 0.5.0 — 2026-11-18

- **Budget:** every comparison has one (Requirements tab). It counts as a must criterion for
  every product – price ≤ budget – with tinted price cells, filters and the must count, without
  writing a rule.
- **Price reference:** the price column no longer just measures against the cheapest product. It
  says "€50 under budget" or "€120 over budget", or – once a product is chosen as price reference
  in its details – how much more or less each product costs than that one.
- **Side by side, at a glance:** in every row of numbers the best value is green and the worst
  red, the others show their distance to the best ("+€96 to the best"). Lower prices and higher
  ratings, fit and test scores are better; for a field, its new setting "Smaller/Larger is
  better" or its requirement rule decides. Fields without a direction show where each value lies
  between the smallest and the largest. Yes/no shows ✓ and ✕.
- More products join the side-by-side view with "+ Product".
- Excluded products are set in italics in the table and side by side.
- Fixed: the price cell told screen readers less than it shows.

## 0.4.1 — 2026-11-18

- **Update from the shop page:** a clear button in the product details reads the product page
  again, shows what it would add – empty fields, a changed price, a missing picture – and takes
  it after a yes. Before, "Load again" only fetched the picture file, never the page, so later
  improvements of the import could not reach existing products.
- **No duplicates:** adding a link that is already in the comparison (also with www, a trailing
  slash or tracking parameters) makes no second entry; the existing one opens and Propario offers
  what the page adds.
- **Selected products** can be updated from their shop pages in one go (one page after the other,
  with a summary of changed prices) or deleted – after asking twice.
- The picture buttons say what they do: "Load picture from shop page", "Choose picture file".
- Products known only by their link are named by the shop's address everywhere, also for screen
  readers.

## 0.4.0 — 2026-11-18

- **More from the shop page, without AI:** adding a product by link also takes its name, brand,
  kind of product, colour, description and data sheet – from structured data, microdata,
  data-sheet tables and dimensions named in the text. Lines go into the comparison's fields of
  the same meaning, units converted (600 mm → 60 cm); width, height, depth and weight get their
  own field when there is none yet; other lines are kept under "Imported extras". Only empty
  fields are filled, and Propario says what it took. Pages that contradict themselves get no
  dimension rather than a wrong one.
- **Filters:** quick chips (favourites, new, found by me, only eligible, hide excluded) and an
  advanced query for any field in the spirit of Jira's JQL – `Width <= 90 AND (Colour ~ green
  OR Price < 800)` – in English or German, with explained mistakes. The filter is part of the
  address, so a filtered view can be reloaded and shared.
- **Requirements in their column:** a rule such as "Depth ≤ 40" tints the depth cells green or
  red with a quiet ✓ or ✕; the header shows `*`, the rule as tooltip, and filters by it on
  click. Values stay as they are for sorting and filtering.
- The requirements column shows two bars, must criteria above the others, each with its count.
- Yes/no fields show ✓ and ✕ instead of words.
- **Exclusion reasons** as a choice – looks, size, price, brand, shop, quality, other – plus
  optional details; filterable (`Reason = size`).
- **Found by** is filled in with whoever adds a product; a **Found on** column shows when;
  entries of the last three days get a blue stripe. Favourites are dark green.
- Double-click a column's edge to fit its width to header and values.
- The product picture in the details grows on hover, keyboard focus or tap.
- Fixed: number cells told screen readers the bare number instead of what is shown; a unit
  typed for one number field no longer sticks to the next field of another type.

## 0.3.0 — 2026-11-18

- **Check elsewhere:** each product links to Geizhals, idealo, Amazon and Stiftung Warentest,
  and its shop to Trustpilot – by GTIN when known, otherwise by brand and model. The links go
  straight to those sites; Propario fetches nothing and adds no tracking or affiliate codes.
- **Offers:** several shops per product with price, shipping, date and link. The cheapest total
  becomes the product's price, its date and shop – so requirements on the price, sorting and
  "cheapest" keep working.
- **Tests & reviews:** ratings from Stiftung Warentest, ÖKO-TEST, Amazon, idealo, Trustpilot or
  any other source, entered by hand, converted to 0–100 and shown per source and as a plain
  average; product and shop ratings stay apart.
- **Fit:** a weighted share of the met soft requirements (important 3, wish 2, bonus 1, avoid 2)
  as a sortable column and in the side-by-side view. Must criteria stay filters; unknown values
  do not count against a product.
- Products have a **GTIN/EAN** and a **manufacturer part number**, taken from the shop page when
  the picture is fetched; Excel import and export know both columns.
- Prices carry the date they were set; prices older than a week are marked.
- **Return and warranty dates** for bought products, suggested from the purchase date (14 days,
  2 years); open return deadlines show on the start page.
- **Swipe mode:** go through a comparison one product at a time – like it or not. Everyone votes
  for themselves; the votes appear as a column in the table.
- A calmer, more compact comparison page: name and category in the top bar, the stage as a small
  menu next to the tabs, "+ Product" opens the quick entry, export in the ⋯ menu, the language
  in Settings.
- Columns move by dragging their header sideways (or Alt+←/→); rows move by their handle (or the
  arrow keys on it).
- Clicking a product's name opens its details; the shop page opens with the ↗ button.
- Excel import fetches the product pictures right away, where the shops allow it; tall pictures
  stay inside their box.

## 0.2.0 — 2026-11-16

- Renamed to **Propario**.
- Comparisons live on the server, encrypted at rest, and can be shared with other people on the
  instance – to view or to edit. Changes from others arrive within seconds; edits of different
  fields merge.
- Sign-in with passkeys, invitation-only accounts, one-time recovery key, account deletion.
- Product pictures: fetched from the product link (or pasted, dropped, chosen), stored on the
  server, shown as thumbnails that grow on hover.
- Comparisons kept in the browser by 0.1 can be moved into the account (_Backup_).
- Container: Node server with hardened defaults (read-only, no capabilities, limits).

## 0.1.0 — 2026-11-15

- First version: comparisons in the browser, Excel import and export, requirements with
  automatic checks, side-by-side view, backups.
