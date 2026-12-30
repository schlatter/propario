import { describe, expect, it } from 'vitest'
import { makeProduct, makeProject, makeProperty, makeRequirement } from '../src/db/factories'
import { planRequirements } from '../src/import/merge'
import { textToGrids } from '../src/import/table-text'
import { linksIn } from '../src/domain/links'
import { isNamed, planRules, ruleFromText, startNeeded, startSteps, untouched } from '../src/domain/start'

describe('links in a free text', () => {
  it('finds each link once, in order, without the punctuation after it', () => {
    const text =
      'Ours is too bulky: https://shop.example/tripod-big?id=1. Something like https://shop.example/mini, or https://www.shop.example/tripod-big?id=1&utm_source=x!'
    expect(linksIn(text)).toEqual(['https://shop.example/tripod-big?id=1', 'https://shop.example/mini'])
  })

  it('takes the link itself out of Markdown, also with escaped ampersands, once', () => {
    const md = '[https://shop.example/p?a=1&b=2](https://shop.example/p?a=1\\&b=2) and [https://shop.example/q](https://shop.example/q)'
    expect(linksIn(md)).toEqual(['https://shop.example/p?a=1&b=2', 'https://shop.example/q'])
  })

  it('finds nothing in a text without links', () => {
    expect(linksIn('A light tripod, www without scheme is no link')).toEqual([])
  })
})

describe('the steps of the start', () => {
  const project = makeProject({ id: 'c', description: '' })

  it('are all open in a new comparison, and the card is needed', () => {
    const s = startSteps(project, [])
    expect(s).toEqual({ goal: false, product: false })
    expect(startNeeded(s)).toBe(true)
  })

  it('are no longer needed once a candidate is there: goal, budget and requirements are optional', () => {
    const s = startSteps(project, [makeProduct('c')])
    expect(s).toMatchObject({ goal: false })
    expect(startNeeded(s)).toBe(false)
    expect(startNeeded(startSteps({ ...project, budget: 80 }, []))).toBe(true)
  })
})

describe('a requirement with a limit', () => {
  it('names the number field and the rule it checks', () => {
    expect(ruleFromText('Breite max. 60 cm')).toEqual({ name: 'Breite', unit: 'cm', op: 'lte', value: 60 })
    expect(ruleFromText('Traglast mindestens 2 kg')).toEqual({ name: 'Traglast', unit: 'kg', op: 'gte', value: 2 })
  })

  it('takes the unit of the chosen suggestion when none is typed', () => {
    expect(ruleFromText('Width at most 60', 'cm')).toEqual({ name: 'Width', unit: 'cm', op: 'lte', value: 60 })
    expect(ruleFromText('Weight at most 2 lb', 'kg')?.unit).toBe('')
  })

  it('stays a requirement checked by hand without a limit and a number', () => {
    expect(ruleFromText('Fits into the day bag')).toBeNull()
    expect(ruleFromText('Width at most')).toBeNull()
  })
})

describe('a new comparison left as it was', () => {
  const fresh = makeProject({ id: 'c', name: 'New comparison', description: '' })

  it('is untouched with its first name and nothing in it', () => {
    expect(untouched(fresh, 'New comparison', [], [], [])).toBe(true)
  })

  it('is kept once anything was written, added or set', () => {
    expect(untouched({ ...fresh, name: 'Travel tripod' }, 'New comparison', [], [], [])).toBe(false)
    expect(untouched({ ...fresh, description: 'Light' }, 'New comparison', [], [], [])).toBe(false)
    expect(untouched({ ...fresh, category: 'Photo' }, 'New comparison', [], [], [])).toBe(false)
    expect(untouched({ ...fresh, budget: 0 }, 'New comparison', [], [], [])).toBe(false)
    expect(untouched(fresh, 'New comparison', [makeProduct('c')], [], [])).toBe(false)
    expect(untouched(fresh, 'New comparison', [], [makeRequirement('c')], [])).toBe(false)
    expect(untouched(fresh, 'New comparison', [], [], [makeProperty('c')])).toBe(false)
  })
})

describe('rules of a table that cannot be checked automatically', () => {
  const draft = (propertyName: string | null, op: 'filled' | 'gte' | 'contains' | 'lte', value: number | string) => ({
    label: 'x',
    condition: { propertyName, op, value },
  })
  const text = makeProperty('c', { name: 'Set number', type: 'text' })

  it('are those that only ask whether a field the comparison lacks is filled in', () => {
    const drafts = [
      draft('Set number', 'filled', ''),
      draft('Theme', 'contains', 'City'),
      draft('Brand', 'filled', ''),
      draft(null, 'lte', 80),
      { label: 'Sturdy', condition: null },
    ]
    expect([...planRules(drafts, [text]).byHand]).toEqual([])
    expect([...planRules(drafts, []).byHand]).toEqual([0])
  })

  it('are those not understood, unless the words give a check', () => {
    const lost = (label: string) => ({ label, condition: null, rule: 'Theme: City' })
    expect([...planRules([lost('City'), lost('Price max. 80')], []).byHand]).toEqual([0])
    const table = '| Priority | Requirement | Rule |\n|---|---|---|\n| Must | Exact | Set number = 10316 |\n| Must | City | Theme: City |'
    const drafts = planRequirements(textToGrids(table), [])
    expect(drafts.map((d) => [d.condition, d.rule])).toEqual([
      [null, 'Set number = 10316'],
      [null, 'Theme: City'],
    ])
    expect([...planRules(drafts, [text]).byHand]).toEqual([0, 1])
  })

  it('are not those about a number field an earlier rule adds', () => {
    expect([...planRules([draft('Load (kg)', 'gte', 2), draft('Load (kg)', 'filled', '')], []).byHand]).toEqual([])
    expect([...planRules([draft('Load (kg)', 'filled', ''), draft('Load (kg)', 'gte', 2)], []).byHand]).toEqual([0])
  })
})

describe('a name of its own', () => {
  it('is any but the one a comparison is made with', () => {
    for (const name of ['New comparison', 'New comparison (2)', '', '  ']) expect(isNamed(name, 'New comparison')).toBe(false)
    for (const name of ['Electric toothbrush', 'New comparison of lamps', 'Lamp (2)']) expect(isNamed(name, 'New comparison')).toBe(true)
  })
})
