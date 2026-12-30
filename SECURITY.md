# Security

## Reporting a vulnerability

Please report privately: on GitHub use _Security → Report a vulnerability_ (private advisory),
otherwise contact the maintainer directly. Do not open a public issue. You get an answer within
a week.

## The baseline

Propario follows one rule: **keep only what comparing needs, protect all of it, and say what
happens.** Every change is measured against this list; `npm run verify` checks most of it. No
switch turns a protection off, development included.

### Data minimisation

- No e-mail addresses, no passwords, no phone numbers. A display name and a passkey are enough.
- Comparisons are private by default; the owner shares each one explicitly, to view or to edit.
  Viewing includes judging for oneself: a viewer may write only their own verdict, star and
  duel ranking (`PERSONAL` in `src/shared/records.ts`), nothing shared, at the server's time, which
  marks the comparison as changed for its members. A personal field is always a map of entries, so
  nobody can replace it as a whole. In a shared comparison a new product brings only the entries of
  who adds it; what the owner wrote or restored while alone in it stays when they share it.
- A guest (`server/guests.ts`) is asked about one comparison without an account. Kept are a name, sealed,
  their verdicts and their duel, until the owner removes them, the comparison is deleted, or they join (the name goes, the rest is
  then their account's); the link's
  token only as a hash, for 14 days. The owner is told what guests see, the guest who sees their
  verdicts and until when. The guest's page keeps nothing in the browser but the address in its history.
- Pictures are re-encoded in the browser before upload (which drops EXIF/XMP metadata such as
  GPS position) and checked by their bytes on the server: one WebP, JPEG or PNG without animation, at most
  1.5 MB and 2048 pixels a side. The server no longer hands out a stored one that does not pass.
- Sessions end after 30 days unused and after 90 days in any case; invitations after 14 days or
  first use; sign-in challenges after 5 minutes. Expired rows are purged hourly; images no
  product refers to are removed after an hour.
- No analytics, no tracking, no third-party scripts, fonts or images.
- The service worker (`src/service-worker.js`) caches only versioned app files (`/assets/*`) and
  an offline page – never pages, API answers or pictures; each release clears the one before.
- Troubleshooting (`src/debug.ts`) is off by default and per device. When switched on, the
  browser keeps its last 400 technical events in localStorage: requests by method, path
  without query, status and duration; errors by message; start steps – no contents. Reports to
  the server log then carry the last 15 of them. The support package is a file the person
  downloads and passes on themselves; it holds the same technical details only.
- The demo (`src/demo.ts`) runs entirely in the browser tab, in its own browser database: its
  changes go nowhere, other server calls are refused before they are sent, and its data is
  removed when it ends. The website (`npm run build:site`) is that demo with the start page, plain
  files on GitHub Pages: it asks no server at all, and carries the CSP as a `<meta>`, so without
  `frame-ancestors` and the other headers – it holds only invented data.
- When the app breaks or hangs, the browser reports it to the server log (`/api/client-error`):
  a random reference, the start-up step, the version, the page's path without query, the error
  message and stack – no contents of comparisons. One sanitised line per report, at most 20 per
  address in 10 minutes, same origin only.
- People can download everything they can see and delete their account themselves; deletion
  takes the comparisons they own along, and their verdicts, stars and rankings out of the
  comparisons of others (`forgetPerson` in `server/store.ts`). The file for Homebox (`src/export/homebox.ts`) is such a
  download too: it holds what was bought. In it and in every CSV file, cells that a spreadsheet
  would run as a formula are kept as text (`src/domain/csv.ts`).
- _Add what you have_ copies a bought product into another comparison the person can edit
  (`src/domain/owned.ts`) – a copy, not a link, so everyone that comparison is shared with sees
  it on purpose and nothing of the source comparison opens up. Votes, ratings and checks stay
  behind; the browser only offers what it already holds for that person.
- One's own AI (`server/ai.ts`) is optional, per account and off until its person switches it on
  (`settings.useAi`, checked by the server); switching it off deletes the key. The API key is sealed with the
  account (`users.ai`), never sent back to the browser (only its last four characters), not part
  of the backups people download (server snapshots keep it sealed) and deleted with the
  account. A comparison goes to the provider only when its
  person presses _Ask_ or _Find new products_, as the same text the copy button beside it gives – without
  names of people – and only to the two fixed provider addresses (api.anthropic.com,
  api.openai.com); nothing typed by people decides where the server connects. Propario
  stores and logs neither requests nor answers; what the provider keeps is up to its terms. An answer's table changes nothing until it passes the
  preview of _Add from a table_, which names the site of
  each new product's link and picture address (the full text with the addresses is behind _Other table_); redirects and the page's own pictures go through the guard below. `PROPARIO_AI=off` switches it off for the instance.

### Encryption

- In transit: HTTPS only; `ORIGIN` must be https except for localhost. HSTS is sent on https.
- At rest: every comparison record, picture and personal setting is encrypted with AES-256-GCM
  (`server/crypto.ts`), bound to its row by associated data. The key `DATA_KEY` lives outside the
  data directory; the server refuses to start in production without it, and with a key that does
  not open the stored data. `npm run dev` encrypts too, with its own key in `.dev-data-key`; there
  is no unencrypted mode. A copied database or backup reveals
  ids, roles, timestamps, picture types, passkeys' public parts, people's display names and the
  notes on invitations. Guests' names are sealed.
- Secrets are never stored in clear: session tokens, invitation tokens, guests' tokens and recovery keys are
  SHA-256 hashes; passkeys are public keys.

### Access

- Passkeys only, with user verification (biometrics or device PIN). One-time recovery key. The one way
  in without a passkey is a guest's link, below.
- A session alone cannot create a new passkey or recovery key: a passkey of the account confirms
  each one. Only a session started with the recovery key may add one passkey without, within 15
  minutes.
- New accounts only through the one-time setup link (first account, printed to the server log)
  or an administrator's single-use invitation. An invitation may take one comparison along (to
  view or edit): only its owner can create such a link, whoever redeems it first gets that access,
  and deleting the comparison deletes the invitation. It may be meant for one guest of that comparison
  (below); it then carries no note, as notes are kept in clear and guests' names are not.
- **Guest links.** Whoever owns a comparison can ask one person for their opinion: one link is one guest
  in one comparison. It carries a random token of 256 bits after the `#`, which browsers send to no
  server; the page sends it in a header of its own, without a cookie or session. A proxy that logs request
  headers has to leave it out ([docs/self-hosting.md](docs/self-hosting.md#guests-from-outside)).
  - A guest is no account and no member: they exist only for `/api/guest…` (read, one picture, save), and
    every other route refuses them (`server/app.test.ts` asks each).
  - They get a fixed list of fields (`src/shared/guest-view.ts`): the comparison's name; the fields'
    names, types, units and calculations; of each product not excluded its brand, model, price, pictures and
    field values; which products are in the duels; their own name, verdicts and duel. Not the goal,
    notes, comments, budget, requirements, offers, shop links, fields that hold links, or purchases, nor who said what.
  - They write only their own verdicts and duel: no text, no uploads, no AI, nothing the server fetches.
    A duel starts with the line-up the server has at that moment. Their verdicts never change the
    line-up (`lineUp` in `src/domain/duel.ts`), so they cannot find out by trying what others said.
  - The owner can replace the link or remove the guest at any time. The token is checked again in the
    transaction that writes, so nothing is saved after that. Unknown, ended, replaced and removed links
    all get the same "not found".
  - A guest link never leads to an account: it works as often as it is opened and may have been passed on.
    The owner, if also administrator, may invite a guest to join with a link of its own that works once.
    The account gets an id of its own, and in the transaction that makes it the guest's verdicts and duel go
    to that id and the guest ends, with the link and every invitation meant for them (`guestJoined` in
    `server/guests.ts`): all of it or nothing (`server/guest-joins.test.ts`). The owner is told before that
    the person will see the whole comparison and that their verdicts then count for the line-up;
    the join page tells the person that what they said comes along. From then on it is treated like any member's.
  - A guest's id is recognisable as one (UUID version 8). Copies, restored backups and downloaded files
    take no guest's entries along, whichever page or file they come from.
  - Only what guests need can be opened to the internet
    ([docs/self-hosting.md](docs/self-hosting.md#guests-from-outside)). An address whose path
    means another one than it says (`/api/guest/../sync`, `//assets/api/sync`) is refused, so such a rule
    cannot be walked around.
- Every function that crosses user boundaries checks the acting person's role itself; "not
  found" also means "not yours" (`server/access.test.ts`).
- Rate limits on sign-in, recovery, registration, picture fetching, uploads and writes (3000
  write requests per account in 10 minutes), on links that open nothing (60 per address), and on what
  one guest loads and saves (3000 and 600).

### The web application (OWASP ASVS level 1)

- Strict Content-Security-Policy (`script-src 'self'`, no inline scripts, no `eval`,
  `img-src 'self' data: blob:`, `frame-ancestors 'none'`), plus `X-Content-Type-Options`,
  `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`,
  `Permissions-Policy` – on every response, refusals included. API answers are `private, no-store`.
  The policy allows WebXR (`xr-spatial-tracking`) for this origin only, for viewing a product in the
  room: the browser composes the camera picture itself; the page never gets camera access
  (`camera=()`), and nothing of it leaves the device.
- Session cookie `HttpOnly`, `SameSite=Strict`, `Secure` and `__Host-` prefixed on https.
- A tab names the account it was opened for when it loads or saves data, also after signing out. If
  another person has signed in in this browser since, the server refuses, and the tab starts anew as
  theirs. Pictures on a page and shop pages are asked for without it; the session's own rights apply.
- CSRF: every state-changing request must carry this instance's `Origin` (and JSON or an image).
- All input is validated before it reaches the database (`src/shared/records.ts`): only known
  fields with the expected types, ids are UUIDs, links http(s) only (also on render), pictures
  only from this server, size limits, also for what many changes add up to. The browser puts right
  what an older version stored before a rule existed (`repair`).
- Fetching a product page is guarded against SSRF: http(s) on ports 80/443, public addresses
  only and never the server's own (the addresses `ORIGIN` resolves to, as other services there may
  trust it), checked at connection time (DNS rebinding) and after every redirect, time and size
  limits, no cookies, SVG refused, signed-in users only.
- Facts read from a product page (GTIN, part number, price, name, brand, category, colour,
  description, data sheet, "Label: value" lines) are untrusted: only a GTIN with a valid check digit, a short plain
  part number, a euro amount and bounded single-line text pass, on the server and again in the
  browser (`src/shared/product-facts.ts`); the header carrying them is capped at about 6 KB.
  They fill only empty fields and are shown as plain text.
- _Fill from Brickset_ (`src/domain/lego.ts`) is such a page read too, through the same guards and
  checks, and only when someone asks for it. A second page, the set's parts list, is read when a field
  for its other figures is empty: only counts of known kinds are taken (`src/shared/set-figures.ts`). The addresses are fixed; of the product only the LEGO set
  number goes into them (digits, with the variant such as `-1`). A LEGO choice field that does not offer
  the value yet gets it as a new choice (one bounded line), shown before it is taken; shop pages never add choices.
- The title or text an app shares may become a product's name: untrusted, one short line, through the
  same check, shown before a comparison is chosen. An Amazon short link is replaced by the address it
  led to, only when that is a product on one of Amazon's own shops (`behindShortLink`); the
  short link stays among the product's further links, so it is recognised again.
- The _Add to Propario_ bookmark (`src/page-reader.js`) runs in the person's browser on the shop
  page they opened. It takes the parts describing its products, each kept apart (product metadata
  and structured data without reviews, authors or orders; of up to 20 parts marked as a product,
  outside header, side bars and pop-ups, the marked name, brand, numbers, prices, sizes, colour,
  material, description and picture address – texts only as shown, a name also from a header inside
  the product – and of their addresses the page's own, of any other only that it is another;
  data-sheet rows outside header, side bars and pop-ups and never ones with input fields;
  dimensions named in the product's text; lines of the page's text that begin with a label for
  size, weight, material or colour and a colon or number,
  outside the same parts and, as far as the page marks them, reviews and other products), the
  page's title and
  its address – as when a link is pasted, only tracking parameters and a password are removed
  from it (of an Amazon address all but the product with its title, variant and
  seller). All of it travels after the `#` of `/share`, which browsers send to no server; the
  browser's history keeps that address, and the shop's own scripts, among which the bookmark
  runs, could see it. Any site can open such an address, so it is untrusted: the same parser and
  checks as a page the server read, bounded in size and time, only http(s) links, and nothing is
  saved before the person picks a comparison or the product to complete. Pictures are still copied by the server through the
  guard above.
- Offers and outside ratings are checked entry by entry: exactly the known fields, numbers,
  http(s) links, ISO dates, at most 50 entries per product (`checkItems` in `src/shared/records.ts`).
- Links to other sites are built from a fixed list in the code (`src/domain/lookup.ts`) with
  encoded search terms, open with `noopener noreferrer`, and carry no tracking parameters.
- Errors show a reference, never a stack trace; the log has the details.

### The container (CIS Docker Benchmark)

Non-root user, read-only root file system, all capabilities dropped, `no-new-privileges`,
memory/CPU/process limits, a health check, rotated logs, published on `127.0.0.1` only (reach it
through the reverse proxy). Dependencies are pinned in `package-lock.json` and installed without
lifecycle scripts; npm adds a version only once it has been out for a week (`.npmrc`). The
only npm packages installed on top of the base image are the `dependencies` in `package.json` and
what those need themselves.

### Operations

- Security events (account created or deleted, sign-in and failures, recovery, passkeys,
  invitations, sharing, guests) are logged as `[audit]` lines with a shortened account id and no
  personal data.
- `npm run sbom` writes a CycloneDX bill of materials; `npm run deps` monthly; Dependabot weekly
  for npm, GitHub Actions and the base image, each version only a week after its release; actions
  pinned by commit, the base image by digest (`tests/supply-chain.test.ts` checks both). npm
  minor and patch updates merge by themselves once all required checks are green
  (`.github/workflows/dependabot-automerge.yml`); major versions, actions and the base image
  wait for a person.
- Every commit is scanned by gitleaks and a repository policy (no databases, workbooks, exports,
  personal terms); CI repeats the scan and the path rules on every tracked file, checks the npm
  registry's signature on every package, and runs the full test suite. A pull request that adds a
  package with a known weakness of high severity fails, development tools included. CodeQL
  (`.github/workflows/codeql.yml`) scans every pull request, those from forks too; findings of high
  severity or above block a merge. zizmor checks the workflows themselves, and only actions from
  GitHub and `gitleaks/gitleaks-action` may run (a setting of the repository).
- The files that matter most for security are listed in `.github/CODEOWNERS`. Except for
  Dependabot's updates, with their own rules above, only the maintainer changes them, after a
  separate security review. A check on every pull request refuses others and asks for the review's
  result (`.github/workflows/security-files.yml`); it cannot tell how good the review was. This and
  the two other checks of a pull request's description always run in the version on `main`, with
  nothing from the pull request; a passing result of the same name does not undo their no. All other
  checks run in the pull request's version, so the maintainer looks at `.github/` before every merge.
  GitHub blocks the event the three use (`pull_request_target`) in public repositories; a policy in
  the settings allows them this event and no other, and `tests/supply-chain.test.ts` refuses it
  everywhere else.
- All checks but those three wait for the maintainer's approval only until somebody has a first
  change merged here (a setting of the repository). After that, code nobody has read yet may run on
  GitHub's machines, with a token that can only read and without secrets. So green from these checks
  proves nothing until the maintainer has read the diff, up to the last commit. Before this
  repository ever gets a runner of its own, everybody outside needs the approval again.
- Each released image carries a signed provenance attestation (Sigstore, via GitHub): which
  workflow built it, from which commit. `gh attestation verify` checks it
  ([docs/self-hosting.md](docs/self-hosting.md)).

## What this is not

A technical baseline, not a certification. Known limits:

- The encryption key sits on the same server as the data, as it must for the server to read it.
  It protects copies and backups, not a fully compromised server.
- The browser keeps a cached copy of what the person may see (IndexedDB, and pictures in its
  cache) for speed; signing out deletes both, and so does the next start after a session ended. Anyone with access to an unlocked, signed-in device sees what that person sees.
- Whoever has a guest's link is that guest, the owner included. Passed on, it shows this comparison's
  products and can change this one guest's verdicts, until it ends or is replaced. Whoever first redeems a
  guest's invitation to join gets that guest's verdicts with the account.
- With few people, the line-up lets a guest guess: if only the owner has judged, it is what the owner
  likes or starred.
- A guest's verdicts are part of what a member can ask their own AI about, as a letter like everyone's.
  Snapshots of the whole instance made earlier still hold a removed guest's entries, encrypted, and those of
  one who joined under the guest's id.
- Concurrent edits merge field by field; two people changing the same field at the same moment:
  the later one wins.
