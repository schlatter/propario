import { describe, expect, it } from 'vitest'
import { makeProduct, makeProperty, makeRequirement } from '../src/db/factories'
import { PRIORITIES, type Priority } from '../src/db/types'
import { de } from '../src/i18n/de'
import { en } from '../src/i18n/en'
import { priorityFor } from '../src/import/synonyms'
import { priorityText } from '../src/ui/Marks'
import { directionOf } from '../src/domain/ranking'
import { atLevel, evaluate, gaps, isReversed, levelOf, summarize, withBudget } from '../src/domain/requirements'

const depth = makeProperty('p', { name: 'Tiefe', type: 'number', unit: 'cm' })
const solid = makeProperty('p', { name: 'Massivholz', type: 'boolean' })
const props = new Map([depth, solid].map((x) => [x.id, x]))

const maxDepth = makeRequirement('p', {
  label: 'Max. Tiefe',
  priority: 'must',
  condition: { target: { kind: 'property', propertyId: depth.id }, op: 'lte', value: 40 },
})
const budget = makeRequirement('p', { label: 'Budget', priority: 'important', condition: { target: { kind: 'price' }, op: 'lte', value: 500 } })
const noSolid = makeRequirement('p', {
  label: 'Kein Massivholz',
  priority: 'exclusion',
  condition: { target: { kind: 'property', propertyId: solid.id }, op: 'isTrue' },
})
const manual = makeRequirement('p', { label: 'Schön', priority: 'wish' })

describe('evaluate', () => {
  it('passes and fails numeric limits', () => {
    expect(evaluate(maxDepth, makeProduct('p', { values: { [depth.id]: 38 } }), props)).toBe('pass')
    expect(evaluate(maxDepth, makeProduct('p', { values: { [depth.id]: 45 } }), props)).toBe('fail')
  })

  it('treats missing data as unknown, never as failure', () => {
    expect(evaluate(maxDepth, makeProduct('p'), props)).toBe('unknown')
    expect(evaluate(budget, makeProduct('p'), props)).toBe('unknown')
    // A value kept as raw text is unknown as well.
    expect(evaluate(maxDepth, makeProduct('p', { values: { [depth.id]: 'ca. 40?' } }), props)).toBe('unknown')
  })

  it('inverts exclusion criteria', () => {
    expect(evaluate(noSolid, makeProduct('p', { values: { [solid.id]: true } }), props)).toBe('fail')
    expect(evaluate(noSolid, makeProduct('p', { values: { [solid.id]: false } }), props)).toBe('pass')
  })

  it('uses manual results for requirements without a rule', () => {
    expect(evaluate(manual, makeProduct('p'), props)).toBe('unknown')
    expect(evaluate(manual, makeProduct('p', { checks: { [manual.id]: 'pass' } }), props)).toBe('pass')
  })
})

describe('the seven stored priorities, read as Must have and Nice to have', () => {
  const rule = (priority: Priority) =>
    makeRequirement('p', { priority, condition: { target: { kind: 'property', propertyId: depth.id }, op: 'gte', value: 60 } })
  const holds = makeProduct('p', { values: { [depth.id]: 70 } })
  const not = makeProduct('p', { values: { [depth.id]: 40 } })
  const missing = makeProduct('p')
  // Priority: level, then [blocked, qualified, fit] where the rule holds, where it does not, without a value, by hand met, by hand not met.
  const good = [false, true, null]
  const out = [true, false, null]
  const open = [false, false, null]
  const plus = [false, true, 100]
  const minus = [false, true, 0]
  const none = [false, true, null]
  const table: [Priority, string, unknown[][]][] = [
    ['must', 'must', [good, out, open, good, out]],
    ['important', 'nice', [plus, minus, none, plus, minus]],
    ['wish', 'nice', [plus, minus, none, plus, minus]],
    ['bonus', 'nice', [plus, minus, none, plus, minus]],
    ['exclusion', 'must', [out, good, open, good, out]],
    ['avoid', 'nice', [minus, plus, none, plus, minus]],
    ['info', 'note', [none, none, none, none, none]],
  ]
  it.each(table)('%s', (priority, level, expected) => {
    const r = rule(priority)
    const byHand = (v: 'pass' | 'fail') => ({ ...(v === 'pass' ? not : holds), checks: { [r.id]: v } })
    const got = [holds, not, missing, byHand('pass'), byHand('fail')].map((p) => {
      const s = summarize([r], p, props)
      return [s.blocked, s.qualified, s.fit]
    })
    expect(levelOf(priority)).toBe(level)
    expect(got).toEqual(expected)
  })

  it('both budget limits, for every stored priority', () => {
    for (const p of PRIORITIES) {
      const project = { id: 'p', budget: 500, budgetPriority: p, budgetMin: 100, budgetMinPriority: p }
      const rules = withBudget(project, [], { max: 'max', min: 'min' })
      const at = (price: number | null) => rules.map((r) => evaluate(r, makeProduct('p', { price }), props))
      const [yes, no] = isReversed(p) ? ['fail', 'pass'] : ['pass', 'fail']
      expect([at(300), at(600), at(50), at(null)], p).toEqual(
        p === 'info'
          ? Array(4).fill(['unknown', 'unknown'])
          : [
              [yes, yes],
              [no, yes],
              [yes, no],
              ['unknown', 'unknown'],
            ],
      )
    }
    const [, min] = withBudget({ id: 'p', budget: 1, budgetMin: 1 } as never, [], { max: '', min: '' })
    expect(levelOf(min.priority)).toBe('nice')
  })

  it('switching between the two never turns a check around, and leaves the same level as it is', () => {
    expect(PRIORITIES.map((p) => [atLevel(p, 'must'), atLevel(p, 'nice')])).toEqual([
      ['must', 'wish'],
      ['must', 'important'],
      ['must', 'wish'],
      ['must', 'bonus'],
      ['exclusion', 'avoid'],
      ['exclusion', 'avoid'],
      ['must', 'wish'],
    ])
  })

  it('the marks on the screen are read back from a table', () => {
    for (const m of [en, de]) {
      expect(priorityFor(`${m.level.must} (${m.level.mustNot})`)).toBe('exclusion')
      expect(priorityFor(`${m.level.nice} (${m.level.ratherNot})`)).toBe('avoid')
      expect(PRIORITIES.map((p) => priorityText(p, m))[4]).toBe(`${m.level.must}, ${m.level.mustNot}`)
    }
  })

  it('a note has no say in which value is better', () => {
    expect(directionOf(depth, [rule('info')])).toBeUndefined()
    expect(directionOf(depth, [rule('wish'), { ...rule('info'), condition: { ...rule('info').condition!, op: 'lte' } }])).toBe('higher')
  })
})

describe('summarize', () => {
  const reqs = [maxDepth, budget, noSolid, manual]
  it('blocks on a failed must criterion', () => {
    const s = summarize(reqs, makeProduct('p', { price: 300, values: { [depth.id]: 45, [solid.id]: false } }), props)
    expect(s).toMatchObject({ blocked: true, qualified: false, pass: 2, fail: 1, unknown: 1 })
  })
  it('qualifies when all blocking criteria are known to pass', () => {
    const s = summarize(reqs, makeProduct('p', { price: 900, values: { [depth.id]: 35, [solid.id]: false } }), props)
    expect(s).toMatchObject({ blocked: false, qualified: true, fail: 1 })
  })
  it('stays open when a must criterion is unknown', () => {
    const s = summarize(reqs, makeProduct('p', { values: { [solid.id]: false } }), props)
    expect(s).toMatchObject({ blocked: false, qualified: false })
  })
})

describe('requirements shown in the columns they concern', () => {
  it('maps rules to columns and gives each cell one verdict', async () => {
    const { cellCheck, requirementsByColumn } = await import('../src/domain/requirements')
    const byCol = requirementsByColumn([maxDepth, budget, noSolid, manual])
    expect([...byCol.keys()]).toEqual([`prop:${depth.id}`, 'price', `prop:${solid.id}`])
    const unfinished = makeRequirement('p', { priority: 'must', condition: { target: { kind: 'price' }, op: 'lte', value: '' } })
    expect(requirementsByColumn([unfinished]).size).toBe(0)
    const reqs = byCol.get(`prop:${depth.id}`)!
    expect(cellCheck(reqs, makeProduct('p', { values: { [depth.id]: 38 } }), props)).toBe('pass')
    expect(cellCheck(reqs, makeProduct('p', { values: { [depth.id]: 45 } }), props)).toBe('fail')
    expect(cellCheck(reqs, makeProduct('p'), props)).toBe('unknown')
    // Exclusion: having solid wood fails, not having it passes.
    expect(cellCheck(byCol.get(`prop:${solid.id}`)!, makeProduct('p', { values: { [solid.id]: true } }), props)).toBe('fail')
  })

  it('counts must and other requirements apart', async () => {
    const { splitByLevel } = await import('../src/domain/requirements')
    const items = [
      { result: 'pass', blocking: true },
      { result: 'pass', blocking: true },
      { result: 'fail', blocking: false },
      { result: 'unknown', blocking: false },
    ] as const
    expect(splitByLevel([...items])).toEqual({ must: { pass: 2, fail: 0, total: 2 }, nice: { pass: 0, fail: 1, total: 2 } })
  })
})

describe('new entries', () => {
  it('count as new for three days', async () => {
    const { isNew } = await import('../src/domain/display')
    const now = new Date('2026-11-18T12:00:00Z')
    expect(isNew('2026-11-15T12:00:01Z', now)).toBe(true)
    expect(isNew('2026-11-15T11:59:59Z', now)).toBe(false)
    expect(isNew('', now)).toBe(false)
    expect(isNew('2027-01-01T00:00:00Z', now)).toBe(false) // a clock far ahead does not keep it new forever
  })
})

describe('what stands between a product and the requirements before it is added', () => {
  const quiet = makeProperty('c', { name: 'Noise', type: 'number', unit: 'dB' })
  const sensor = makeProperty('c', { name: 'Sensor', type: 'boolean' })
  const props = new Map([quiet, sensor].map((p) => [p.id, p]))
  const on = (p: { id: string }, op: 'lte' | 'isTrue' | 'filled', value?: number) => ({ target: { kind: 'property' as const, propertyId: p.id }, op, value })
  const rule = (label: string, r: object) => makeRequirement('c', { label, ...r })
  const product = (values: object, more = {}) => makeProduct('c', { values: { ...values }, ...more })
  const of = (reqs: ReturnType<typeof makeRequirement>[], p: ReturnType<typeof makeProduct>) => {
    const g = gaps(reqs, p, props)
    return [g.misses.map((r) => r.label), g.open.map((r) => r.label)]
  }

  it('a must-have it fails, never a nice-to-have, and it changes with the level', () => {
    const loud = product({ [quiet.id]: 70, [sensor.id]: true })
    for (const [priority, misses] of [
      ['must', ['Quiet']],
      ['wish', []],
      ['info', []],
    ] as const)
      expect(of([rule('Quiet', { priority, condition: on(quiet, 'lte', 60) }), rule('Sensor', { condition: on(sensor, 'isTrue') })], loud)).toEqual([
        misses,
        [],
      ])
  })

  it('a check without a value is not known, at either level; what is judged by hand is not listed', () => {
    const reqs = [
      rule('Quiet', { condition: on(quiet, 'lte', 60) }),
      rule('Sensor', { priority: 'wish', condition: on(sensor, 'isTrue') }),
      rule('Feels good', {}),
      rule('Half a rule', { condition: on(quiet, 'lte') }),
      rule('Noise known', { condition: on(quiet, 'filled') }),
    ]
    expect(of(reqs, product({}))).toEqual([[], ['Quiet', 'Sensor', 'Noise known']])
  })

  it('what somebody judged by hand counts, and what is unwanted is missed when it is there', () => {
    const good = rule('Feels good', {})
    expect(of([good], product({}, { checks: { [good.id]: 'fail' } }))).toEqual([['Feels good'], []])
    expect(of([rule('No sensor', { priority: 'exclusion', condition: on(sensor, 'isTrue') })], product({ [sensor.id]: true }))).toEqual([['No sensor'], []])
  })
})
