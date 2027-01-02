# Lin, first-time user

**Situation.** Saturday morning on the sofa, phone in one hand. Ada, a friend, sent a link: "We
found our washing machine with this. Try it for your headphones!" Lin uses messages, maps and
shop apps, reads headings and buttons but no paragraphs, and leaves if something feels like work.

**Wants.** Headphones for the train, at most 150 €. Four are in the running:

- https://www.thomann.de/de/beyerdynamic_dt770_pro80_ohm.htm
- https://www.thomann.de/de/audio_technica_ath_m50_x.htm
- https://www.amazon.de/dp/B09XS7JWHH
- seen in a shop, no link: Sennheiser HD 450BT, 99 €

**Does not know.** What the app is, what it costs, where the data goes, or any of its special
words. Lin has signed in with a fingerprint before, but has not heard the word passkey.

**Screen and language.** Phone, 375 × 667. German.

**Preparation.** Open your browser, then once: `run-code "async page => { await
page.context().credentials.install(); }"`. It stands in for the phone's fingerprint reader and
confirms by itself. Then open the invitation you were given.

## Try, in this order

1. Before you tap anything: what does this app do, for whom, and what happens if you go on?
   Answer from the first screen only.
2. Get in.
3. Get your four headphones in, with what they cost.
4. You do not want to pay more than 150 €, they must weigh at most 300 g, and folding would be nice.
   Make the app take that into account. Which ones are out, and do you believe it?
5. The shop now asks 89 € for the Sennheiser, and you mistyped something. Correct both.
6. Find out which two are closest, look at them next to each other, and decide on one.
7. Your friend Mia should say what she thinks, without having to sign up. Get something you could
   send her. Then be Mia: open it with `tab-new <link> --isolated-context=mia` and give your
   opinion. Go back (`tab-select 0`): what does Lin see of it?
8. You bought the one you chose, yesterday, at the shop's price. Note it. Until when could you
   send it back?
9. Sign out. Come back in and find your headphones again.
10. Mia asks: "Who can see that, and what if you lose the phone?" Find the answer in the app.
