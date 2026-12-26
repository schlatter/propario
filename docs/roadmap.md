# Roadmap – ideas, not promises

A loose collection of what might come next, sorted by how soon it seems sensible. Nothing here is
a commitment, and anything may move, change or be dropped. What is decided goes into an issue;
what is done goes into [CHANGELOG.md](../CHANGELOG.md). The rule for anything with AI stays the
one in [AGENTS.md](../AGENTS.md): Propario works without it, and AI only proposes.

## Now

- **One link, everything there:** the shop-page reader for the shops people use most. Done:
  Amazon (its own markup), MediaMarkt and Saturn (JSON-LD of the linked variant and the data
  sheet in the page's preloaded state), each from the one product page. Amazon shows a captcha
  to many servers in data centres (seen on a hosted instance, not from a home connection): there
  it gets the honest "refuses" hint; its product API needs an affiliate account and is no option. eBay refuses
  Propario's requests (403, also its start page): it gets the honest hint, the name from the
  address and "copy the picture"; eBay's documented Browse API would need a developer account
  per instance and stays an option if people ask for it. Next: the untested shops from
  `scripts/check-shop-pages.ts`. Each shop gets a test with a saved page of invented content.
  Reading more than the one page behind a link is decided per shop; none needed it so far.
  What stays: Propario's own name, no disguised client, no way around a bot wall.

## Next

- **What you have now, as a yardstick:** a product can be marked as the one to be replaced (the
  bulky tripod, the old sideboard). It stands in the comparison for orientation, with its values
  and picture, but it is no candidate: no verdict, no duel, no fit, never the decision. Side by
  side and in the size comparison it is the line the candidates are measured against (lighter,
  smaller, cheaper than ours). The start card offers it for each link in the goal: _add as
  product_ or _this is what we have_. Optional, as everything at the start.
- **Test the path with a connected AI end to end** – asking, the answer, ticking its links,
  taking its table – with the server's answers faked in the browser, so it costs no tokens. The
  provider side is already tested with a stand-in (`server/ai.test.ts`). One of the answers is
  hostile, as text on a shop page could make it: an outside picture, HTML, and a link carrying
  notes in its address. Nothing of it may load, run or be added without a click.
- **See the whole link before adding it:** links in an AI's answer are ticked from the start, and
  a long address is cut short (`TakeAnswer.tsx`), so what a link carries can go unseen. Show it in
  full, or leave long ones unticked; which of the two is open.
- **A price limit for more shops** in "Find and ask", once a shop's search address for it is
  documented or stable (today: eBay and Kleinanzeigen).
- **Tests and best lists** – Stiftung Warentest and similar – as a source in "Find and ask".
- **From a question to a filter:** the AI turns "less than 40 cm deep" into the Advanced filter's
  query; only the field names go to it, the filtering stays Propario's.
- **Checks over several fields:** an automatic check looks at one field today, so "none of .de,
  .com and .app is free" needs a helper column or a hand-set _Excluded_ (seen when choosing an
  app's name). Next step: several conditions in one rule, joined by _and_ or _or_, such as
  `.de free = no and .com free = no and .app free = no` with the priority _Exclusion_. One way
  to write it – the requirement editor, the table import and an AI's answer go through the same
  parser. A rule only marks (_not eligible_, overridable); excluding stays a person's choice.
  Not planned: brackets, nesting, or rules that calculate values.

## Later

- **Read the page where it is open:** where a shop refuses the server (Amazon's captcha for
  data-centre addresses, eBay's 403), the person's own device has the page open anyway. Sharing
  from the shop's app or browser to Propario already brings link and title; a next step could
  bring the picture and price the device sees, sent by the person, never fetched behind their
  back. First check what the share sheet of Android and iOS hands over, and what a browser
  extension or bookmarklet would need without weakening the CSP.
- **Colours and other variants of one product:** today each colour is its own product with all
  its data copied. Better: one product with a variant picker above its picture, each variant
  with its own pictures, colour, price and link where they differ, and everything else shared.
  Open: whether a variant can be judged, excluded or chosen on its own (one colour fits the room,
  the other does not), or whether that needs real copies after all; and how the table, swipe
  and duel show a product with variants.
- **Copy products into another comparison**, several at once, when one candidate belongs to two
  decisions (the same shelf for the living room and the study). Moving does most of it already;
  a copy would leave the purchase behind, so it is not bought twice. Until then: _Duplicate_,
  then move the copy. Only when the case comes up for real, since copies drift apart.
- **More for what you bought:**
  - **The receipt as a file** (PDF or photo), since a warranty claim needs it: a new file type
    beside pictures, encrypted like them, served only as a download; needs a short security
    review first.
  - **Deadlines into the calendar:** an .ics file with every return and warranty deadline from
    _Bought_, for any calendar, without a reminder service or e-mail.
  - **Serial number** and **sold for** (date, price) as optional purchase fields, as Homebox has
    them; until then the purchase note holds them.
  - Pictures to Homebox through its API (today only by hand; its CSV import takes no
    attachments). Snipe-IT and Grocy read other formats; only when someone needs them.
- **Units in the profile:** metric or inches and pounds, chosen once per person; fields, checks,
  the size comparison and the shop-page reader convert to it.
- **Polish the app's texts**, in the voice of the start page: shorter, plainer, more like a
  person talks ([docs/brand.md](brand.md), Voice and "Text on screen"). First the 22 texts that
  were longer than 120 characters before the rule: `KNOWN_LONG` in
  [tests/text-length.test.ts](../tests/text-length.test.ts) lists them (import, merge, backup,
  filter help, AI errors, sign-in, picture view, debug). Each one: a sentence in the flow, the
  rest behind ⓘ as a `…Hint` or into the user guide, then off the list; English and German.
  Page by page, when the page is touched anyway.
- **A compact card view on phones**: small product cards one below the other, far smaller than
  in the swipe view. Either the phone's only view of the products or an extra one next to the
  table; first see whether the table that folds to its pictures is enough.
- **A short video in the README** – 10–15 seconds from a link to a decision: paste, swipe, duel,
  decide; what it should show best is still open.
- **A local AI** (Ollama, LM Studio …) for the whole instance, its address set by whoever runs
  it – not typed in by people, so the server cannot be pointed elsewhere.
- **Propario as a connector in ChatGPT or Claude** (MCP), so a chat subscription can work with a
  comparison – needs the instance reachable from the internet and a sign-in for the connector.
- **"Sign in with ChatGPT"** with one's subscription, should OpenAI open it beyond selected
  partners.
- **Exploring with an agent before a release**, writing what it finds as ordinary Playwright
  tests that then run without any AI (the idea behind
  [explore-compile-replay](https://github.com/pierridotite/explore-compile-replay)).
- **Labels and a shorter CI for some pull requests**, once there is a reason: CI takes about three
  minutes today, and docs are tested too (`tests/docs-consistency.test.ts`, Prettier). Worth a
  look when CI takes over ten minutes (then skip only the end-to-end story for changes that
  cannot affect it, inside a job that always runs, since all three checks are required), when
  outside contributors need triage (`area:server`, `area:docs`), or when release notes should come
  from pull requests instead of CHANGELOG.md. Not with labels as a switch for CI, and not with a
  labeler that needs write access.
