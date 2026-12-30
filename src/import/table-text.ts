/**
 * Tables written as text, as an AI answers or a spreadsheet saves them: a Markdown table (also in
 * the middle of prose), CSV/TSV with comma, semicolon or tab, or JSON (a list of objects). Each
 * becomes the same grid an Excel sheet becomes, so the column mapping in ./excel.ts reads them
 * all. Pure, without libraries.
 */
import { unescapeLinks } from '../domain/links.ts'
import { productTargetFor, reqTargetFor } from './synonyms.ts'
import type { Cell, Grid } from './excel'

const MAX_CHARS = 2_000_000
const MAX_ROWS = 2000

/** Every table found in the text, in order; empty when there is none. */
export function textToGrids(text: string): Grid[] {
  const src = text.replace(/^﻿/, '').slice(0, MAX_CHARS)
  if (!src.trim()) return []
  const json = jsonGrid(src)
  if (json) return [json]
  const md = markdownGrids(src)
  if (md.length) return md
  const csv = delimitedGrid(src)
  return csv ? [csv] : []
}

function cell(raw: unknown): Cell | null {
  if (raw === null || raw === undefined) return null
  if (typeof raw === 'number' || typeof raw === 'boolean') return { v: raw, w: String(raw) }
  if (typeof raw === 'object') return null
  let w = String(raw).trim()
  if (!w) return null
  let link: string | undefined
  // [text](https://…) and <https://…> as Markdown writes links.
  const md = w.match(/^\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)$/)
  if (md) {
    link = unescapeLinks(md[2])
    w = md[1].trim() || link
  } else {
    const angle = w.match(/^<(https?:\/\/[^>\s]+)>$/)
    if (angle) w = angle[1]
    if (/^https?:\/\/\S+$/i.test(w)) w = unescapeLinks(w)
  }
  return { v: w, w, link }
}

// ---------- JSON ----------

function jsonGrid(src: string): Grid | null {
  const t = src.trim()
  // An AI may wrap it in a code fence.
  const body = t.replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i, '$1').trim()
  if (!/^[[{]/.test(body)) return null
  let data: unknown
  try {
    data = JSON.parse(body)
  } catch {
    return null
  }
  // { "products": [ … ] } as well as [ … ]
  const list = Array.isArray(data) ? data : Object.values(data as Record<string, unknown>).find(Array.isArray)
  const rows = (list ?? []).filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)).slice(0, MAX_ROWS)
  if (!rows.length) return null
  const headers = [...new Set(rows.flatMap((r) => Object.keys(r)))]
  return [headers.map((h) => cell(h)), ...rows.map((r) => headers.map((h) => cell(Array.isArray(r[h]) ? (r[h] as unknown[]).join(', ') : r[h])))]
}

// ---------- Markdown ----------

/** No two `\s*` side by side: a long run of spaces would take very long. */
const SEPARATOR = /^\s*(\|\s*)?:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*(\|\s*)?$/

/**
 * One row's cells. `\|` is a pipe and `\\` a backslash inside a cell (as ai-export.ts writes them);
 * any other backslash stays. A pipe at the end closes the row only when it is not escaped.
 */
function splitRow(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  const out: string[] = []
  let cur = ''
  /** The row ended right after an unescaped pipe: its closing one, no empty cell after it. */
  let closed = false
  for (let i = 0; i < s.length; i++) {
    closed = false
    if (s[i] === '\\' && (s[i + 1] === '|' || s[i + 1] === '\\')) cur += s[++i]
    else if (s[i] === '|') {
      out.push(cur)
      cur = ''
      closed = true
    } else cur += s[i]
  }
  if (!closed) out.push(cur)
  return out.map((c) =>
    c
      .trim()
      // Emphasis an AI likes to add: **Arvika** → Arvika; <br> as a line break.
      .replace(/^(\*\*|__|`)(.*)\1$/, '$2')
      .replace(/<br\s*\/?>/gi, ' / ')
      .trim(),
  )
}

/** Only the Markdown tables: what an answer in prose can be trusted to mean as a table. */
export function markdownGrids(src: string): Grid[] {
  const lines = src.split(/\r?\n/)
  const grids: Grid[] = []
  for (let i = 0; i + 1 < lines.length; i++) {
    if (!lines[i].includes('|') || !SEPARATOR.test(lines[i + 1]) || !lines[i + 1].includes('-')) continue
    const header = splitRow(lines[i])
    if (header.length < 2) continue
    const grid: Grid = [header.map(cell)]
    let j = i + 2
    for (; j < lines.length && lines[j].includes('|') && lines[j].trim() && grid.length <= MAX_ROWS; j++) {
      // Dashes inside a table are a line somebody drew, or a row without any value.
      if (SEPARATOR.test(lines[j])) continue
      const row = splitRow(lines[j])
      if (j + 1 < lines.length && SEPARATOR.test(lines[j + 1])) {
        // The same header again, as in a long table.
        if (row.join('|') === header.join('|')) continue
        // The next table may follow without an empty line: its header names different columns. A link's text names none.
        const named = new Set(row.flatMap((c) => (cell(c)?.link ? [] : (productTargetFor(c) ?? reqTargetFor(c) ?? []))))
        if (named.size > 1) break
      }
      grid.push(row.map(cell))
    }
    grids.push(grid)
    i = j - 1
  }
  return grids
}

// ---------- CSV / TSV ----------

/** RFC 4180: quoted fields may hold the delimiter, quotes ("") and line breaks. */
function parseDelimited(src: string, d: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cur += '"'
        i++
      } else if (c === '"') quoted = false
      else cur += c
    } else if (c === '"' && !cur.trim()) {
      quoted = true
      cur = ''
    } else if (c === d) {
      row.push(cur)
      cur = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++
      row.push(cur)
      rows.push(row)
      row = []
      cur = ''
      if (rows.length > MAX_ROWS) break
    } else cur += c
  }
  if (cur || row.length) {
    row.push(cur)
    rows.push(row)
  }
  return rows.filter((r) => r.some((x) => x.trim()))
}

function delimitedGrid(src: string): Grid | null {
  let best: string[][] | null = null
  let bestScore = 0
  for (const d of ['\t', ';', ',']) {
    const rows = parseDelimited(src, d)
    if (rows.length < 2 || rows[0].length < 2) continue
    // The delimiter that gives most rows the header's width wins.
    const consistent = rows.filter((r) => r.length === rows[0].length).length / rows.length
    const score = consistent * rows[0].length
    if (consistent >= 0.6 && score > bestScore) {
      best = rows
      bestScore = score
    }
  }
  return best && best.map((r) => r.map(cell))
}
