/** What decides, in the preview of a table: a rule about something unwanted never reads as wanted. */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { makeRequirement } from '../src/db/factories'
import type { Priority } from '../src/db/types'
import { I18nProvider } from '../src/i18n'
import { en } from '../src/i18n/en'
import { MergeCriteria } from '../src/pages/MergeCriteria'

const panel = (priority: Priority, known: string[]) => {
  const rules = [makeRequirement('c', { label: 'Glossy front', priority })]
  const props = { rules, drafts: [], levels: new Map(), onLevel: () => undefined, ruleText: () => '', known, requirements: rules, products: [] }
  return renderToStaticMarkup(createElement(I18nProvider, null, createElement(MergeCriteria, props)))
}

it('an exclusion says "must not", also under the heading "Must-haves"', () => {
  expect(panel('exclusion', [])).toContain(en.merge.musts)
  expect(panel('exclusion', [])).toContain(en.level.mustNot)
  expect(panel('exclusion', ['Quiet'])).toContain(en.level.mustNot)
  expect(panel('must', [])).not.toContain(en.level.mustNot)
})
