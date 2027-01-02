# Lin, first-time user

**Situation.** Sunday evening in a new flat, phone in one hand. Ada, a friend, sent a link: "We
found our washing machine with this. Try it for your desk!" Lin uses messages, maps, shop apps and
an AI chat, reads headings and buttons but no paragraphs, and leaves if something feels like work.

**Wants.** A desk for the corner of the bedroom, at most 100 €. Five are in the running:

- https://www.ikea.com/de/en/p/lagkapten-adils-desk-white-s29416758
- https://www.ikea.com/de/en/p/micke-desk-white-80213074/
- https://www.amazon.de/Schreibtisch-Computertisch-Natur-Schwarz-Metallgestell-Multifunktional/dp/B0D25VD4W9
- https://www.kaufland.de/product/479767695/
- from a neighbour, no link: an old oak desk, 40 €, 110 cm wide, 65 cm deep, 76 cm high

**Does not know.** What the app is, what it costs, where the data goes, or any of its special
words. Lin has signed in with a fingerprint before, but has not heard the word passkey.

**Screen and language.** Phone, 375 × 667, dark. English.

**Preparation.** Open your browser, then once: `run-code "async page => { await
page.context().credentials.install(); }"`. It stands in for the phone's fingerprint reader and
confirms by itself. Then open the invitation you were given.

## Try, in this order

1. Before you tap anything: what does this app do, for whom, and what happens if you go on?
   Answer from the first screen only.
2. Get in.
3. Get your five desks in, with what they cost and how big they are. If a shop gives nothing, you
   know only: "Desk 120, white, 59.99 €".
4. The corner is 125 cm wide and 60 cm deep, and 100 € is the limit. A drawer would be nice. Make the
   app take that into account. Which ones are out, and do you believe it?
5. Numbers say little to you. Find out how big the desks are next to each other, and next to you: you
   are 1.68 m tall. Does the picture fit the numbers?
6. You want to see them one at a time, full screen, and just say yes or no to each. Then you change
   your mind about one.
7. Let your AI chat look for more. Get from the app what you would paste there. Then be that AI: answer
   what it asks for, with two invented desks and links under `https://shop.example/`, and bring the
   answer back into the app. Open no real chat. Does the app take it as you expect?
8. Look at your best two next to each other and decide on one. Ordered today, it comes on Friday: note
   it.
9. Your flatmate Mia should say what she thinks, without having to sign up. Get something you could
   send her. Then be Mia: open it with `tab-new <link> --isolated-context=mia` and give your opinion on
   every desk. Go back (`tab-select 0`): what does Lin see of it?
10. The screen is too dark for you now, make it light. And Mia reads German better: can you have the
    app in German, and back?
