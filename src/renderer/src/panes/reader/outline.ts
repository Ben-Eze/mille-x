// P4.3 / D1.3 · A paper's chapters, for the outline (laptop strip, iPad Pages sheet) and the page scrubber's ticks.
// The PDF's own bookmarks when it has them (every level, with where on the page each one points); otherwise the
// section headings found in its text: lines in a larger type than the body, numbered headings ("2.1 Method") and
// the usual one-word ones (Abstract, Introduction, References…). Running heads (the same line on many pages) and
// page furniture at the very top and bottom are left out.
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { textIndex, type PageText } from './find'

export interface Chapter {
  title: string
  page: number
  /** how far down the page it starts (0–1), when known */
  fy?: number
  /** 0 = a chapter, 1 = a section in it, … */
  depth: number
}

const cache = new WeakMap<PDFDocumentProxy, Promise<Chapter[]>>()

/** The chapters of a paper (read once per document). */
export function chapters(doc: PDFDocumentProxy): Promise<Chapter[]> {
  let p = cache.get(doc)
  if (!p) {
    p = (async () => {
      const own = await bookmarks(doc).catch(() => [])
      if (own.length) return own
      return headings(await textIndex(doc))
    })()
    cache.set(doc, p)
  }
  return p
}

type OutlineNode = { title: string; dest: unknown; items?: OutlineNode[] }

async function bookmarks(doc: PDFDocumentProxy): Promise<Chapter[]> {
  const ol = (await doc.getOutline()) as OutlineNode[] | null
  if (!ol?.length) return []
  const out: Chapter[] = []
  const walk = async (nodes: OutlineNode[], depth: number): Promise<void> => {
    for (const o of nodes) {
      if (out.length >= 200) return
      try {
        const dest = (typeof o.dest === 'string' ? await doc.getDestination(o.dest) : o.dest) as unknown[] | null
        if (dest) {
          const idx = await doc.getPageIndex(dest[0] as never)
          let fy: number | undefined
          // [page, {name: 'XYZ'}, left, top, zoom]: top is in PDF units from the bottom of the page
          if ((dest[1] as { name?: string })?.name === 'XYZ' && typeof dest[3] === 'number') {
            const page = await doc.getPage(idx + 1)
            const vp = page.getViewport({ scale: 1 })
            const [, y] = vp.convertToViewportPoint(0, dest[3] as number)
            fy = Math.max(0, Math.min(1, y / vp.height))
          }
          out.push({ title: o.title.trim(), page: idx + 1, fy, depth })
        }
      } catch {
        /* a bookmark that points nowhere */
      }
      if (o.items?.length) await walk(o.items, depth + 1)
    }
  }
  await walk(ol, 0)
  return out
}

const NAMED = /^(abstract|introduction|related work|background|preliminaries|methods?|methodology|experiments?|results|discussion|conclusions?|summary|references|bibliography|acknowledge?ments?|appendix|appendices|supplementary material)\b/i
const NUMBERED = /^((\d{1,2})(\.\d{1,2}){0,2}\.?|[IVX]{1,4}\.|[A-H]\.?(\d{1,2}\.?)?)\s+(\p{Lu}.*)$/u

/** Section headings found in the text, for a PDF without bookmarks. */
export function headings(pages: PageText[]): Chapter[] {
  type Line = { page: number; y: number; h: number; x: number; w: number; text: string }
  const lines: Line[] = []
  const heights: [number, number][] = [] // item height, its length (for the body text's height)
  pages.forEach((pt, i) => {
    const rows: Line[] = []
    pt.box?.forEach((b, j) => {
      const str = pt.str?.[j] ?? ''
      if (!str.trim()) return
      heights.push([b[3], str.length])
      const row = rows.find((r) => Math.abs(r.y - b[1]) < Math.max(r.h, b[3]) * 0.4)
      if (row) {
        row.text += (row.x + row.w < b[0] - 0.002 ? ' ' : '') + str
        row.w = Math.max(row.x + row.w, b[0] + b[2]) - Math.min(row.x, b[0])
        row.x = Math.min(row.x, b[0])
        row.h = Math.max(row.h, b[3])
      } else rows.push({ page: i + 1, y: b[1], h: b[3], x: b[0], w: b[2], text: str })
    })
    lines.push(...rows.map((r) => ({ ...r, text: r.text.replace(/\s+/g, ' ').trim() })))
  })
  if (!lines.length) return []
  // the body's type: the height most of the text is set in
  const sorted = [...heights].sort((a, b) => a[0] - b[0])
  const half = sorted.reduce((s, h) => s + h[1], 0) / 2
  let acc = 0
  let body = sorted[sorted.length - 1][0]
  for (const [h, n] of sorted) if ((acc += n) >= half) { body = h; break }
  // running heads and footers: the same words on several pages
  const seen = new Map<string, number>()
  for (const l of lines) seen.set(l.text.toLowerCase(), (seen.get(l.text.toLowerCase()) ?? 0) + 1)
  type Found = Chapter & { by: 'size' | 'name' }
  const found: Found[] = []
  for (const l of lines) {
    const t = l.text
    if (t.length < 3 || t.length > 90 || !/\p{L}{2}/u.test(t) || l.y < 0.05 || l.y > 0.95) continue
    if ((seen.get(t.toLowerCase()) ?? 0) > 2) continue
    if (/[.,;:?]$/.test(t) && !NAMED.test(t)) continue
    // a contents page ("References 31", "Method ..... 4"), marks ("[3]", "/24"), more words than a heading has
    if (/=/.test(t) || /(\.{3,}|\s\d{1,3})$/.test(t) || /\[\d+\]|\/\s?\d/.test(t) || t.split(' ').length > 12) continue
    const big = l.h >= body * 1.18
    const num = t.match(NUMBERED)
    const named = NAMED.test(t) && t.length <= 40
    // a numbered line is a heading only when it's short and stands alone (not a numbered list or an equation)
    const numbered = !!num && t.length <= 70 && l.w < 0.6 && l.h >= body * 0.95 && !/\d\s*[=<>+]/.test(t)
    if (!big && !numbered && !named) continue
    // the paper's title (and authors) at the top of page 1 aren't chapters
    if (l.page === 1 && big && !named && !num && (l.y < 0.35 || l.h >= body * 1.6)) continue
    const depth = numbered && num?.[2] ? (num[1].match(/\./g) ?? []).length - (num[1].endsWith('.') ? 1 : 0) : 0
    found.push({ title: t, page: l.page, fy: Math.max(0, l.y - 0.01), depth: Math.max(0, Math.min(3, depth)), by: numbered || named ? 'name' : 'size' })
  }
  // Headings by type size alone only when the paper has no numbered or named ones, and never more than three on a
  // page (more is a poster, a worksheet or handwriting, not chapters)
  const named = found.filter((f) => f.by === 'name')
  let out: Found[] = named.length >= 3 ? named : found
  const perPage = new Map<number, number>()
  for (const f of out) perPage.set(f.page, (perPage.get(f.page) ?? 0) + 1)
  out = out.filter((f) => (perPage.get(f.page) ?? 0) <= 3 || f.by === 'name')
  // three or more close together are a list (answers A–D, numbered steps), not headings
  const listed = new Set<Found>()
  for (let i = 0; i + 2 < out.length; i++) {
    const [x, y, z] = [out[i], out[i + 1], out[i + 2]]
    if (x.page === z.page && (z.fy ?? 0) - (x.fy ?? 0) < 0.15) [x, y, z].forEach((f) => listed.add(f))
  }
  out = out.filter((f) => !listed.has(f))
  return out.slice(0, 120).map(({ by: _by, ...c }) => c)
}

/** The chapter a place is in (the last one starting before it). */
export function chapterAt(list: Chapter[], page: number, fy = 0.5): Chapter | null {
  let cur: Chapter | null = null
  for (const c of list) if (c.page < page || (c.page === page && (c.fy ?? 0) <= fy)) cur = c
  return cur
}
