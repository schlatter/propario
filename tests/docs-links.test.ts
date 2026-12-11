// @vitest-environment node
/**
 * Every relative link and picture in the documentation points to a file that
 * exists – so a renamed file or screenshot cannot leave the docs pointing at nothing.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'

const root = join(import.meta.dirname, '..')
const markdown = [
  'README.md',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'GLOSSARY.md',
  ...readdirSync(join(root, 'docs'))
    .filter((f) => f.endsWith('.md'))
    .map((f) => `docs/${f}`),
]

/** Targets of Markdown links/images and of src, srcset and href attributes. */
function targets(text: string): string[] {
  const found = [...text.matchAll(/\]\(([^)\s]+)\)/g), ...text.matchAll(/\b(?:src|srcset|href)="([^"]+)"/g)].map((m) => m[1])
  return found.filter((t) => !/^(https?:|mailto:|#|data:)/.test(t)).map((t) => t.split('#')[0])
}

it.each(markdown)('%s links only to files that exist', (file) => {
  const missing = targets(readFileSync(join(root, file), 'utf8')).filter((t) => !existsSync(join(root, dirname(file), t)))
  expect(missing).toEqual([])
})
