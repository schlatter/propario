# Glossary

The interface's words (English, the source language) and the code's. Translations use their own
words for the same things, in their language file (`src/i18n/de.ts`).

| Interface                 | Code                        | Meaning                                                                                                                                         |
| ------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Comparison                | `project`                   | One purchase decision with its products, fields and requirements.                                                                               |
| Product                   | `product`                   | One candidate.                                                                                                                                  |
| Field                     | `property` (`PropertyDef`)  | A column defined per comparison (type, unit).                                                                                                   |
| Requirement               | `requirement`               | What a product should meet; optionally checked automatically (`condition`).                                                                     |
| Must have, Nice to have   | `priority`, `levelOf`       | What rules a product out, and what is a plus. Seven stored values, read as two; `isReversed` marks what is unwanted (_must not_, _better not_). |
| Owner, can edit, can view | `owner`, `editor`, `viewer` | A person's role on a comparison.                                                                                                                |
| Invitation                | `invite`                    | Single-use link that admits a new account.                                                                                                      |
| Guest                     | `guest` (`guests.ts`)       | Someone asked about one comparison with a link of their own, without an account.                                                                |
| Recovery key              | `recovery key`              | One-time key to get back in without a passkey.                                                                                                  |
| Favourite                 | `favorites`                 | A person's own star on a product (old shared stars: `favorite`).                                                                                |
| Verdict                   | `votes`                     | A person's 👍 · neutral · 👎 on a product.                                                                                                      |
| Taste                     | `taste` (`taste.ts`)        | What the verdicts say, per field: worked out each time, never stored.                                                                           |
| Duel                      | `rankings` (`duel.ts`)      | Two products side by side in a knockout tournament, one per person.                                                                             |
| Find and ask              | `FindAndAsk`                | The panel bottom right: search shops for more products, or ask an AI.                                                                           |
| Bought, Ordered           | `purchase.status`           | `purchased`, `ordered`; the page _Bought_ lists both across comparisons.                                                                        |
| Arrived on                | `purchase.receivedOn`       | Return and warranty deadlines count from it, else from `purchase.date`.                                                                         |
| Retired                   | `purchase.retiredOn`        | No longer in use; stays in its comparison as a reference.                                                                                       |
| Yours                     | `ownedFrom`                 | A copy of something bought elsewhere, added as a reference; not bought here.                                                                    |
| Your AI                   | `ai` (`server/ai.ts`)       | A person's own Claude or ChatGPT, connected with an API key.                                                                                    |
| —                         | `change`, `seq`             | A create/patch/delete sent to the server; the counter the browser syncs by.                                                                     |
