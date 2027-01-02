# User guide

How to use Propario, from the first sign-in to the decision. The interface is in English and
German; this guide uses the English labels. To try everything without an account, open the
[demo](https://schlatter.github.io/propario/?demo) or **Try the demo** on your instance's start
page – its comparisons are invented and stay in your browser tab.

- [Getting in](#getting-in)
- [Comparisons](#comparisons)
- [Products](#products)
- [Fields](#fields)
- [Requirements](#requirements)
- [Deciding](#deciding)
- [What you bought](#what-you-bought)
- [Sharing](#sharing)
- [Importing tables and working with your AI](#importing-tables-and-working-with-your-ai)
- [Backup and restore](#backup-and-restore)
- [Settings](#settings)
- [On your phone](#on-your-phone)
- [When something does not work](#when-something-does-not-work)

## Getting in

Propario has no passwords. You sign in with a **passkey** – your fingerprint, face or device PIN.

1. Open the invitation link you were sent (each works once and for 14 days).
2. Choose your name and select **Create passkey and join**.
3. Propario shows your **recovery key**, once. Write it down or put it in your password manager:
   it is the only way back in if all your passkeys are lost.

On another device, sign in with the passkey from your phone, or add a passkey for that device
under _Settings → Passkeys_; a passkey you already have confirms the new one. Lost your passkeys? Choose **Lost your
passkey?** on the sign-in page and enter your recovery key; the used key is replaced by a new one. Then add a passkey in Settings
within 15 minutes. If that no longer works, sign in with the new recovery key once more.

## Comparisons

A **comparison** is one purchase: the sideboard, the laptop, the bike. _Comparisons_ lists yours
and the ones shared with you; search across comparisons and products, filter by category, and
show archived ones. The arrows sort them: last changed, the open ones first, the decided ones
first, or by name. The table symbol next to them shows one row per comparison instead of cards.
Both stay as you left them on this device.

- **New comparison:** opens at once. Give it a name and say in your own words what you are
  looking for and why, as you would tell a friend: what it is for, what you have now and what
  bothers you about it, links included. The text becomes the comparison's goal (in _Notes_); the
  category can be set next to the name at the top. Left without anything in it, by closing the
  start card or going back, the new comparison is removed again.
- **Get started:** a new comparison shows three steps instead of an empty table: name, goal (each
  link in it can become a product with one click) and, optionally, a budget; the candidates; and,
  optionally, what a product must be. A name and a few links are enough: with a candidate in, **Swipe** goes
  through them. A requirement typed here is a must; with a limit and a number, such as _Width at
  most 60 cm_, it gets its number field and an automatic check; width, height, depth and weight are
  offered with one click. The card stays while you work in it; **Swipe** or ✕ closes it, on this
  device. Opened again with a candidate in, it does not come back.
- **Optional with AI** (in the first step, once the comparison has a name): _Copy the request_
  hands your name, category, text, budget, requirements, and the products' names and links to the
  AI you use. A name is enough. It asks for a short overview, at most seven criteria with their
  reason, at most three of them Must have, and up to eight products with links and values, at once
  and without questions first. Chat on as long as you like: every later answer that changes
  something should end with both complete tables. Then copy the last answer once, paste it into the field that
  opened, and choose _Take its table_. In _Add from a table_ you make each criterion Must have
  or Nice to have, or leave it out; below a must-have stands at once which products miss it and
  where its value is not known. Nothing is saved before you add it. An AI may ignore the limits;
  Propario then shows all it sent. With your AI connected in Settings, _Ask_ sends the same request
  from here instead, and only when you click it.
- **Stage:** each comparison moves from _Researching_ to _Comparing_, _Decided_ and _Purchased_.
  In a comparison the stage is the coloured dot before its name; select it to change the stage.
- **At the top:** one main action that follows where you are: **Swipe** while products wait for
  your verdict, then **Duel**, once two products are starred or liked by everyone. The other one
  is the first entry of ⋯. **Share comparison** sits next to it.
- **⋯ menu:** edit _Name & category_, _Duplicate_, _New comparison like this_, _Archive_, _Export_
  (.xlsx, .ods, .csv or .json), _Add from a table_, _Delete_.
- **New comparison like this:** for the next purchase of the same kind. The new comparison has the
  fields, requirements, budget and category of this one, but none of its products, notes or
  decisions, and opens on its start card.
- **Tabs:** _Products_, _Requirements_, _Fields_ (once the comparison has fields) and _Notes_ (the
  goal of the purchase, the current system, reference links – anything that does not belong to one
  product).

## Products

![The products table of a comparison: pictures, prices against the budget, requirements met and not met, fit and verdicts.](images/table-light.png)

**Add a product** with **+ Product** next to the filter field, or the round **+** at the bottom, left of _Find and ask_ (on a phone the only one): type a name, or paste a shop link and press Enter.
With a link, Propario reads the page once and fills what it states about the product – picture,
name, brand, price, dimensions, data sheet. A line such as "Material: oak" also fills your field of
that name. Dimensions need their order stated ("W x H x D"); a bare "15 x 9 x 4 cm" is kept for you
to read, not guessed. Shops that refuse automated access are respected;
Propario then takes what the address itself says, and you can paste or drop a picture
yourself.

**The table** works like a spreadsheet:

- Edit a cell in place; sort by a column; drag rows to put them in your order.
- **Columns** chooses what is shown; drag a column edge to resize it, double-click to fit.
- **Load images** in the ⋯ menu fetches the main picture of every product that has a link but no
  picture yet.
- **Quick filters:** _Favourites_, _New_, _Found by me_, _Only eligible_ (meets all must
  criteria, on from the start), _Hide excluded_ and, once something
  is bought, _Hide bought_; the last two are kept with the comparison, for everyone; who only views it switches them for themselves. When a filter hides every product, **Show all**
  brings them back.
- **Details:** the rarer basics (GTIN, part number, type, variant, found by, picture address) wait
  under _More details_ and open by themselves once one is filled.
- **Advanced** filters with a query over any field, for example
  `Price < 800 AND NOT Selection = excluded` or `Fit >= 70 AND Eligible = yes`. Combine with
  `AND`, `OR`, `NOT` and brackets; quote names with spaces. The help next to the field lists
  every field you can use.

**Details:** select a product's name. The details show its pictures, price (with the date it was
seen – older than a week is marked), dimensions and every field, and the sections:

- **Pictures:** swipe or use the arrows; paste a picture anywhere in the details with Ctrl+V.
  A tap opens them large. _Edit picture_ is the same menu here, in the large view and in the one from _Side by side_. It makes the picture shown the
  main one, marks it as the dimension drawing or sets it _For 3D_, and adds, updates or deletes pictures. The
  main picture comes first, the dimension drawing last; its front and side view are found for 3D. _For 3D_
  takes the four corners of the front, side or back in any picture – also from _3D_, with _Front photo_.
- **Offers:** what different shops ask. The cheapest total including shipping becomes the price.
  With a shop link, _Cashback (shop)_ opens an overview of cashback portals to look the shop up
  there; nothing of the product goes along.
- **Tests & reviews:** ratings from tests and reviews, converted to one scale; product and shop
  ratings are kept apart. Links to price comparisons use the GTIN when there is one.
- **Decision & purchase:** _Final decision_, the purchase date, the day it arrived, and the
  return and warranty dates suggested from the day it arrived (from the purchase date if you enter
  none; for something only ordered or a _Private sale_ neither is suggested); _No longer in use since_ once it is replaced, broken or sold.

Step through the products with the arrows at the top of the details.

**Move to another comparison:** select products in the table and choose _Move to …_ in the ⋯ of the selection bar, or in the ⋮ of a product's details, then the
comparison. Pictures, offers, reviews, comments and the purchase come along; values go into
fields of the same name and unit, the others are kept under _Imported extras_. Verdicts, stars,
duel places and requirement checks stay behind, as they belong to the old comparison. You can
move into every comparison you can change.

## Fields

Fields are the columns of a comparison; each comparison has its own. Most come by themselves: from
a requirement such as _Width at most 60 cm_, from a shop page or from an imported table. To add or
change one yourself, choose _Edit fields_ at the top of **Columns** above the table, or
open the _Fields_ tab once there is one. A field has a type – text,
number (with a unit), yes/no, date, choice, rating or link – and can say whether **smaller or
larger is better**. A number typed or pasted with another unit is converted: _1.95 m_ becomes 195 cm. In _Side by side_ the best value then shows green and the worst red.
_Quick add_ offers common fields such as width, height, depth and weight.

**Calculated fields:** a number field can work itself out from the price and other number fields. Choose
_Calculate_ in its row of the _Fields_ tab (offered while the field is empty, or when it is named like _Price per …_): two parts, ÷, ×, + or −, and for ÷ and × a factor, such as price ÷
pieces × 100 for cents per piece, or price ÷ weight (g) × 1000 for the price per kg. The name helps:
_Price per piece_ starts with the field that counts the pieces. The value follows its parts, and requirements,
sorting, _Side by side_ and exports use it like any other. A value you enter wins; clear it to calculate again.
While a part is missing, the field stays empty. A calculated field cannot be a part of another one. Imports and
shop pages leave calculated fields alone; an Excel file imported as a new comparison brings the numbers, not the
calculation (a backup keeps it).

**LEGO sets:** when a comparison has a LEGO product, _Quick add_ also offers pieces, price per piece (calculated), minifigures, other figures,
theme, subtheme, release year and recommended age. A link to lego.com gives the set's name and number (LEGO refuses
automated access, so nothing more). For the rest choose _Fill from Brickset_ where the picture is missing or in the ⋮ of the set's
details: Propario reads the set's page at [Brickset](https://brickset.com), a LEGO database, shows
what it would take and fills only empty fields. The first time it adds the LEGO fields too. The set number
is the _Manufacturer part no._ under _More details_; type it there when Propario does not know it.
It also takes a missing picture, name and EAN. When _Theme_ is a choice field that does not offer the set's
theme yet, the theme becomes a new choice. Your own fields named like _Set number_ or _RRP_ are
filled too (the list price in euros). _Other figures_ are animals and big figures, counted from the set's
parts list (“6 owls, 1 spider”); some LEGO only numbers, so they are just “animals” or “creatures”, and
figures built from bricks are missing: correct the text as you like. The launch date, model size and what has no field go under
_Imported extras_. Brickset learns only the set number, from your server. The links to LEGO,
BrickLink and Brickset open in your own browser and carry only the set number.

## Requirements

Requirements say what the purchase has to do. Each is one of two:

| Priority         | Meaning                                                   |
| ---------------- | --------------------------------------------------------- |
| **Must have**    | Products that fail it are not eligible.                   |
| **Nice to have** | A plus: it counts for the fit, each as much as the other. |

Write what you do not want the other way round, as what it must be: _Depth at most 35 cm_, _Glass
doors: no_.

**Comparisons from before** may hold _Important_, _Wish_ and _Bonus_: they are all _Nice to have_ now
and count the same, so their **fit, and the order by fit, can change**. The same products are ruled
out as before. _Exclusion_ and _Avoid_ still describe what is unwanted: they show as _Must have_ with
the mark _must not_, and as _Nice to have_ with _better not_. In an Excel file they keep their old
word. _Info_ is a _Note_, which is not checked, until you choose one of the two. Nothing stored is
changed. To turn one of them round, delete it and add it again as what it must be.

Give a requirement an **automatic check** – the price, the brand or a field, a comparison and a value, such as
_Width (cm) at most 180_ or _Brand contains LEGO_ – and every product is checked: **green** met, **red** not met,
**grey** not known yet. Missing data never counts against a product, except in the check
_is filled in_, which is met once the field has a value and not met while it is empty; as a
_Must have_ it leaves the product in the table, so that you can fill it in. Without a check, or to
overrule it, select the result and set it by hand (met → not met → automatic). The budget is a
requirement too: at most, and optionally at least.

**Fit** is the share of the nice-to-haves a product meets, of those whose result is known. The **Overview** under the requirements shows every product against every
requirement at a glance.

![Requirements with priorities and automatic checks, and the overview of which product meets which.](images/requirements-light.png)

**Taste so far**, below the requirements, is what your verdicts say you are looking for. Propario works
it out afresh from every 👍 and 👎 (a star counts as 👍 where you gave no verdict). A number field
appears once most of what you like (three in four) lies on one side and most of what you dislike
on the other, such as _👍 ≤ 3 kg (3 of 4) · 👎 ≥ 5 kg (2 of 2)_: one outlier does not hide
it, and the numbers say how many lie there. A choice or yes/no appears once at least two liked products share a
value that the disliked ones mostly lack, such as _👍 oak · 👎 white_. It takes at least two
products you like and two you don't. Deciding together, each person has a column and _Together_ sums
everyone's verdicts; _people differ_ marks a field you see differently, so you can talk about
it. A lean is a guess, never a check: _Add as nice to have_ turns it into a requirement with an
automatic check, which you can then change like any other; not for the price, whose place is
the budget, and not where people differ.

![Taste so far: what Ada and Grace like and dislike, field by field, and where they lean apart.](images/taste-light.png)

## Deciding

On your own or with others: everyone on a comparison judges for themselves, and Propario brings
their judgements together.

- **Selection:** each product is _Open_, _Checked_ or _Excluded_. Excluding asks for a reason
  (looks, size, price, brand, shop, quality, reviews, other), which you can filter by later.
- **Favourite:** the star marks your favourites.
- **Verdict:** _I like it_, _Neutral_ or _I don't like it_ – yours, next to everyone else's.
- **Swipe:** go through the products one by one and like them or not – swipe, or use the arrow
  keys (↓ for neutral). A product without a picture shows its name large, with more of its fields. At the end you see what everyone likes.
- **Duel:** a knockout tournament, like a World Cup – two at a time, which is better? Who wins
  goes on, who loses is out, and the two who lose the semi-finals play for third place. Your
  favourites and what everyone likes take part; favourites are seeded first and get the byes. The
  drawing to scale waits folded under **Size comparison**. Below, the **tournament tree** and
  **How the places came about** show every duel behind a place; with several people you can look
  at each one's tree. Products leaving in the same round share a place. The first three get gold, silver and bronze, on a podium and in the table, and the winner gets
  confetti. A tap on a name chooses it. **New tournament** starts
  over, for example when products were added; a finished tournament is kept under **Earlier
  tournaments** (the last five). If someone played without a product others had, the joint
  ranking says so. Once two people have finished, their places are
  averaged into the **joint ranking** (who took part in more of
  their tournaments comes first, then the better average; _How the joint ranking comes about_
  shows the steps there); a sole first place can become the decision. Duels from
  before 0.29 stored no history and no longer count.
- **Side by side:** select products in the table and **Compare**. Best values are marked,
  _Only differences_ hides what is the same, and **Size comparison** draws the products to scale next to
  a person and the space your requirements leave – from the front, the side or above, side by
  side or overlaid, and in **3D**. A tap on a picture opens it large, with _Edit picture_ as in the
  details. On a phone that supports it, **View in your room** puts a
  product into your room.
- **Selected products** have a bar at the bottom: the balance compares them, its ⋯ updates their
  details, loads missing pictures, exports just them or deletes them, and ✕ clears the selection.
  On a computer, Ctrl-click (⌘ on a Mac) anywhere on a row selects it, and Shift-click, on the
  row or its checkbox, does the same to everything from the row you picked last to this one: it
  selects them, or unselects them if this one was selected.

![Three sideboards side by side, drawn to scale against the width the requirements allow.](images/side-by-side-light.png)

When you have decided, mark the product as the **Final decision** in its details and record the
purchase; the comparison's stage follows.

One comparison can hold several purchases, such as a tripod and a small one for the bag, or
several Lego sets: mark each as **Bought** in its details. The bar above the table names the
last three and links to all of them, and each one's row is marked _Bought_ with a green edge before its name.

## What you bought

**Bought** in the menu lists everything bought or ordered, from all comparisons you can see, as a
table: the day, the price, the shop, and until when it can go back or is under warranty. An open
return deadline is pointed out with an amber dot; the day it arrived shows when you point at the
date. **⋯ → Export** saves the table as you see it (.xlsx, .ods, .csv). **Ask AI** at the bottom
right hands your AI the table with your question, such as which warranties end soon. Ordered things have no return deadline until they
arrive, and count it from that day: enter _Arrived on_, which switches them to _Bought_, or choose _Bought_, which fills in
today.

When something is replaced, broken or sold, set **No longer in use since** in its details and
write why into the purchase note. It leaves the list (_Show retired_ brings it back) and the bar
above its comparison, but stays in the comparison's table, grey, as a reference next to its
successor. Choose it as the price reference there, or exclude it if you would rather not see it.

Marking a product as **Bought** while another one in the same comparison is still in use asks
whether it replaces one: **Retire …** takes one click and notes “replaced by …” in the old one's
purchase note. Several Lego sets replace nothing; then just leave it.

**⋯ → Add what you have** brings things bought in your other comparisons into this one as a
reference: the old sideboard with its measurements next to the candidates for its successor, or
what the last tripod cost. It is a copy, marked _Yours_: fields with the same name, type and
unit keep their values, its pictures come along, and it is not counted as bought a second time.
Everyone the comparison is shared with sees it.

**⋯ → For Homebox (.csv)** saves everything bought (not what is only ordered) as a file for the import of
[Homebox](https://github.com/sysadminsmedia/homebox), the self-hosted home inventory: name,
maker, model, purchase date, price, shop, warranty, the shop link, the EAN and a link back to
the comparison; retired things arrive archived. Importing a newer file updates the same items
instead of adding them again. Pictures do not come along: Homebox imports no attachments with a
table, add them there one by one.

## Sharing

Comparisons are private. To share one, select **Share comparison** at the top of the comparison
and choose for each person **Can view** or **Can edit**; **No access** takes it back. **Can view**
looks, swipes and duels: their verdicts, stars and rankings are their own, and they count in the
joint ranking. **Can edit** also changes products, requirements and the decision. Only people with an account on your instance can be chosen – the person
who looks after the instance invites them under _Settings → People on this instance_. If that is
you, you can do both at once: under **Invite someone to join** in _Share comparison_, choose the
access and create a link. Whoever opens it first creates an account and has the comparison right
away; the link works once, for 14 days, and can be revoked there until then. A
comparison shared for viewing shows _View only_: everything is there to read, and your own verdicts, stars and duels work.

**Which link for whom?** Both are in _Share comparison_:

|         | **Ask for an opinion** (guest link)         | **Invite someone to join**             |
| ------- | ------------------------------------------- | -------------------------------------- |
| For     | a friend who should only say what they like | people you decide with again and again |
| Needs   | nothing, the link is enough                 | an account with a passkey              |
| May     | swipe and duel in this one comparison       | what you choose: view or edit          |
| Made by | whoever owns the comparison                 | whoever looks after the instance       |
| Works   | 14 days, however often it is opened         | once, within 14 days                   |

**With a guest link,** open _Ask for an opinion_, enter the person's name, create the link and send it to them alone: whoever has
it is that person. They swipe, and once two products are in the running (your favourites and what
everyone with an account likes) they duel; until then the page asks them to come back later. Their
verdicts and duel appear as _Grace (guest)_ and count in the joint ranking, but do not change which
products are in the duels.

Guests see the comparison's name and, of each product that is not excluded, its name, brand, price,
pictures and all fields, also imported ones but none that holds links, and which products are in the duels. They do not see
your goal, notes, comments, budget, requirements, offers, shop links, purchases, or who said what.
If only you have judged so far, they can guess that the products in the duels are your choice.

**Does a guest turn out to be somebody you want to decide with?** If you also look after the instance,
choose **Invite to join** in their row, with the access, and send them that link; it works once, within
14 days. When they have created their account, their verdicts and duel stand under it, and the guest and
the guest link are gone. Two things change: they see the whole comparison, also your goal, notes,
comments, budget and who said what, and their verdicts count for which products are in the duels. Once they
have judged a product, what they do not like or have not judged drops out of the next duels unless somebody starred it; duels
already begun stay as they are. Whoever opens the link first gets the verdicts too, so send it to them
alone. From then on what they said is a member's like yours, also in copies and backups. Only this comparison comes along, not one they were asked about separately. Somebody who already
has an account cannot join this way: share the comparison with them and remove the guest.

**New link** gives the same guest another 14 days and stops the old link; their verdicts stay.
**Remove** deletes the name, the link, the verdicts and the duel, and ends an open invitation to join. Copies and downloaded backups never
contain what guests said. If your instance is only reachable in a VPN, guests are outside it: see
[self-hosting](self-hosting.md#guests-from-outside).

## Importing tables and working with your AI

**A new comparison from a table:** _Import_ → choose an Excel, CSV, Markdown, text or JSON file.
Each sheet becomes a comparison. The wizard shows the detected header row, what each column
becomes, the requirements and notes found below the products, and a preview – correct anything
before importing. Nothing is dropped silently: unknown columns become fields, values that do not
fit are kept as text. Many sheets at once: tick _Import as archived_ for the old
ones (a comparison with a bought product is _Bought_ otherwise) and use _Skip sheets already
imported_ when you run the same file again. Details: [Excel and table import](excel-import.md).

A comparison exported as **.json** comes back whole on _Import_ too: products, requirements,
notes and pictures, as a new comparison. That is the way to bring a comparison to another
Propario instance, for example when its pictures were fetched on a laptop the server's shops
would refuse.

**Into an existing comparison:** **⋯ → Add from a table**, then paste a table or choose a
file. A row with the same link, GTIN or name updates that product; the others are added; empty
cells change nothing. A table with _Priority_ and _Requirement_ columns adds requirements; its
_Rule_ (such as `Load capacity (kg) >= 2`, `Pressure sensor = yes` or `Type = sonic`) becomes an
automatic check. A field the comparison lacks is created with it: for a number, yes/no or text. Untick
one you do not want, and its requirement is checked by hand. A text has to match word for word. A number in another unit is converted, such as 35 cm for a field in mm. Where
the units do not belong together, the requirement is checked by hand and the column is not used. You
see every change before it is saved.

**Find and ask** – the button with the Propario sign bottom right in a comparison, with two tabs, _Search_ and _Ask AI_:

- **Search the shops:** Google Shopping, idealo, Geizhals and Amazon, and – used and on offer – eBay,
  Kleinanzeigen and mydealz, searched for the type of product you compare or any words you type.
  _Up to (€)_ starts at your budget; eBay and Kleinanzeigen search up to it, the others cannot be
  told a price. Searches open in a new tab and Propario adds no tracking. Found one? Paste its
  link into the field below.
- **Ask AI:** _Copy question_ copies the comparison – requirements, products, what is not met or
  not known – with your question, or, without one, asks which product fits best; _Copy product
  search_ copies it with a request for up to five more products, found on the web with their
  links. Choose ChatGPT or Claude under _Open in_ once, and copying opens it too. Then paste its
  answer into _Its answer_:
  - a **table** → _Take its table_ shows every change before it is saved. A long chat with several
    tables gives the last ones; choose another above the preview. Your AI proposes and you decide: columns that
    exclude, rank or mark a product as bought are left out;
  - **product links**, when it has no table of products → tick the ones you want and _Add_;
    Propario reads each page itself for picture, price and dimensions, so these come from the
    shop, not from the AI.

  The copy also carries everyone's verdicts and the [taste](#requirements) they add up to, so
  new suggestions fit what you liked. Names stay in Propario: people appear as A, B …, and A is
  you.

  This works with any subscription, ChatGPT Plus or Claude Pro included, and costs nothing extra.

- **With your AI connected** (Settings → _Your AI_): _Ask question_ and _Find new products_ ask it
  right here – finding new products lets it search the web. The answer appears in the panel; take its
  table or links as above. Nothing is sent
  until you press one of the buttons.
- To pick out products by their values – less than 40 cm deep, under €800 – the table's
  **Advanced** filter answers at once, without AI.

## Backup and restore

Your comparisons are stored on the server. Under **Backup**:

- **Download backup** saves everything you can see – comparisons, products, fields,
  requirements, ratings, decisions and pictures – in one JSON file.
- **Restore** loads such a file or a single exported comparison: **Add comparisons** keeps
  what you have and adds copies. With several in the file you choose which; those that are no longer
  there are ticked, so one deleted by mistake comes back alone; the others wait under _Already there_. **Replace my comparisons** adds the
  backup and then deletes the comparisons you owned before. If adding fails, or the file lacks fields or requirements that something in it needs, they stay. What comes back is
  private, so share it again; before it starts you see what others lose access to. Comparisons others share
  with you stay as they are. Either way, a product keeps the day it was found.

## Settings

- **Account:** your name (shown to people you share with), your **passkeys** (add one per
  device), a new **recovery key**, sign out here or on all devices, and deleting your account.
- **People on this instance** _(for the person who looks after it)_: invitation links, open
  invitations, removing accounts.
- **Language** and **Appearance** (system, light or dark).
- **People:** the names used for ratings and “found by”.
- **Your AI** _(optional)_: **Off** by default – Propario then sends nothing to any AI, and
  copying in _Find and ask_ still works. **On, with an API key**: connect Claude or ChatGPT with a key from
  the provider; it is stored encrypted and never shown again; choose the model, or remove the key
  at any time. Switching off again deletes the key. A chat subscription is not enough – see below.
- **About:** the running version, and links to this guide and to the source code.
- **Troubleshooting:** see below.

## On your phone

Propario installs as an app: on Android choose **Install app**, on iPhone **Share → Add to Home
Screen**. Installed, a product link shared from a shop app can go straight into a comparison:
**Share → Propario**, then pick the comparison. The title that comes with it names the product
when the shop page does not.

On a phone the table keeps the product column narrow and runs from edge to edge, so more fields
stay in view; the quick filters fold behind the filter button next to the filter field.

<img src="images/phone-details-light.png" width="280" alt="A product's details on a phone: its picture, price, dimensions and fields.">

## Add from any shop page

A share only carries the link and the name. The **Add to Propario** bookmark has your own browser read the
product page you are on: price, picture and data sheet, also from a shop that refuses your server
or shows it a captcha. Get it under **Settings → Add from any shop page**:

- **Computer:** drag _Add to Propario_ to the bookmarks bar.
- **Phone:** select **Copy bookmark address**, save any page as a bookmark, edit it, name it _Add to Propario_ and
  paste what you copied as its address. On a product page, type the name into the address bar and
  tap the bookmark. Not every phone browser runs such bookmarks.

A page often shows more than one product. Propario takes name, price and sizes from the one the
page is about; when that is not clear, the price stays empty. A bookmark saved with version 0.40.2
or earlier cannot tell them apart on every page: Propario says so and offers to set it up again.

While a product's picture and price are missing, its details show these steps in the picture's
place, with **Set up the bookmark**. On a product page, click the bookmark and pick the product it
completes, or a comparison to add it to. Only empty fields are filled; a product that
is already there gets what it is still missing. The bookmark sends only the page's product parts,
to your Propario and nowhere else; your server then copies the pictures from the shop.

## When something does not work

- **“Your AI” does not take my ChatGPT Plus or Claude Pro subscription:** right – a chat
  subscription does not include the API that Propario talks to. The API is a separate account at
  the provider ([OpenAI](https://platform.openai.com/), [Anthropic](https://console.anthropic.com/)),
  paid in advance and by use – usually a few cents a question, a little more when your AI searches
  the web for products. Without one, copy in _Find and ask_ → _Ask AI_: it works with any
  subscription. Connecting a subscription directly is not possible yet: OpenAI offers it only to
  selected partner apps so far.
- **“Your AI” says the API account has no credit, or is over its per-minute limit:** top up under
  _Billing_ at your provider. New API accounts start with low per-minute limits that rise with
  use; until then, wait a minute or ask your own question, which needs less than a search for
  more products. If there is no credit, you can also use _Copy question_ in _Find and ask_ without
  an API account.
- **“Your AI” says the API key was rejected:** it may have been deleted. Check it under
  _Settings_ → _Your AI_.
- **Propario does not start:** after a few seconds the page says where it stopped. **Reload**, or
  **Reset this browser** – it removes only Propario's copy in this browser; you stay signed in
  and everything is loaded again from the server.
- **Something odd on one device:** _Settings → Troubleshooting_ → switch on the detailed log, use
  Propario until it happens, then **Download support package** and pass it to whoever runs your
  instance. It holds technical details only, no contents of your comparisons.
- **“Not in the demo”:** reading shop pages and sharing need a real account.
