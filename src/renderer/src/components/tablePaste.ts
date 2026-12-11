// P5.15.2 / P5.15.4 · What the clipboard holds, as cells: a table from mille-X (its markdown), a web page's or
// Word's / Excel's table (HTML), else the text when it is a table (TSV from Excel or Sheets, CSV, a markdown table,
// a LaTeX tabular: shared/tables.ts). Null: it's text, paste it as text.
import { cellsFromText, parseTable, type Table } from '@shared/tables'

/** The first <table> of `html`, as cells: when the table is most of what was copied (not a page with a table in it).
 *  A merged cell (colspan) leaves empty cells after it; line breaks in a cell are kept. */
export function cellsFromHTML(html: string, plain: string): string[][] | null {
  if (!/<table[\s>]/i.test(html)) return null
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const table = doc.querySelector('table')
  if (!table) return null
  const text = (el: Element): string => {
    const c = el.cloneNode(true) as Element
    c.querySelectorAll('br').forEach((b) => b.replaceWith('\n'))
    c.querySelectorAll('p, div').forEach((p) => p.append('\n'))
    return (c.textContent ?? '').replace(/ /g, ' ').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n+$/, '').trim()
  }
  const rows = [...table.querySelectorAll('tr')].filter((tr) => tr.closest('table') === table)
  const cells = rows.map((tr) => [...tr.children].filter((c) => /^(TD|TH)$/.test(c.tagName)).flatMap((c) => [text(c), ...Array<string>(Math.max(0, Number(c.getAttribute('colspan') ?? 1) - 1)).fill('')]))
  if (!cells.length || cells.every((r) => r.length === 0)) return null
  // the table is most of what was copied (a page section with a table in it pastes as text)
  const inTable = cells.flat().join('').replace(/\s/g, '').length
  const all = (plain || doc.body.textContent || '').replace(/\s/g, '').length
  if (all > 0 && inTable < all * 0.8) return null
  return cells
}

/** Cells on the clipboard (see above); `table`: a whole mille-X or markdown table, with its settings. */
export function tableFromClipboard(dt: DataTransfer | null): { cells: string[][]; table?: Table } | null {
  if (!dt) return null
  const own = dt.getData('text/millex-table')
  const t = own ? parseTable(own) : null
  if (t) return { cells: t.rows, table: t }
  const plain = dt.getData('text/plain')
  const html = dt.getData('text/html')
  const fromHtml = html ? cellsFromHTML(html, plain) : null
  if (fromHtml) return { cells: fromHtml }
  const fromText = plain ? cellsFromText(plain) : null
  return fromText ? { cells: fromText.cells, table: fromText.table } : null
}

export const cellsFromClipboard = (dt: DataTransfer | null): string[][] | null => tableFromClipboard(dt)?.cells ?? null
