/**
 * What people see once after an update ("What's new"), at most four short lines per release,
 * in every language. Newest first. The full list is CHANGELOG.md.
 */
import type { Locale } from './i18n'

export interface Release {
  version: string
  notes: Record<Locale, string[]>
}

export const RELEASES: Release[] = [
  {
    version: '0.44.0',
    notes: {
      en: [
        'Start with your own AI: copy once, paste once. A name is enough, a budget and a goal help.',
        'In the preview you set each criterion to Must have or Nice to have and see which products fit.',
        'Requirements are only Must have or Nice to have, and every nice-to-have counts the same.',
        'So the fit of your existing comparisons, and their order by it, can change.',
      ],
      de: [
        'Start mit deiner eigenen KI: einmal kopieren, einmal einfügen. Ein Name genügt, Budget und Ziel helfen.',
        'In der Vorschau machst du jedes Kriterium zu Muss oder Wunsch und siehst, welche Produkte passen.',
        'Anforderungen sind nur noch Muss oder Wunsch, und jeder Wunsch zählt gleich viel.',
        'Dadurch kann sich in bestehenden Vergleichen die Eignung ändern, und damit die Reihenfolge nach Eignung.',
      ],
    },
  },
  {
    version: '0.43.0',
    notes: {
      en: [
        'Calmer to use: a clear symbol comes before words, and ✕ closes a dialog.',
        'One menu for a product’s pictures, “Edit picture”: main picture, dimension drawing, 3D.',
        'Links to Segmüller, Porta, Möbel Boss, JYSK and Roller bring width, height and depth.',
        'If you use the “Add to Propario” bookmark, set it up again (Settings).',
      ],
      de: [
        'Ruhiger zu bedienen: Ein klares Symbol steht vor dem Text, und ✕ schließt einen Dialog.',
        'Ein Menü für die Bilder eines Produkts, „Bild bearbeiten“: Hauptbild, Maßzeichnung, 3D.',
        'Links zu Segmüller, Porta, Möbel Boss, JYSK und Roller bringen Breite, Höhe und Tiefe mit.',
        'Falls du das Lesezeichen „Zu Propario hinzufügen“ nutzt, richte es neu ein (Einstellungen).',
      ],
    },
  },
  {
    version: '0.42.0',
    notes: {
      en: [
        'Links to IKEA and Höffner now bring width, height and depth.',
        'A parcel’s size is no longer taken for the product’s.',
        'Products you already have: “Update details” fills in the missing sizes.',
        'Please set up the “Add to Propario” bookmark again (Settings).',
      ],
      de: [
        'Links zu IKEA und Höffner bringen jetzt Breite, Höhe und Tiefe mit.',
        'Die Größe eines Pakets gilt nicht mehr als die des Produkts.',
        'Für vorhandene Produkte: „Details aktualisieren“ ergänzt die fehlenden Maße.',
        'Richte das Lesezeichen „Zu Propario hinzufügen“ bitte neu ein (Einstellungen).',
      ],
    },
  },
  {
    version: '0.41.0',
    notes: {
      en: [
        'Ask somebody for an opinion without an account: send a guest link from “Share comparison”.',
        'Guests can join later, and their verdicts and duel come along.',
        'A shop page with several products no longer mixes up names and prices.',
        'Please set up the “Add to Propario” bookmark again (Settings), or a price may be missing.',
      ],
      de: [
        'Frag jemanden ohne Konto nach der Meinung: mit einem Gastlink aus „Vergleich teilen“.',
        'Gäste können später beitreten; ihre Urteile und ihr Duell kommen mit.',
        'Eine Shopseite mit mehreren Produkten bringt Namen und Preise nicht mehr durcheinander.',
        'Richte das Lesezeichen „Zu Propario hinzufügen“ neu ein (Einstellungen), sonst fehlt evtl. ein Preis.',
      ],
    },
  },
  {
    version: '0.40.0',
    notes: {
      en: [
        'Requirements can check whether a field is filled in, such as the set number.',
        '“Hide bought” is a new quick filter, and the bar of bought products stays short.',
        'The round + to add a product is on the desktop too, bottom right.',
        '“Fill from Brickset” fills theme and subtheme even if your choice field does not offer them yet.',
      ],
      de: [
        'Anforderungen können prüfen, ob ein Feld ausgefüllt ist, z. B. die Setnummer.',
        '„Gekaufte ausblenden“ ist ein neuer Schnellfilter, und die Leiste mit Gekauftem bleibt kurz.',
        'Das runde + für ein neues Produkt gibt es jetzt auch am Desktop, unten rechts.',
        '„Von Brickset ergänzen“ füllt Themenwelt und Unterthema auch, wenn dein Auswahlfeld sie nicht kennt.',
      ],
    },
  },
  {
    version: '0.39.0',
    notes: {
      en: [
        'Number fields can calculate themselves, such as price ÷ pieces: choose “Calculate” in the Fields tab.',
        'Requirements can check the brand automatically.',
        'LEGO sets get number, pieces, figures and price per piece; “Fill from Brickset” reads the details.',
      ],
      de: [
        'Zahlenfelder können sich selbst berechnen, z. B. Preis ÷ Teile: „Berechnen“ im Tab „Felder“.',
        'Anforderungen können den Hersteller automatisch prüfen.',
        'LEGO-Sets bekommen Nummer, Teile, Figuren und Preis pro Teil; „Von Brickset ergänzen“ liest die Angaben.',
      ],
    },
  },
  {
    version: '0.38.0',
    notes: {
      en: [
        'Text you typed is no longer lost when it cannot be saved: Propario says so and lets you try again.',
        'An iPhone no longer zooms into the page when you tap a field, and small targets are easier to hit.',
        'Every page and every comparison has its own name in the browser tab.',
      ],
      de: [
        'Getippter Text geht nicht mehr verloren, wenn das Speichern scheitert: Du kannst es erneut versuchen.',
        'Ein iPhone zoomt beim Antippen eines Feldes nicht mehr, und kleine Ziele sind leichter zu treffen.',
        'Jede Seite und jeder Vergleich hat einen eigenen Namen im Browser-Tab.',
      ],
    },
  },
  {
    version: '0.37.0',
    notes: {
      en: [
        'A shop refuses Propario? The product’s details now show how your own browser fetches picture and price.',
        'The “Add to Propario” bookmark completes a product that is already in a comparison.',
        'Sharing from an app takes the product’s name along and says when a shop refused.',
        'The start page shows the product at first sight, in the dark theme too.',
      ],
      de: [
        'Ein Shop weist Propario ab? Die Produktdetails zeigen jetzt, wie dein Browser Bild und Preis holt.',
        'Das Lesezeichen „Zu Propario hinzufügen“ ergänzt ein Produkt, das schon in einem Vergleich ist.',
        'Teilen aus einer App nimmt den Produktnamen mit und sagt, wenn ein Shop abweist.',
        'Die Startseite zeigt das Produkt auf den ersten Blick, auch im dunklen Design.',
      ],
    },
  },
  {
    version: '0.36.0',
    notes: {
      en: [
        'The start page now plays the duel: four sideboards meet in the ring, the winner found in seconds.',
        'A cookie another site left on the same address no longer stops Propario from working.',
      ],
      de: [
        'Die Startseite spielt jetzt das Duell: vier Sideboards im Ring, der Sieger steht in Sekunden fest.',
        'Ein Cookie einer anderen Seite unter derselben Adresse stoppt Propario nicht mehr.',
      ],
    },
  },
  {
    version: '0.35.0',
    notes: {
      en: [
        'A new start page, also the website: a purchase as a chat, the six steps, why and questions.',
        'The demo starts from the website and its prices are down to earth.',
        'An order that has arrived counts as bought; private sales get no suggested deadlines.',
        'Import: finished sheets go into the archive, sheets already imported are skipped.',
      ],
      de: [
        'Eine neue Startseite, zugleich die Website: ein Kauf als Chat, die sechs Schritte, Warum und Fragen.',
        'Die Demo startet auf der Website, ihre Preise sind jetzt bodenständig.',
        'Eine angekommene Bestellung gilt als gekauft; bei Privatkäufen gibt es keine vorgeschlagenen Fristen.',
        'Import: fertige Tabellenblätter kommen ins Archiv, schon importierte werden übersprungen.',
      ],
    },
  },
  {
    version: '0.34.0',
    notes: {
      en: [
        'More from a shop page without AI: size, weight, material and colour from its text.',
        'Set up the “Add to Propario” bookmark again (Settings) so it reads these too.',
        'The large picture view has the pictures menu: update, add, set for 3D, make main, remove.',
        'The released image also runs on arm64, such as a Raspberry Pi 4 or 5.',
      ],
      de: [
        'Mehr von einer Shopseite ohne KI: Maße, Gewicht, Material und Farbe aus ihrem Text.',
        'Richte das Lesezeichen „Zu Propario hinzufügen“ (Einstellungen) neu ein, damit es das auch liest.',
        'Die große Bildansicht hat das Bilder-Menü: aktualisieren, hinzufügen, für 3D, Hauptbild, entfernen.',
        'Das veröffentlichte Image läuft auch auf arm64, etwa einem Raspberry Pi 4 oder 5.',
      ],
    },
  },
  {
    version: '0.33.0',
    notes: {
      en: [
        'Add from any shop page: the “Add to Propario” bookmark (Settings) reads the page you are on.',
        'Prices, sizes and weights are read and written the way your language writes numbers.',
        'Select several products with Shift-click and Ctrl-click (⌘ on a Mac).',
        'Pasting an AI’s answer with a table no longer adds products twice.',
      ],
      de: [
        'Von jeder Shopseite: Das Lesezeichen „Zu Propario hinzufügen“ (Einstellungen) liest die Seite.',
        'Preise, Maße und Gewichte werden so gelesen und geschrieben, wie man Zahlen auf Deutsch schreibt.',
        'Mehrere Produkte auswählen mit Umschalt- und Strg-Klick (⌘ auf dem Mac).',
        'Eine KI-Antwort mit Tabelle einzufügen legt Produkte nicht mehr doppelt an.',
      ],
    },
  },
  {
    version: '0.32.0',
    notes: {
      en: [
        'Taste so far: below the requirements, what your 👍 and 👎 say you are looking for.',
        'Each person has a column; “people differ” marks where you see it differently.',
        '“Add as wish” turns a lean into a requirement with an automatic check.',
        'Copied for your AI, the verdicts and taste go along (as A, B …), so suggestions fit.',
      ],
      de: [
        'Geschmack bisher: unter den Anforderungen, was eure 👍 und 👎 über eure Suche sagen.',
        'Jede Person hat eine Spalte; „uneinig“ zeigt, wo ihr es unterschiedlich seht.',
        '„Als Wunsch übernehmen“ macht aus einer Neigung eine Anforderung mit Prüfung.',
        'Für deine KI kopiert, gehen Urteile und Geschmack mit (als A, B …), damit Vorschläge passen.',
      ],
    },
  },
  {
    version: '0.31.0',
    notes: {
      en: [
        'A new tournament keeps your finished one: open it under “Earlier tournaments”.',
        'Products added since the draw? “New tournament” stands right by the notice.',
        'The joint ranking says when someone played without a product the others had.',
      ],
      de: [
        'Ein neues Turnier behält dein beendetes: zu öffnen unter „Frühere Turniere“.',
        'Neue Produkte seit der Auslosung? „Neues Turnier“ steht direkt beim Hinweis.',
        'Die gemeinsame Rangfolge sagt, wenn jemand ohne ein Produkt der anderen gespielt hat.',
      ],
    },
  },
  {
    version: '0.30.0',
    notes: {
      en: ['Joint ranking: open “How the joint ranking comes about” to see the steps behind it.', 'Swipe cards show yes and no fields as ✓ and ✕.'],
      de: ['Gemeinsame Rangfolge: „So entsteht die gemeinsame Rangfolge“ zeigt die Schritte dahinter.', 'Beim Swipen erscheinen Ja/Nein-Felder als ✓ und ✕.'],
    },
  },
  {
    version: '0.29.0',
    notes: {
      en: [
        'Duels are a knockout tournament: a tree shows how every place came about. Earlier duels no longer count.',
        'Gold, silver and bronze for the first three, and confetti for your winner.',
        'Comparing names? They fill the card, with more fields below, and a tap chooses in duels.',
        'Invite someone without an account right from a comparison.',
      ],
      de: [
        'Duelle sind ein K.-o.-Turnier: Ein Baum zeigt, wie jeder Platz entstand. Frühere Duelle zählen nicht mehr.',
        'Gold, Silber und Bronze für die ersten drei, und Konfetti für deinen Sieger.',
        'Namen vergleichen? Sie füllen die Karte, mit mehr Feldern darunter, und im Duell reicht ein Tipp.',
        'Lade jemanden ohne Konto direkt aus dem Vergleich ein.',
      ],
    },
  },
  {
    version: '0.28.0',
    notes: {
      en: [
        'An easier start: a new comparison asks for its name, what you are looking for and the candidates.',
        'One main action at the top: Swipe while products wait for you, then Duel.',
        'Shared for viewing? You can swipe and duel too, and count in the joint ranking.',
        'New comparison like this: the next purchase of the same kind starts with fields and requirements.',
      ],
      de: [
        'Leichterer Start: Ein neuer Vergleich fragt nach Namen, Gesuchtem und Kandidaten.',
        'Eine Hauptaktion oben: Swipen, solange Produkte auf dich warten, dann Duell.',
        'Nur zum Ansehen geteilt? Du swipst und duellierst trotzdem mit und zählst in der gemeinsamen Rangliste.',
        'Neuer Vergleich wie dieser: Der nächste Kauf derselben Art startet mit Feldern und Anforderungen.',
      ],
    },
  },
  {
    version: '0.27.0',
    notes: {
      en: [
        'Bought is a table now, ready to export as .xlsx, .ods or .csv, and you can ask your AI about it.',
        'Comparisons as compact cards or a table, sorted the way you like.',
        'Move one or several products into another comparison, with pictures, offers and comments.',
        'Shorter texts: explanations wait behind ⓘ.',
      ],
      de: [
        'Gekauft ist jetzt eine Tabelle, als .xlsx, .ods oder .csv exportierbar, und deine KI kann dazu gefragt werden.',
        'Vergleiche als kompakte Karten oder Tabelle, sortiert, wie du magst.',
        'Ein oder mehrere Produkte ziehen in einen anderen Vergleich um, mit Bildern, Angeboten und Kommentaren.',
        'Kürzere Texte: Erklärungen warten hinter ⓘ.',
      ],
    },
  },
  {
    version: '0.26.0',
    notes: {
      en: [
        'Bought: everything you bought in one list, with return and warranty dates, also for Homebox.',
        'Several products bought in one comparison; an old one stays there as a reference when retired.',
        'Add what you already have to a new comparison, to compare against it.',
        'A comparison exported as .json now brings its pictures to another Propario.',
      ],
      de: [
        'Gekauft: alles Gekaufte in einer Liste, mit Rückgabe und Gewährleistung, auch für Homebox.',
        'Mehrere Käufe in einem Vergleich; ein ausgemustertes bleibt dort als Referenz.',
        'Was ihr schon habt, kommt als Referenz in einen neuen Vergleich.',
        'Ein als .json exportierter Vergleich bringt seine Bilder jetzt mit zu einem anderen Propario.',
      ],
    },
  },
  {
    version: '0.25.0',
    notes: {
      en: [
        'On a phone, adding a product is a round + at the bottom, next to “Find and ask”.',
        'On a wide screen the details open in the middle.',
        'A long name of the bought product no longer pushes the page wider than a phone.',
      ],
      de: [
        'Auf dem Handy fügst du Produkte mit dem runden + unten neben „Finden und fragen“ hinzu.',
        'Auf großen Bildschirmen öffnen sich die Details in der Mitte.',
        'Ein langer Name des gekauften Produkts macht die Seite auf dem Handy nicht mehr zu breit.',
      ],
    },
  },
  {
    version: '0.24.0',
    notes: {
      en: [
        'Amazon links bring their picture, price, brand and GTIN.',
        'MediaMarkt and Saturn: price, brand and the full data sheet of the linked variant.',
        'Look up cashback for a product’s shop with one click.',
        'A comparison made a moment ago no longer vanishes briefly while Propario syncs.',
      ],
      de: [
        'Amazon-Links bringen Bild, Preis, Marke und GTIN mit.',
        'MediaMarkt und Saturn: Preis, Marke und das ganze Datenblatt der verlinkten Variante.',
        'Cashback für den Shop eines Produkts mit einem Klick nachsehen.',
        'Ein gerade angelegter Vergleich verschwindet beim Abgleich nicht mehr kurz.',
      ],
    },
  },
  {
    version: '0.23.0',
    notes: {
      en: [
        'A new comparison starts with its name and your own words instead of an empty table.',
        'Optional with AI: let it propose requirements and up to ten candidates, check everything first.',
        'Requirements like “Width at most 60 cm” are checked for you; common ones take one click.',
        'Products taken from a table fetch their picture and details from the shop page.',
      ],
      de: [
        'Ein neuer Vergleich startet mit Name und deinen eigenen Worten statt mit einer leeren Tabelle.',
        'Optional mit KI: Anforderungen und bis zu zehn Kandidaten vorschlagen lassen, alles vorher prüfen.',
        'Anforderungen wie „Breite max. 60 cm“ prüft Propario selbst; häufige gibt es mit einem Klick.',
        'Aus einer Tabelle übernommene Produkte holen Bild und Details von ihrer Shopseite.',
      ],
    },
  },
  {
    version: '0.22.0',
    notes: {
      en: [
        'On a phone, scroll the table sideways and the product column keeps just the pictures.',
        'Selected products have their own ⋯: update, load pictures, export or delete just them.',
        'Export as .xlsx, .ods, .csv or .json. Comparing is a balance now, a duel crossed swords.',
        'Side by side fits the screen: no empty space below, the size comparison opens when you want it.',
      ],
      de: [
        'Am Handy behält die Produktspalte beim seitlichen Wischen nur die Bilder.',
        'Ausgewählte Produkte haben ihr eigenes ⋯: nur sie aktualisieren, Bilder laden, exportieren oder löschen.',
        'Export als .xlsx, .ods, .csv oder .json. Vergleichen ist jetzt eine Waage, das Duell zwei Schwerter.',
        'Der Vergleich passt auf den Bildschirm: kein leerer Platz mehr, der Größenvergleich öffnet sich auf Klick.',
      ],
    },
  },
  {
    version: '0.21.0',
    notes: {
      en: [
        'The selection is a symbol now: a circle for open, a tick for checked, a cross for excluded.',
        'Against a price reference the note is short too: “Ref.” and the difference, like +€70.',
        'Rank, selection and price take less room.',
      ],
      de: [
        'Die Auswahl ist jetzt ein Symbol: Kreis für offen, Haken für geprüft, Kreuz für ausgeschlossen.',
        'Mit Preisreferenz ist die Notiz auch kurz: „Ref.“ und die Differenz, etwa +70 €.',
        'Platz, Auswahl und Preis brauchen weniger Raum.',
      ],
    },
  },
  {
    version: '0.20.0',
    notes: {
      en: [
        'More room for the data on a phone: a narrower product column and one row of tools.',
        'The stage is now the coloured dot before the name; tap it to change the stage.',
        '“+ Product” sits next to the filter, and “Load images” is in the ⋯ menu.',
        'Under the price, the difference to the budget is short now: −€500.01*.',
      ],
      de: [
        'Mehr Platz für die Daten am Handy: eine schmalere Produktspalte und eine Zeile für die Werkzeuge.',
        'Der Stand ist jetzt der farbige Punkt vor dem Namen, ein Tipp darauf ändert ihn.',
        '„+ Produkt“ steht neben dem Filter, „Bilder laden“ ist im ⋯-Menü.',
        'Unter dem Preis steht der Abstand zum Budget jetzt kurz: −500,01 €*.',
      ],
    },
  },
  {
    version: '0.19.0',
    notes: {
      en: [
        'New: “Find and ask” bottom right – find more products in shops, used and on deals.',
        'Ask your AI: copy the comparison into ChatGPT or Claude, paste the answer back – any subscription.',
        'Products from the answer come in with picture, price and dimensions read from the shop.',
        'With an API key your AI answers right here – off until you switch it on in Settings.',
      ],
      de: [
        'Neu: „Finden und fragen“ unten rechts – mehr Produkte finden, in Shops, gebraucht, als Schnäppchen.',
        'KI fragen: Vergleich in ChatGPT oder Claude kopieren, Antwort zurück einfügen – mit jedem Abo.',
        'Produkte aus der Antwort kommen mit Bild, Preis und Maßen direkt aus dem Shop.',
        'Mit API-Schlüssel antwortet deine KI direkt hier – aus, bis du sie in den Einstellungen einschaltest.',
      ],
    },
  },
  {
    version: '0.18.0',
    notes: {
      en: ['Settings and the start page link to the user guide and the source code.', 'A new line on the start page: “Compare faster, decide better.”'],
      de: [
        'Einstellungen und Startseite verlinken jetzt die Anleitung und den Quellcode.',
        'Neue Zeile auf der Startseite: „Schneller vergleichen, besser entscheiden.“',
      ],
    },
  },
  {
    version: '0.17.3',
    notes: {
      en: ['In your room, a tap sets the product down right where you tap.'],
      de: ['Im Raum stellt ein Tipp das Produkt genau dort ab, wo du hintippst.'],
    },
  },
  {
    version: '0.17.2',
    notes: {
      en: ['3D view tidied up: "Edit 3D model" opens the parts, and the ⓘ explains on a tap.'],
      de: ['3D-Ansicht aufgeräumt: „3D-Modell bearbeiten“ öffnet die Teile, das ⓘ erklärt beim Antippen.'],
    },
  },
  {
    version: '0.17.1',
    notes: {
      en: ['3D: arrow symbols to turn; shorter hints. In the room, one finger turns the product again.'],
      de: ['3D: Pfeilsymbole zum Drehen, kürzere Hinweise. Im Raum dreht wieder ein Finger das Produkt.'],
    },
  },
  {
    version: '0.17.0',
    notes: {
      en: [
        'In your room by AR, on phones that support it: set the product down, turn it, compare in place.',
        'Set a dimension drawing for 3D: views and form are read by themselves, e.g. from IKEA.',
        'Photos taken from an angle are straightened onto the front by their four corners.',
        'Fixed: turning in 3D or dragging corners no longer jumps to the next product.',
      ],
      de: [
        'Per AR im eigenen Raum, auf Handys, die das können: Produkt abstellen, drehen, vor Ort vergleichen.',
        'Maßzeichnung für 3D festlegen: Ansichten und Form werden selbst gelesen, z. B. von IKEA.',
        'Schräg fotografierte Fotos werden über vier Ecken gerade auf die Front gelegt.',
        'Behoben: Drehen in 3D oder Ecken ziehen springt nicht mehr zum nächsten Produkt.',
      ],
    },
  },
  {
    version: '0.16.0',
    notes: {
      en: [
        'Sizes to scale side by side and in duels – next to or over each other, with the space you have.',
        'Set a picture as front, side or back: a dimension drawing then stands to scale.',
        'The products in 3D, also from their details – a buffet’s base and top as parts.',
        'A shorter start page that leads straight into the demo.',
      ],
      de: [
        'Größen maßstabsgetreu, auch im Duell – neben- oder übereinander, mit dem Platz, den ihr habt.',
        'Bilder als Vorder-, Seiten- oder Rückansicht festlegen: Maßzeichnungen stehen dann im Maßstab.',
        'Die Produkte in 3D, auch aus den Details – Unterteil und Aufsatz eines Buffets als Teile.',
        'Eine kürzere Startseite, die direkt in die Demo führt.',
      ],
    },
  },
  {
    version: '0.15.3',
    notes: {
      en: ['Duels only between favourites and what everyone likes – the decision comes faster.'],
      de: ['Duelle nur zwischen Favoriten und dem, was allen gefällt – die Entscheidung kommt schneller.'],
    },
  },
  {
    version: '0.15.2',
    notes: {
      en: ['Duels: larger pictures; star and verdicts on each product, as in the table.'],
      de: ['Duelle: größere Bilder; Stern und Urteile an jedem Produkt, wie in der Tabelle.'],
    },
  },
  {
    version: '0.15.1',
    notes: {
      en: ['Duels: shorter texts, a progress bar, ✓ to choose and "Later" in the middle.'],
      de: ['Duelle: kürzere Texte, ein Fortschrittsbalken, ✓ zum Wählen und „Später“ in der Mitte.'],
    },
  },
  {
    version: '0.15.0',
    notes: {
      en: [
        'The demo has three comparisons – sideboard, headphones, robot vacuum – with new pictures.',
        'Filtered, the product tab shows how many of all ("14/66").',
        '"Reviews" is a new kind of exclusion reason.',
        'Same action, same name everywhere; a shorter start page.',
      ],
      de: [
        'Die Demo hat drei Vergleiche – Sideboard, Kopfhörer, Saugroboter – mit neuen Bildern.',
        'Gefiltert zeigt der Produkte-Reiter, wie viele von allen („14/66“).',
        '„Bewertung“ ist eine neue Art von Ausschlussgrund.',
        'Gleiche Aktion, gleicher Name überall; eine kürzere Startseite.',
      ],
    },
  },
  {
    version: '0.14.2',
    notes: {
      en: ['Not judged yet shows a question mark – no longer the neutral symbol.'],
      de: ['Noch nicht beurteilt zeigt ein Fragezeichen – nicht mehr das Neutral-Symbol.'],
    },
  },
  {
    version: '0.14.1',
    notes: {
      en: [
        'Duels only between your starred and liked products; "Later" puts one off.',
        'The table is sorted by the place from the duels.',
        'Verdicts: agreement as a number, a different verdict as its symbol.',
        'Swiping fits one screen, without the others’ verdicts.',
      ],
      de: [
        'Duelle nur zwischen deinen Favoriten und Gefällt-mir; „Später“ schiebt eins auf.',
        'Die Tabelle ist nach dem Platz aus den Duellen sortiert.',
        'Urteile: Übereinstimmung als Zahl, ein anderes Urteil als Symbol.',
        'Swipen passt auf einen Bildschirm, ohne die Urteile der anderen.',
      ],
    },
  },
  {
    version: '0.14.0',
    notes: {
      en: [
        'Duels: two side by side, the better one moves up – your first place after a few taps.',
        'Favourites are personal now; star right while swiping.',
        'Swiping: a larger picture, all pictures on a tap, and what the others said.',
        'Side by side: a bar and the difference for every number.',
      ],
      de: [
        'Duelle: zwei nebeneinander, das bessere steigt auf – dein Platz 1 nach wenigen Tipps.',
        'Favoriten sind jetzt persönlich; Stern direkt beim Swipen.',
        'Swipen: größeres Bild, alle Bilder auf Tipp, und was die anderen sagen.',
        'Vergleich: Balken und Differenz für jede Zahl.',
      ],
    },
  },
  {
    version: '0.13.3',
    notes: {
      en: ['After an update the app no longer hangs at the start when another window of it is frozen in the background.'],
      de: ['Kein Hängen mehr beim Start nach einem Update, wenn ein anderes App-Fenster im Hintergrund eingefroren ist.'],
    },
  },
  {
    version: '0.13.2',
    notes: {
      en: ['Pictures: pasting, dropping or choosing always adds a picture – none is replaced any more.', 'Ctrl+V adds a picture anywhere in the details.'],
      de: [
        'Bilder: Einfügen, Hineinziehen oder Wählen fügt immer ein Bild hinzu – keins wird mehr ersetzt.',
        'Strg+V fügt überall in den Details ein Bild hinzu.',
      ],
    },
  },
  {
    version: '0.13.1',
    notes: {
      en: ['Details: the shop link stands out; with a mouse, arrows at the picture’s edges step through the pictures.'],
      de: ['Details: Der Shop-Link fällt mehr auf; mit der Maus blättern Pfeile am Bildrand durch die Bilder.'],
    },
  },
  {
    version: '0.13.0',
    notes: {
      en: [
        'Details: large pictures you swipe through, price and dimensions on one line each.',
        'One “Pictures” menu and one ⋮ menu instead of many buttons; the verdict works like in the table.',
        'Export is one entry with Excel, JSON and “Copy for my AI”.',
      ],
      de: [
        'Details: große Bilder zum Durchwischen, Preis und Maße je in einer Zeile.',
        'Ein Menü „Bilder“ und ein ⋮-Menü statt vieler Knöpfe; das Urteil funktioniert wie in der Tabelle.',
        'Exportieren ist ein Eintrag mit Excel, JSON und „Für meine KI kopieren“.',
      ],
    },
  },
  {
    version: '0.12.2',
    notes: {
      en: ['The table shows only your verdict – neutral until you give one; a tap changes it.'],
      de: ['Die Tabelle zeigt nur dein Urteil – neutral, bis du eins gibst; ein Tipp ändert es.'],
    },
  },
  {
    version: '0.12.1',
    notes: {
      en: ['Fit and verdicts have their own columns again – compact rows.', 'Set your verdict right in the table: 👍 ⊖ 👎.'],
      de: ['Eignung und Urteile wieder in eigenen Spalten – kompakte Zeilen.', 'Dein Urteil direkt in der Tabelle setzen: 👍 ⊖ 👎.'],
    },
  },
  {
    version: '0.12.0',
    notes: {
      en: [
        'One way to judge: Open, Checked or Excluded, a star for favourites, and 👍 · neutral · 👎 from everyone.',
        'The fit sits under the requirements – and says “Must not met” where a must fails.',
        'Details: shop link under the picture, price in €, explanations behind a quiet ⓘ.',
        'Shops that refuse automated access say so; name and size come from the link instead.',
      ],
      de: [
        'Ein Bewertungssystem: Offen, Geprüft oder Ausgeschlossen, ★ für Favoriten, 👍 · neutral · 👎 von allen.',
        'Die Eignung steht unter den Anforderungen – und sagt „Muss nicht erfüllt“, wo ein Muss fehlt.',
        'Details: Shop-Link unter dem Bild, Preis in €, Erklärungen hinter einem dezenten ⓘ.',
        'Shops, die automatische Abrufe ablehnen, sagen das; Name und Maße kommen dann aus dem Link.',
      ],
    },
  },
  {
    version: '0.11.0',
    notes: {
      en: [
        'Changes show at once and are saved in the background – no more waiting after each tap.',
        'Your verdict in the details: like or not, also to put a wrong swipe right.',
        'Fields as a table like the requirements; every text field says what belongs in it.',
        'No more hanging start; Settings → Troubleshooting for a log and a support package.',
      ],
      de: [
        'Änderungen erscheinen sofort und werden im Hintergrund gespeichert – kein Warten mehr nach jedem Tippen.',
        'Dein Urteil in den Details: gefällt mir oder nicht, auch um einen falschen Wisch zu korrigieren.',
        'Felder als Tabelle wie die Anforderungen; jedes Textfeld sagt, was hineingehört.',
        'Kein hängender Start mehr; Einstellungen → Fehlersuche für Protokoll und Support-Paket.',
      ],
    },
  },
  {
    version: '0.10.0',
    notes: {
      en: [
        'New: “What Propario can do” in the menu – and as the start page for visitors.',
        'A demo with an invented comparison to try everything – nothing is saved.',
      ],
      de: [
        'Neu: „Was Propario kann“ im Menü – und als Startseite für Besucher.',
        'Eine Demo mit erfundenem Vergleich zum Ausprobieren – nichts wird gespeichert.',
      ],
    },
  },
  {
    version: '0.9.3',
    notes: {
      en: ['Upright pictures fit the gallery whole; the magnifier enlarges where you tap.', '“Reset this browser” now says clearly whether it worked.'],
      de: [
        'Hochformatige Bilder passen ganz in die Galerie; die Lupe vergrößert dort, wo du tippst.',
        '„Browser zurücksetzen“ sagt jetzt klar, ob es geklappt hat.',
      ],
    },
  },
  {
    version: '0.9.2',
    notes: {
      en: [
        'If Propario does not start, it now says why after a few seconds instead of staying blank.',
        '“Reset this browser” fixes a stuck start; you stay signed in.',
      ],
      de: [
        'Startet Propario nicht, sagt es nach wenigen Sekunden warum, statt weiß zu bleiben.',
        '„Browser zurücksetzen“ behebt einen hängenden Start; du bleibst angemeldet.',
      ],
    },
  },
  {
    version: '0.9.1',
    notes: {
      en: [
        'No more blank page in the installed app after an update: it reloads by itself.',
        'The logo’s magnifying glass now has its handle right at the ring.',
      ],
      de: [
        'Kein weißer Bildschirm mehr in der installierten App nach einem Update: Sie lädt sich selbst neu.',
        'Beim Logo sitzt der Lupengriff jetzt direkt am Ring.',
      ],
    },
  },
  {
    version: '0.9.0',
    notes: {
      en: [
        'New look: a new logo, and petrol and amber across the app.',
        'Add or update products from a pasted table or a file – also your AI’s answer.',
        '“Copy for my AI” now ends with a table the AI can answer in.',
        'Imports read CSV, Markdown, text and JSON as well as Excel.',
      ],
      de: [
        'Neuer Auftritt: neues Logo, Petrol und Bernstein in der ganzen App.',
        'Produkte aus einer eingefügten Tabelle oder Datei ergänzen oder aktualisieren – auch die Antwort deiner KI.',
        '„Für meine KI kopieren“ endet jetzt mit einer Tabelle, in der die KI antworten kann.',
        'Importe lesen neben Excel auch CSV, Markdown, Text und JSON.',
      ],
    },
  },
  {
    version: '0.8.0',
    notes: {
      en: [
        'Several pictures per product – a dimension drawing is found on the shop page where possible.',
        'Tap the picture: a full-screen gallery; the star marks the main picture.',
        'Step through products in the details with ‹ ›, the arrow keys or a swipe.',
        'By default only products still in the running are shown.',
      ],
      de: [
        'Mehrere Bilder pro Produkt – eine Maßzeichnung wird auf der Shopseite gesucht.',
        'Bild antippen: Galerie im Vollbild; der Stern markiert das Hauptbild.',
        'In den Details mit ‹ ›, Pfeiltasten oder Wischen von Produkt zu Produkt.',
        'Standardmäßig sind nur noch infrage kommende Produkte zu sehen.',
      ],
    },
  },
  {
    version: '0.7.0',
    notes: {
      en: [
        'Requirements as a compact table – with each one’s weight in the fit.',
        'Budget with at most and at least, each with its own priority.',
        'Own price rules move into the budget with one click.',
        'Missing fields are created from the requirement; rows move by dragging.',
      ],
      de: [
        'Anforderungen als kompakte Tabelle – mit dem Gewicht jeder einzelnen.',
        'Budget mit Höchst- und Mindestbetrag, jeweils mit eigener Priorität.',
        'Eigene Preisregeln wandern mit einem Klick ins Budget.',
        'Fehlende Felder entstehen aus der Anforderung; Zeilen verschiebt man per Ziehen.',
      ],
    },
  },
  {
    version: '0.6.0',
    notes: {
      en: [
        'Install Propario as an app – and share product links to it from other apps.',
        'On phones the filters fold away and more columns fit on screen.',
        'Copy a comparison for your own AI, with a question to answer.',
        'Selection as coloured pills; excluded products stand out in red.',
      ],
      de: [
        'Propario als App installieren – und Produktlinks aus anderen Apps hineinteilen.',
        'Auf dem Handy klappen die Filter weg, und mehr Spalten passen auf den Bildschirm.',
        'Einen Vergleich für die eigene KI kopieren, samt Frage.',
        'Auswahl als farbige Pillen; Ausgeschlossene fallen rot auf.',
      ],
    },
  },
  {
    version: '0.5.0',
    notes: {
      en: [
        'Every comparison has a budget – a must for every product.',
        'Prices are shown against the budget or a reference product of your choice.',
        'Side by side: best values green, worst red, with the distance to the best.',
        'Excluded products in italics; more products join the side-by-side view.',
      ],
      de: [
        'Jeder Vergleich hat ein Budget – ein Muss für jedes Produkt.',
        'Preise erscheinen im Verhältnis zum Budget oder zu einem Referenzprodukt deiner Wahl.',
        'Gegenüberstellung: beste Werte grün, schlechteste rot, mit Abstand zum besten.',
        'Ausgeschlossene kursiv; weitere Produkte lassen sich zur Gegenüberstellung hinzufügen.',
      ],
    },
  },
  {
    version: '0.4.1',
    notes: {
      en: [
        'New in the details: “Update from shop page” – shows what is new and asks first.',
        'The same link twice makes no second entry.',
        'Selected products: update them from their shop pages or delete them.',
      ],
      de: [
        'Neu in den Details: „Von der Shopseite aktualisieren“ – zeigt, was neu ist, und fragt vorher.',
        'Derselbe Link zweimal ergibt keinen zweiten Eintrag.',
        'Markierte Produkte: von den Shopseiten aktualisieren oder löschen.',
      ],
    },
  },
  {
    version: '0.4.0',
    notes: {
      en: [
        'Add by link: name, brand, dimensions and data sheet come from the shop page.',
        'Filters: quick chips, and an advanced query for any field.',
        'Requirements show right in their column – green or red.',
        'Exclusion reasons, “found on” and a larger picture in the details.',
      ],
      de: [
        'Per Link hinzufügen: Name, Marke, Maße und Datenblatt kommen von der Shopseite.',
        'Filter: Schnellfilter-Chips und eine erweiterte Abfrage über jedes Feld.',
        'Anforderungen erscheinen direkt in ihrer Spalte – grün oder rot.',
        'Ausschlussgründe, Funddatum und ein größeres Bild in den Details.',
      ],
    },
  },
  {
    version: '0.3.0',
    notes: {
      en: [
        'Check elsewhere: price comparisons, Amazon and Stiftung Warentest – without tracking.',
        'Offers from several shops; the cheapest becomes the price.',
        'Ratings from tests and reviews, and a weighted fit per product.',
        'Swipe mode: decide one product at a time.',
      ],
      de: [
        'Woanders prüfen: Preisvergleiche, Amazon und Stiftung Warentest – ohne Tracking.',
        'Angebote mehrerer Shops; das günstigste wird zum Preis.',
        'Bewertungen aus Tests und Erfahrungen, dazu eine gewichtete Eignung.',
        'Swipe-Modus: Produkt für Produkt entscheiden.',
      ],
    },
  },
  {
    version: '0.2.0',
    notes: {
      en: [
        'Propario now lives on a server: sign in with a passkey, no password.',
        'Share a comparison with others – to view or to edit.',
        'Product pictures: fetched from the shop link, pasted or dropped.',
        'Comparisons from this browser can be moved to your account under Backup.',
      ],
      de: [
        'Propario läuft jetzt auf einem Server: Anmeldung per Passkey, ohne Passwort.',
        'Vergleiche mit anderen teilen – zum Ansehen oder Bearbeiten.',
        'Produktbilder: aus dem Shop-Link geladen, eingefügt oder hineingezogen.',
        'Vergleiche aus diesem Browser lassen sich unter Sicherung ins Konto verschieben.',
      ],
    },
  },
]

/** The release part of a version like 0.2.0+4d837a1. */
export const releaseOf = (version: string) => version.split('+')[0]

export const notesFor = (version: string) => RELEASES.find((r) => r.version === releaseOf(version))
