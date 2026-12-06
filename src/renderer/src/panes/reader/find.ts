// P4.1 · Find in the PDF, like a browser's: every match in the whole document (not only the pages drawn), "3 / 17",
// Enter / Shift+Enter to step, the exact words marked with the CSS Custom Highlight API (no change to the text
// layer). Matches ignore case and run across line ends.
import type { PDFDocumentProxy } from 'pdfjs-dist'

/** A page's text as one searchable string, with where each character came from. */
export interface PageText {
  /** lower-cased, runs of white space as one space, a space at each line end */
  text: string
  /** per character: its text item, and its offset in that item (-1 for an added space) */
  item: number[]
  at: number[]
  /** per text item: its top left as fractions of the page */
  pos: [number, number][]
  /** per text item: its box [x, y, w, h] as fractions of the page, and its length (D1.3: marks without a text layer) */
  box?: [number, number, number, number][]
  len?: number[]
  /** per text item: its text as printed (D1.3: a highlight keeps the words it covers) */
  str?: string[]
}

export interface Match {
  page: number
  /** offsets in that page's text */
  s: number
  e: number
  /** where it is on the page (fractions), to scroll to it before the page is drawn */
  fx: number
  fy: number
}

const cache = new WeakMap<PDFDocumentProxy, Promise<PageText[]>>()

/** Every page's text (read once per document). */
export function textIndex(doc: PDFDocumentProxy): Promise<PageText[]> {
  let p = cache.get(doc)
  if (!p) {
    p = (async () => {
      const out: PageText[] = []
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n)
        const vp = page.getViewport({ scale: 1 })
        const tc = await page.getTextContent()
        const pt: PageText = { text: '', item: [], at: [], pos: [], box: [], len: [], str: [] }
        let text = ''
        // The same items, in the same order, as the text layer's elements (those with a string).
        const items = tc.items.filter((i) => 'str' in i) as { str: string; hasEOL: boolean; transform: number[]; width: number }[]
        items.forEach((it, i) => {
          const [x, y] = vp.convertToViewportPoint(it.transform[4], it.transform[5])
          const h = Math.hypot(it.transform[2], it.transform[3])
          pt.pos.push([x / vp.width, Math.max(0, y - h) / vp.height])
          pt.box!.push([x / vp.width, Math.max(0, y - h) / vp.height, (it.width * vp.scale) / vp.width, (h * 1.15) / vp.height])
          pt.len!.push(it.str.length)
          pt.str!.push(it.str)
          for (let j = 0; j < it.str.length; j++) {
            const c = it.str[j]
            if (/\s/.test(c)) {
              if (text.endsWith(' ') || !text) continue
              text += ' '
            } else text += c.toLowerCase()
            pt.item.push(i)
            pt.at.push(j)
          }
          if (it.hasEOL && text && !text.endsWith(' ') && !text.endsWith('-')) {
            text += ' '
            pt.item.push(i)
            pt.at.push(-1)
          }
        })
        pt.text = text
        out.push(pt)
      }
      return out
    })()
    cache.set(doc, p)
  }
  return p
}

/** D1.3 · A match's rectangles on its page (fractions), one per text item it spans, estimated from character
 *  positions within each item (for a page drawn without a text layer, as on the iPad). */
export function matchRects(pt: PageText, m: Match): [number, number, number, number][] {
  const spans = new Map<number, [number, number]>()
  for (let k = m.s; k < m.e; k++) {
    const i = pt.item[k]
    const at = pt.at[k]
    if (i === undefined || at < 0) continue
    const cur = spans.get(i)
    spans.set(i, cur ? [Math.min(cur[0], at), Math.max(cur[1], at)] : [at, at])
  }
  const out: [number, number, number, number][] = []
  for (const [i, [a, b]] of spans) {
    const box = pt.box?.[i]
    const len = pt.len?.[i]
    if (!box || !len) continue
    out.push([box[0] + (a / len) * box[2], box[1], ((b + 1 - a) / len) * box[2], box[3]])
  }
  return out
}

/** D1.3 · The character nearest a point on the page (fractions), as an offset in the page's text, or null when no
 *  text is within `reach` (a fraction of the page). Lines count closer than columns: a point between two lines picks
 *  the line it's on rather than the text beside it. */
export function charAt(pt: PageText, x: number, y: number, reach = 0.06): number | null {
  let best = -1
  let bd = Infinity
  pt.box?.forEach((b, i) => {
    if (!pt.len?.[i] || b[2] <= 0) return
    const dx = x < b[0] ? b[0] - x : x > b[0] + b[2] ? x - b[0] - b[2] : 0
    const dy = y < b[1] ? b[1] - y : y > b[1] + b[3] ? y - b[1] - b[3] : 0
    const d = dx + 3 * dy
    if (d < bd) [bd, best] = [d, i]
  })
  if (best < 0 || bd > reach) return null
  const b = pt.box![best]
  const len = pt.len![best]
  const at = Math.max(0, Math.min(len - 1, Math.floor(((x - b[0]) / b[2]) * len)))
  let k: number | null = null
  let kd = Infinity
  for (let j = 0; j < pt.item.length; j++) {
    if (pt.item[j] !== best || pt.at[j] < 0) continue
    const d = Math.abs(pt.at[j] - at)
    if (d < kd) [kd, k] = [d, j]
  }
  return k
}

/** D1.3 · The words from offset a to offset b (either order; whole words): their offsets, their rectangles on the page
 *  (fractions, one per text item; merge them into lines with highlights.ts mergeRects) and their text as printed. */
export function wordsBetween(pt: PageText, a: number, b: number): { s: number; e: number; rects: [number, number, number, number][]; text: string } {
  let s = Math.min(a, b)
  let e = Math.max(a, b) + 1
  while (s > 0 && pt.text[s - 1] !== ' ') s--
  while (e < pt.text.length && pt.text[e] !== ' ') e++
  let text = ''
  for (let k = s; k < e; k++) {
    const i = pt.item[k]
    const j = pt.at[k]
    text += j < 0 ? ' ' : (pt.str?.[i]?.[j] ?? pt.text[k])
  }
  return { s, e, rects: matchRects(pt, { page: 0, s, e, fx: 0, fy: 0 }), text: text.replace(/\s+/g, ' ').trim() }
}

/** All matches of `q`, page by page, in reading order. */
export function search(pages: PageText[], q: string): Match[] {
  const needle = q.toLowerCase().replace(/\s+/g, ' ').trim()
  if (!needle) return []
  const out: Match[] = []
  pages.forEach((pt, i) => {
    for (let k = pt.text.indexOf(needle); k >= 0; k = pt.text.indexOf(needle, k + needle.length)) {
      const [fx, fy] = pt.pos[pt.item[k]] ?? [0, 0]
      out.push({ page: i + 1, s: k, e: k + needle.length, fx, fy })
    }
  })
  return out
}

/** P5.13 · Where a quoted passage is: on `page` first (then anywhere), matched on letters and digits only, so line
 *  breaks, hyphenation and spacing don't matter. The whole passage, else its start (it may run onto the next page). */
export function findPassage(pages: PageText[], text: string, page?: number): Match | null {
  const want = text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  if (want.length < 4) return null
  const squashed: ({ s: string; at: number[] } | undefined)[] = []
  const squash = (i: number): { s: string; at: number[] } => {
    let v = squashed[i]
    if (!v) {
      const t = pages[i].text
      v = { s: '', at: [] }
      for (let k = 0; k < t.length; k++) {
        if (!/[\p{L}\p{N}]/u.test(t[k])) continue
        v.s += t[k]
        v.at.push(k)
      }
      squashed[i] = v
    }
    return v
  }
  const order = pages.map((_, i) => i)
  if (page && pages[page - 1]) order.unshift(...order.splice(page - 1, 1))
  for (const len of [want.length, 160, 80, 40]) {
    if (len > want.length) continue
    const needle = want.slice(0, len)
    for (const i of order) {
      const v = squash(i)
      const f = v.s.indexOf(needle)
      if (f < 0) continue
      const s = v.at[f]
      const e = v.at[f + needle.length - 1] + 1
      const [fx, fy] = pages[i].pos[pages[i].item[s]] ?? [0, 0]
      return { page: i + 1, s, e, fx, fy }
    }
  }
  return null
}

/** The text layer's elements per text item, kept by Page when it draws a text layer. */
export const layerDivs = new WeakMap<HTMLElement, HTMLElement[]>()

/** DOM ranges covering a match in a drawn text layer (one per text item it spans). */
export function rangesFor(pt: PageText, divs: HTMLElement[], m: Match): Range[] {
  const spans = new Map<number, [number, number]>()
  for (let k = m.s; k < m.e; k++) {
    const i = pt.item[k]
    const j = pt.at[k]
    if (j < 0) continue
    const r = spans.get(i)
    spans.set(i, r ? [Math.min(r[0], j), Math.max(r[1], j + 1)] : [j, j + 1])
  }
  const out: Range[] = []
  for (const [i, [a, b]] of spans) {
    const node = divs[i]?.firstChild
    if (!node || !divs[i].isConnected) continue
    const r = document.createRange()
    r.setStart(node, Math.min(a, node.textContent?.length ?? 0))
    r.setEnd(node, Math.min(b, node.textContent?.length ?? 0))
    out.push(r)
  }
  return out
}

/** Mark the matches on the drawn pages of one Reader (all matches, and the current one more strongly). */
export function paint(sc: HTMLElement | null, pages: PageText[] | null, matches: Match[], cur: number): void {
  const reg = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights
  if (!reg) return
  if (!sc || !pages || !matches.length) {
    reg.delete('mx-find')
    reg.delete('mx-find-cur')
    return
  }
  const all: Range[] = []
  const now: Range[] = []
  const byPage = new Map<number, number[]>()
  matches.forEach((m, i) => byPage.set(m.page, [...(byPage.get(m.page) ?? []), i]))
  for (const el of sc.querySelectorAll<HTMLElement>('[data-page]')) {
    const n = Number(el.dataset.page)
    const idx = byPage.get(n)
    const tl = el.querySelector<HTMLElement>('.textLayer')
    const divs = tl && layerDivs.get(tl)
    if (!idx || !divs) continue
    for (const i of idx) (i === cur ? now : all).push(...rangesFor(pages[n - 1], divs, matches[i]))
  }
  const H = (window as unknown as { Highlight: new (...r: Range[]) => unknown }).Highlight
  reg.set('mx-find', new H(...all))
  reg.set('mx-find-cur', new H(...now))
}
