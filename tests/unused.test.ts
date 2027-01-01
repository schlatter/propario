// @vitest-environment node
/**
 * Nothing stays behind when a screen changes: a class name in app.css or a text in en.ts whose name
 * appears nowhere in the app's code fails here. It finds only the clear cases: a text called
 * `title` passes as long as anything is called that.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { en } from '../src/i18n/en'

const code = ['src', 'server']
  .flatMap((dir) => readdirSync(dir, { recursive: true, encoding: 'utf8' }).map((file) => join(dir, file)))
  .filter((file) => /(?<!\.test)\.(tsx?|js)$/.test(file) && !/i18n.[a-z]{2}\.ts$/.test(file))
  .concat('index.html')
  .map((file) => readFileSync(file, 'utf8'))
  .join('\n')

const names = new Set(code.match(/[\w-]+/g))
/**
 * Names put together in the code: `medal-${place}` uses every `medal-…`, `side${i}` uses `side0`.
 * One that starts with the variable, such as `${kind}-card`, is not seen: write it out.
 */
const starts = [...code.matchAll(/([\w-]+)\$\{/g)].map((m) => m[1])
const used = (name: string) => names.has(name) || starts.some((start) => (start.endsWith('-') ? name.startsWith(start) : name.replace(/\d+$/, '') === start))

it('every class name in app.css is used', () => {
  const css = readFileSync('src/styles/app.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const classes = new Set([...css.matchAll(/\.([a-z][\w-]*)(?=[^{};]*\{)/gi)].map((m) => m[1]))
  const unused = [...classes].filter((name) => !used(name))
  expect(unused, 'Used nowhere: remove them from src/styles/app.css').toEqual([])
})

const keys = (messages: object, path = ''): string[] =>
  Object.entries(messages).flatMap(([key, value]) => (value && typeof value === 'object' ? keys(value, `${path}${key}.`) : [path + key]))

it('every text in en.ts is used', () => {
  const unused = keys(en).filter((key) => !used(key.split('.').pop()!))
  expect(unused, 'Used nowhere: remove them from src/i18n/en.ts and de.ts').toEqual([])
})
