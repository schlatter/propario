// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { de } from '../src/i18n/de'
import { en } from '../src/i18n/en'
import { figuresIn, figuresText, isPartsList } from '../src/shared/set-figures'

/** A row as in Brickset's parts lists. */
const row = (n: number | string, name: string, category = 'Animals & Nature') =>
  `<tr>\n<td><a href="/parts/1">1</a></td><td><img alt="<h1>${name}</h1>"></td><td class="textcenter">${n}</td><td>White</td>
<td class="x"><a href="/c">${category}</a></td><td>2</td><td class="y">${name}</td><td>1</td></tr>`
const list = (...rows: string[]) =>
  `<table><tr><th>Element</th></tr>${rows.join('')}</table><table><tr><td>Animals & Nature</td><td>14</td><td>23</td></tr></table>`

describe('figures that are no minifigures', () => {
  it('are counted by kind, whatever their number and colour', () => {
    const specs = figuresIn(list(row(1, 'SPIDER NO. 2'), row(2, 'OWL, NO. 9'), row(3, "OWL 'NO. 1'"), row(1, 'OWL, NO. 20'), row(1, 'ANIMAL NO. 31')))
    expect(figuresText(specs, de.lego.figure)).toBe('6 Eulen, 1 Spinne, 1 weiteres Tier')
    expect(figuresText(specs, en.lego.figure)).toBe('6 owls, 1 spider, 1 other animal')
  })

  it('stay unnamed where LEGO only numbers them; a big figure counts once', () => {
    const giant = [row(1, 'GIANT NO. 1 RIGHT HAND'), row(1, 'GIANT NO. 1 LEFT HAND')]
    const specs = figuresIn(list(row(1, 'CREATURE, W/ 1.5 HOLE, NO. 68'), row(2, 'CREATURE, W/ 1.5 HOLE, NO. 69'), ...giant))
    expect(figuresText(specs, de.lego.figure)).toBe('1 Großfigur, 3 Wesen')
    expect(figuresText(figuresIn(list(row(1, 'ANIMAL NO.11 ASSEMBLED, NO. 114'), row(1, 'ANIMAL NO. 17 - DECO NO. 1'))), de.lego.figure)).toBe('2 Tiere')
  })

  it('are not parts, plants or things named after an animal', () => {
    const names = [
      'HORN W. SHAFT',
      'TIP OF THE TAIL',
      'ELEPHANT TRUNK',
      "SPIDER'S WEB W. SHAFT",
      'HORSE, HEAD',
      'ANIMAL, HORN NO. 3',
      'HORSE, BRIDLE',
      'CREATURE, FIN, NO. 2',
      'DRAGON, WING NO. 2',
      'PLANT, NO. 1',
      'CATTAIL',
      'BIRDCAGE',
    ]
    expect(figuresIn(list(...names.map((n) => row(1, n))))).toEqual([])
    expect(figuresIn(list(row(1, 'OWL, NO. 9', 'Decorated Bricks'), row('1000', 'OWL, NO. 9')))).toEqual([])
    expect(figuresIn(list(row(1, 'FISH W. KNOB'), row(1, 'BAT')))).toHaveLength(2)
  })

  it('take only known kinds and small counts from the server', () => {
    const specs = [
      { name: 'toString', value: '3' },
      { name: 'owl', value: '6 <b>' },
      { name: 'Theme', value: '4' },
      { name: 'cat', value: '0' },
    ]
    expect(figuresText(specs, en.lego.figure)).toBe('')
    expect(figuresText([], en.lego.figure)).toBe('')
  })

  it('are looked for in Brickset’s parts lists only', () => {
    expect(isPartsList('https://brickset.com/inventories/99123-1')).toBe(true)
    for (const url of [
      'https://brickset.com/sets/99123-1/',
      'https://brickset.com.example/inventories/1-1',
      'https://x.example/?u=https://brickset.com/inventories/1',
    ])
      expect(isPartsList(url)).toBe(false)
  })
})
