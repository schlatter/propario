/**
 * What was bought, as the table the page shows: for a spreadsheet (.xlsx .ods .csv) and, as
 * Markdown, for one's own AI with a question. Values stay plain (dates ISO, prices as numbers),
 * so a spreadsheet can sort and add them. Names of people are not in it.
 *
 * Pure: no browser, no Dexie, so it is tested on its own.
 */
import type { Product, Project } from '../db/types'
import { displayName } from '../domain/display'
import type { Messages } from '../i18n/en'

export interface BoughtItem {
  product: Product
  project: Project
}

type Cell = string | number | null

export function boughtTable(items: BoughtItem[], m: Messages): Cell[][] {
  const header = [
    m.field.product,
    m.bought.comparison,
    m.field.status,
    m.field.purchaseDate,
    m.field.purchasePrice,
    m.field.purchaseRetailer,
    m.field.returnUntil,
    m.field.warrantyUntil,
    m.field.receivedOn,
    m.field.retiredOn,
    m.field.purchaseNote,
  ]
  const rows = items.map(({ product: p, project }): Cell[] => [
    displayName(p, m),
    project.name,
    p.purchase.retiredOn ? m.purchase.retired : m.purchase[p.purchase.status],
    p.purchase.date,
    p.purchase.price,
    p.purchase.retailer,
    p.purchase.returnUntil ?? '',
    p.purchase.warrantyUntil ?? '',
    p.purchase.receivedOn ?? '',
    p.purchase.retiredOn ?? '',
    p.purchase.note,
  ])
  return [header, ...rows]
}

/** Cells as Markdown keeps them: backslashes and pipes escaped (backslashes first), no line breaks. */
const md = (c: Cell) =>
  String(c ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\s*\n\s*/g, ' / ')
    .trim()

/** The table with the person's question, to paste into their AI or to send when they ask. */
export function boughtForAi(items: BoughtItem[], m: Messages, question: string): string {
  const [header, ...rows] = boughtTable(items, m)
  const row = (cells: Cell[]) => `| ${cells.map(md).join(' | ')} |`
  return [
    `# ${m.bought.title}`,
    '',
    question.trim() || m.bought.askPrompt,
    '',
    row(header),
    `|${header.map(() => ' --- |').join('')}`,
    ...rows.map(row),
    '',
  ].join('\n')
}
