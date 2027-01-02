# Excel import – how sheets are read

Derived from analysing two real, hand-maintained workbooks (about 50 comparison sheets plus one
workbook with separate product and requirement sheets). No data from them is stored in this repo;
tests use synthetic workbooks with the same layouts.

A comparison exported from Propario (`.json` with `"app": "propario"`) is not read as a table:
_Import_ restores it whole, pictures included (`parseBackup`, `restoreMerge` in
`src/db/backup.ts`).

## Layouts seen

1. **One sheet per comparison.** Header in row 1, one product per row. Common columns:
   `Anbieter`/`Hersteller`, `System`/`Modell`, `Auswahl` (ja/nein), `Preis`, `Gekauft` (date or free
   text), `Kommentar`, `Punkte`, a column named after a person (comments by that person), `Link`.
   Everything else is category specific (dimensions, RAM, energy class …). Below the products,
   free blocks such as `Anforderungen` (sometimes with `Must Have` / `Should have` / `Nice to have`,
   a budget like `500€`, limits like `Tiefe max.: 63`, or one column per person),
   `Aktuelles System`, `Ehemaliges System`, `Links`.
   Product links are often hyperlinks on the model cell, not a separate URL.
2. **Products and requirements on separate sheets.** Title rows above the header, an `ID` column,
   `Einschätzung` (Favorit / Kompromiss / Ausgeschieden / Ungeklärt), `Favoritenrang`,
   `Gefunden von`, units in headers (`Breite (cm)`), links as `=HYPERLINK("url";"text")` formulas.
   Requirement sheet with `Kategorie | Anforderung | Priorität | Details` and priorities
   MUSS, WICHTIG, WUNSCH, BONUS, VERMEIDEN, OPTION, OFFEN, INFO, POSITIV, FAVORIT.

## Rules

| Step                       | Rule                                                                                                                                                                                                                                                                                                                          |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Header row                 | Best of the first 20 rows by number of recognised column names (German and English synonyms, see `src/import/synonyms.ts`). A row containing _Anforderung_ + _Priorität_ marks a requirement sheet.                                                                                                                           |
| End of products            | First row whose first cell starts a section (`Anforderungen`, `… Anforderungen`, `Aktuelles System`, `Ehemaliges System`, `Links`, `Notizen`).                                                                                                                                                                                |
| Product rows               | Rows with a brand or model, or at least two mapped values.                                                                                                                                                                                                                                                                    |
| Unknown columns            | Become custom fields. Type is inferred: number (≥60 % numeric, unit from the header, else the one most values bring), yes/no, date, link, choice (few repeated short values), otherwise text.                                                                                                                                 |
| Units in values            | Converted into the field's: `1,95 m` is 195 in cm, `850 g` is 0.85 in kg. A number without a unit takes the header's or the field's, never a neighbour's. What cannot be converted (`3 kg` for a height) stays text.                                                                                                          |
| Values that do not fit     | Stored as raw text (shown in italics), never dropped.                                                                                                                                                                                                                                                                         |
| GTIN / EAN, MPN            | `EAN`, `GTIN`, `Herstellernummer`, `MPN` columns fill the product's identifiers. A GTIN is taken only as a clean digit string (Excel's scientific notation such as `4.00638E+12` is kept as raw text instead); a part number up to 64 characters.                                                                             |
| Price                      | Number when unambiguous (`1,500 €`, `1.234,50`), otherwise leading number plus the original text as price note (`830 – 900 €`).                                                                                                                                                                                               |
| `Gekauft`                  | Any value except “nein” marks the product as bought; dates become the purchase date, other text the purchase note. Projects with bought products get status _Purchased_.                                                                                                                                                      |
| Status                     | A comparison with a bought product is _Bought_, otherwise _Research_ (_Comparing_ with a favourite). Only the wizard's checkbox _Import as archived_ makes it _Archived_; nothing is archived by a guess. A re-run unticks sheets whose name exists (_Skip sheets already imported_).                                         |
| `Auswahl` / `Einschätzung` | ja/Favorit → favourite, nein/Ausgeschieden → excluded, anything else stays open and is kept under “Imported extras”.                                                                                                                                                                                                          |
| Person columns             | A column whose header is a known person (Settings → People) becomes that person's rating note (or stars for 1–5).                                                                                                                                                                                                             |
| Requirements               | Section rows become requirements. Priority words are mapped; free lines default to _Nice to have_. Budget lines become `Price ≤ x`. A limit (“max”, “bis”, “mindestens”, “min.”) plus a number becomes an automatic check when a numeric field with a matching name exists (`Maximale Tiefe – Maximal 45 cm` → `Tiefe ≤ 45`). |
| Notes                      | All other section content (current system, links, availability) goes into the comparison's notes.                                                                                                                                                                                                                             |
| Separate requirement sheet | Attached to the workbook's product sheet; the comparison is named after the file.                                                                                                                                                                                                                                             |

Every decision above is visible and changeable in the import wizard before anything is saved.

**Pasted into an existing comparison** (_Add from a table_, also an AI's answer to the start
request): the first product table updates and adds products as above; the first requirement table
(`Priority | Requirement | Rule | Description`, German headers too) adds the requirements the
comparison does not have in the same words. Here the comparison's fields count as known columns:
a column that names the product (model, brand, link or GTIN) and one of its fields make a product
table. A rule names a field with its unit in brackets, a
comparison and a value: a number, yes or no, or a plain name of one or two words (`Type = sonic`,
compared word for word). It checks the field of that name, or a new number, yes/no or text field, and `Price` checks
the price. Checked by hand are a rule the field's type cannot answer, several values in one rule
(`sonic or rotating`) and a number that must be met exactly. Without a rule, a limit and a number in
the requirement's words do the same as a rule.

An AI's answer taken from the chat field (_Take its table_) may hold several tables of a kind: the
last requirement table and the last product table with links are read, and the preview offers the others. Columns that
decide about a product (selection, reason for exclusion, rank, purchase, who found it) are left out of
it. In a person's own table they count, and the preview shows them on each new product. A product that is there takes over
selection (without the star), reason and rank as changes; purchase and who found it stay as they are.

**Columns only the export needs** (such as the verdicts column of _Copy question_, `Verdicts (A, B …)`)
carry a name no workbook uses by itself, and the import ignores exactly that header
(`src/import/synonyms.ts`, `ignore`): a person's own column called _Verdicts_ stays a field.
Every such column has a test for the way back (`tests/ai-export.test.ts`).

## Known limits

- Cells that Excel stored as dates by mistake (e.g. `5.4` typed into a date-formatted cell) arrive
  as dates; change the field type in the wizard if needed.
- Combined dimensions such as `60 x 185 x 60,5` stay text; add separate width/height/depth
  fields if you want automatic checks on them.
- Requirement text without a matching numeric field stays a manual check (click the mark to set it).
