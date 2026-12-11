// @vitest-environment node
/**
 * The CSS minifier turns `animation: 5s both` (no name) into `animation: none`, and the swipe on
 * the start page stood still on its first card. A name goes into the shorthand, or the parts are
 * written one by one.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

it('no animation shorthand without a name', () => {
  const css = readFileSync(join(import.meta.dirname, '..', 'src/styles/app.css'), 'utf8')
  const keyword = /^(none|infinite|both|forwards|backwards|alternate|reverse|normal|paused|running|linear|ease|ease-in|ease-out|ease-in-out|!important)$/
  const nameless = [...css.matchAll(/^\s*animation:\s*([^;]+);/gm)]
    .map((m) => m[1])
    .filter((v) => !v.split(/\s+/).some((t) => /^[a-z]/.test(t) && !keyword.test(t)) && v !== 'none' && !v.startsWith('none '))
  expect(nameless).toEqual([])
})
