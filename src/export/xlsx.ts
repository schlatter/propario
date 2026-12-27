import { isFavorite, statusOf } from '../domain/verdict'
import { written, decimalOf, plainNumber, type Decimal } from '../domain/values'
import * as XLSX from 'xlsx'
import type { ProjectBundle } from '../db/repo'
import type { PropertyDef } from '../db/types'
import { withCalculated } from '../domain/formula'
import { evaluate, opText } from '../domain/requirements'
import type { Messages } from '../i18n/en'
import { exclusionText } from '../domain/display'
import { guarded } from '../domain/csv'

/** Rule as text, readable by humans and by the importer ("Tiefe (cm) ≤ 40"). */
export function ruleText(b: ProjectBundle, m: Messages, reqIndex: number): string {
  const c = b.requirements[reqIndex].condition
  if (!c) return ''
  const prop = c.target.kind === 'property' ? b.properties.find((p) => p.id === (c.target as { propertyId: string }).propertyId) : null
  const name = c.target.kind !== 'property' ? m.field[c.target.kind] : prop ? (prop.unit ? `${prop.name} (${prop.unit})` : prop.name) : '?'
  if (c.op === 'isTrue' || c.op === 'isFalse') return `${name} = ${c.op === 'isTrue' ? m.common.yes : m.common.no}`
  if (c.op === 'filled') return `${name} ${m.op.filled}`
  if (c.op === 'contains') return `${name} ${m.op.contains} ${c.value ?? ''}`
  return `${name} ${opText(c.op, m)} ${written(c.value, decimalOf(m.locale))}`
}

function propHeader(p: PropertyDef) {
  return p.unit ? `${p.name} (${p.unit})` : p.name
}

/** Rows as a sheet. SheetJS takes an object for a ready cell, a formula too: no value may be one. */
const sheetOf = (rows: unknown[][]) => XLSX.utils.aoa_to_sheet(rows.map((row) => row.map((v) => (typeof v === 'object' ? null : v))))

/** Builds a workbook whose headers the importer recognises again (round trip). */
export function bundleToWorkbook(b: ProjectBundle, m: Messages): XLSX.WorkBook {
  const props = new Map(b.properties.map((p) => [p.id, p]))
  const people = [...new Set(b.products.flatMap((p) => p.ratings.map((r) => r.person)).filter(Boolean))]
  const header = [
    m.field.brand,
    m.field.model,
    m.field.productType,
    m.field.price,
    m.field.priceNote,
    m.field.gtin,
    m.field.mpn,
    m.field.retailer,
    m.field.url,
    m.field.variant,
    m.field.candidate,
    m.field.exclusionReason,
    m.field.foundBy,
    ...b.properties.map(propHeader),
    ...people,
    m.field.overall,
    m.field.pros,
    m.field.cons,
    m.field.comments,
    m.field.description,
    m.field.purchaseDate,
    m.field.purchasePrice,
    ...b.requirements.filter((r) => r.priority !== 'info').map((r) => `${m.excel.result}: ${r.label}`),
  ]
  const rows: (string | number | boolean | null)[][] = [header]
  for (const p of withCalculated(b.products, b.properties)) {
    const ratingOf = (person: string) => {
      const r = p.ratings.find((x) => x.person === person)
      if (!r) return null
      return r.stars !== null && !r.note ? r.stars : [r.stars ? '★'.repeat(r.stars) : '', r.note].filter(Boolean).join(' ')
    }
    rows.push([
      p.brand,
      p.model,
      p.productType,
      p.price,
      p.priceNote,
      p.gtin ?? '',
      p.mpn ?? '',
      p.retailer,
      p.url,
      p.variant,
      isFavorite(p) ? m.verdict.favorite : m.candidate[statusOf(p)],
      exclusionText(p, m),
      p.foundBy,
      ...b.properties.map((prop) => {
        const v = p.values[prop.id]
        if (v === undefined || v === null) return null
        if (typeof v === 'boolean') return v ? m.common.yes : m.common.no
        return v
      }),
      ...people.map(ratingOf),
      p.overall,
      p.pros,
      p.cons,
      p.comments,
      p.description,
      p.purchase.status === 'purchased' ? p.purchase.date || m.purchase.purchased : p.purchase.status === 'ordered' ? m.purchase.ordered : null,
      p.purchase.price,
      ...b.requirements.filter((r) => r.priority !== 'info').map((r) => m.check[evaluate(r, p, props)]),
    ])
  }
  const wb = XLSX.utils.book_new()
  const ws = sheetOf(rows)
  // Keep product links clickable in Excel.
  const urlCol = 6
  b.products.forEach((p, i) => {
    if (!p.url) return
    const ref = XLSX.utils.encode_cell({ r: i + 1, c: urlCol })
    if (ws[ref]) ws[ref].l = { Target: p.url }
  })
  ws['!cols'] = header.map((h) => ({ wch: Math.min(Math.max(String(h).length + 2, 10), 40) }))
  XLSX.utils.book_append_sheet(wb, ws, m.excel.productsSheet.slice(0, 31))

  const reqRows = [[m.field.category, m.field.requirement, m.field.priority, m.field.description, m.field.rule]]
  b.requirements.forEach((r, i) => reqRows.push([r.category, r.label, m.priority[r.priority], r.description, ruleText(b, m, i)]))
  XLSX.utils.book_append_sheet(wb, sheetOf(reqRows), m.excel.requirementsSheet.slice(0, 31))

  if (b.project.notes || b.project.description) {
    const notes = [b.project.description, b.project.notes]
      .filter(Boolean)
      .join('\n\n')
      .split('\n')
      .map((l) => [l])
    XLSX.utils.book_append_sheet(wb, sheetOf(notes), m.excel.notesSheet.slice(0, 31))
  }
  return wb
}

/** One table as a workbook of one sheet (the list of what was bought). */
export function rowsToWorkbook(rows: (string | number | null)[][], sheet: string): XLSX.WorkBook {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, sheetOf(rows), sheet.slice(0, 31))
  return wb
}

const SPREADSHEET_TYPES = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  csv: 'text/csv;charset=utf-8',
}

/** A csv holds text only: numbers carry the language's decimal sign, as it is read back, and no text runs as a formula. */
function csvOf(sheet: XLSX.WorkSheet, decimal: Decimal): string {
  const cells = Object.entries(sheet).map(([at, c]) => {
    const cell = c as XLSX.CellObject
    if (at.startsWith('!')) return [at, c]
    if (cell.t === 'n') return [at, { t: 's', v: plainNumber(cell.v as number, decimal) }]
    return [at, cell.t === 's' ? { t: 's', v: guarded(String(cell.v)) } : c]
  })
  // Quoted throughout, so no character inside a text begins a new cell; German spreadsheets split at ";".
  return XLSX.utils.sheet_to_csv(Object.fromEntries(cells), { FS: decimal === ',' ? ';' : ',', forceQuotes: true })
}

/** The workbook as a file; csv holds the first sheet (the products) with a BOM, so spreadsheets read umlauts. */
export function workbookToBlob(wb: XLSX.WorkBook, format: keyof typeof SPREADSHEET_TYPES = 'xlsx', decimal: Decimal = '.'): Blob {
  if (format === 'csv') return new Blob(['\ufeff' + csvOf(wb.Sheets[wb.SheetNames[0]], decimal)], { type: SPREADSHEET_TYPES.csv })
  const out = XLSX.write(wb, { type: 'array', bookType: format }) as ArrayBuffer
  return new Blob([out], { type: SPREADSHEET_TYPES[format] })
}
