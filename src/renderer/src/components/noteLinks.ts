// P5.9 · Links in notes: find the link under the cursor, write [text](url) safely, suggest a name for a URL, and show
// links as links while editing (the markdown comes back when the cursor touches it; Ctrl+click opens).
import { EditorSelection, type EditorState, type Range } from '@codemirror/state'
import { Decoration, EditorView, WidgetType } from '@codemirror/view'
import { parseTableRef } from '@shared/tables'

export interface NoteLink {
  from: number
  to: number
  /** the link's text ('' for a bare URL) */
  text: string
  url: string
  /** where the visible text starts / ends ([text](url): inside the brackets; a bare URL: the whole URL) */
  textFrom: number
  textTo: number
}

// [text](url) (not ![image] or [[wiki]]), <https://…> and bare https://… / www.… URLs.
const MD_LINK = /(?<![!\[\\])\[([^\[\]\n]+)\]\(([^()\s]+|<[^>\n]+>|[A-Za-z]:[\\/][^()<>\n]*)\)/g
const BARE = /<(https?:\/\/[^\s>]+)>|(?<![\w/(\[<])(?:https?:\/\/|www\.)[^\s<>()\[\]]*[^\s<>()\[\].,;:!?'"]/gi

/** Every link in a piece of text (offsets relative to it). */
export function findLinks(text: string): NoteLink[] {
  const out: NoteLink[] = []
  for (const m of text.matchAll(MD_LINK)) {
    const from = m.index!
    out.push({ from, to: from + m[0].length, text: m[1], url: m[2].replace(/^<|>$/g, ''), textFrom: from + 1, textTo: from + 1 + m[1].length })
  }
  const inMd = (a: number, b: number): boolean => out.some((l) => a < l.to && b > l.from)
  for (const m of text.matchAll(BARE)) {
    const from = m.index!
    const to = from + m[0].length
    if (inMd(from, to)) continue
    const url = m[1] ?? m[0]
    const off = m[1] ? 1 : 0
    out.push({ from, to, text: '', url, textFrom: from + off, textTo: to - off })
  }
  return out.sort((a, b) => a.from - b.from)
}

/** The link the position is in (or touching, at either end), on its line. */
export function linkAt(state: EditorState, pos: number): NoteLink | null {
  const line = state.doc.lineAt(pos)
  const l = findLinks(line.text).find((k) => pos >= line.from + k.from && pos <= line.from + k.to)
  return l ? shift(l, line.from) : null
}

const shift = (l: NoteLink, by: number): NoteLink => ({ ...l, from: l.from + by, to: l.to + by, textFrom: l.textFrom + by, textTo: l.textTo + by })

/** Looks like something you'd link to: a URL, www.…, a bare domain with a path, a DOI or an arXiv id. */
export function looksLikeUrl(s: string): boolean {
  const t = s.trim()
  if (!t || /\s/.test(t)) return false
  return /^(https?:\/\/|www\.|mailto:)\S+$/i.test(t) || /^[\w-]+(\.[\w-]+)*\.[a-z]{2,}(\/\S*)?$/i.test(t) || /^10\.\d{4,9}\/\S+$/.test(t) || /^(arxiv:)?\d{4}\.\d{4,5}(v\d+)?$/i.test(t)
}

/** A URL as typed → a URL that opens: adds https://, turns a DOI / arXiv id into its address. */
export function normaliseUrl(s: string): string {
  const t = s.trim().replace(/^<|>$/g, '')
  if (!t) return ''
  if (t.startsWith('#') || parseTableRef(t)) return t // P5.15.8: a link to a table, here or in another note
  if (/^10\.\d{4,9}\//.test(t)) return `https://doi.org/${t}`
  const ax = /^(?:arxiv:)?(\d{4}\.\d{4,5}(v\d+)?)$/i.exec(t)
  if (ax) return `https://arxiv.org/abs/${ax[1]}`
  if (/^[a-z][\w+.-]*:/i.test(t)) return t
  return `https://${t}`
}

/** A first guess at a link's name from its address (the page's own title replaces it when it arrives). */
export function nameFromUrl(url: string): string {
  let u: URL
  try {
    u = new URL(normaliseUrl(url))
  } catch {
    return url
  }
  const host = u.hostname.replace(/^www\./, '')
  const ax = /arxiv\.org\/(?:abs|pdf)\/([\d.]+)/i.exec(u.href)
  if (ax) return `arXiv:${ax[1].replace(/\.$/, '')}`
  if (host === 'doi.org') return `doi:${decodeURIComponent(u.pathname.slice(1))}`
  const gh = host === 'github.com' ? u.pathname.split('/').filter(Boolean).slice(0, 2).join('/') : ''
  if (gh) return gh
  const seg = u.pathname.split('/').filter(Boolean).pop()
  let tail = ''
  try {
    tail = seg ? decodeURIComponent(seg) : ''
  } catch {
    tail = seg ?? ''
  }
  tail = tail.replace(/\.(html?|php|aspx?|pdf)$/i, '').replace(/[_+-]+/g, ' ').trim()
  // ids and hashes say nothing: keep the site
  if (!tail || /^[\d\s]+$/.test(tail) || (/\d/.test(tail) && !/\s/.test(tail) && tail.length > 12)) return host
  return /\.pdf$/i.test(seg ?? '') ? `${tail} (PDF)` : tail.length > 3 ? tail.charAt(0).toUpperCase() + tail.slice(1) : `${host}/${tail}`
}

/** The markdown for a link: [text](url), with brackets in the text and spaces / brackets in the URL made safe. */
export function linkMarkdown(text: string, url: string): string {
  const u = normaliseUrl(url).replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29')
  const t = text.replace(/\s*\n\s*/g, ' ').replace(/\[/g, '(').replace(/\]/g, ')').trim()
  return t ? `[${t}](${u})` : `<${u}>`
}

/** Replace from…to with the link and put the cursor after it. */
export function writeLink(view: EditorView, from: number, to: number, text: string, url: string): void {
  const md = linkMarkdown(text, url)
  view.dispatch({ changes: { from, to, insert: md }, selection: EditorSelection.cursor(from + md.length), scrollIntoView: true, userEvent: 'input.link' })
}

/** Keep the text, drop the link. */
export function unlink(view: EditorView, l: NoteLink): void {
  const text = l.text || view.state.sliceDoc(l.textFrom, l.textTo)
  view.dispatch({ changes: { from: l.from, to: l.to, insert: text }, selection: EditorSelection.range(l.from, l.from + text.length), userEvent: 'input.link' })
}

// ------------------------------------------------------------------ live view (used by notesLive's build)

const linkMark = (url: string): Decoration =>
  // P5.13: a reference link (cite:key#page=7) in the reference colour; hovering it shows its paper and forms
  url.startsWith('cite:')
    ? Decoration.mark({ class: 'cm-md-link cm-md-ref', attributes: { 'data-href': url } })
    : Decoration.mark({ class: 'cm-md-link', attributes: { title: `${url}\nCtrl+click to open · right-click for more`, 'data-href': url } })
const hide = Decoration.replace({})

/** P5.15.8 · what a link to a table shows: "Table 2" with the number it has now (red when there's no such table). */
export interface TableRefLook {
  text: string
  title: string
  ok: boolean
}
class TableRefWidget extends WidgetType {
  constructor(readonly look: TableRefLook, readonly url: string) {
    super()
  }
  eq(o: TableRefWidget): boolean {
    return o.url === this.url && o.look.text === this.look.text && o.look.ok === this.look.ok && o.look.title === this.look.title
  }
  toDOM(): HTMLElement {
    const el = document.createElement('span')
    el.className = `cm-md-link cm-md-tabref${this.look.ok ? '' : ' broken'}`
    el.dataset.href = this.url
    el.dataset.specId = 'P5.15.8'
    el.title = this.look.title
    el.textContent = this.look.text
    return el
  }
  ignoreEvent(): boolean {
    return false
  }
}

/** Decorations for the links on the visible text: [text](url) shows only "text"; bare URLs are underlined. A link to a
 *  table (`tableRef` knows it) shows the table's number now. */
export function linkDecorations(state: EditorState, skip: (a: number, b: number) => boolean, tableRef?: (url: string, text: string) => TableRefLook | null): Range<Decoration>[] {
  const out: Range<Decoration>[] = []
  const text = state.doc.toString()
  const touches = (a: number, b: number): boolean => state.selection.ranges.some((r) => r.from <= b && r.to >= a)
  for (const l of findLinks(text)) {
    // a calendar event's or a ticket's link is its chip or card (notesLive: D32, P5.12), never shown as a link
    if (skip(l.from, l.to) || l.textTo <= l.textFrom || /^(event|ticket):/.test(l.url)) continue
    const url = normaliseUrl(l.url)
    const tab = l.text && tableRef ? tableRef(l.url, l.text) : null
    if (tab && !touches(l.from, l.to)) {
      out.push(Decoration.replace({ widget: new TableRefWidget(tab, l.url) }).range(l.from, l.to))
    } else if (l.text && !touches(l.from, l.to)) {
      out.push(hide.range(l.from, l.textFrom), linkMark(url).range(l.textFrom, l.textTo), hide.range(l.textTo, l.to))
    } else {
      out.push(linkMark(url).range(l.textFrom, l.textTo))
    }
  }
  return out
}

/** The URL at a mouse event in the editor, if it's on a link. */
export function urlAtEvent(view: EditorView, e: MouseEvent): string | null {
  const el = (e.target as HTMLElement | null)?.closest<HTMLElement>('.cm-md-link')
  if (el?.dataset.href) return el.dataset.href
  const pos = view.posAtCoords({ x: e.clientX, y: e.clientY })
  if (pos == null) return null
  const l = linkAt(view.state, pos)
  return l ? normaliseUrl(l.url) : null
}

export const linkTheme = {
  '.cm-md-link': { color: 'var(--blue)', textDecoration: 'underline', textDecorationColor: 'color-mix(in srgb, var(--blue) 45%, transparent)', textUnderlineOffset: '3px', cursor: 'text' },
  '&.cm-ctrl .cm-md-link': { cursor: 'pointer', textDecorationColor: 'var(--blue)' },
  '.cm-md-tabref': { textDecorationStyle: 'solid' },
  '.cm-md-tabref.broken': { color: 'var(--red)', textDecorationStyle: 'wavy', textDecorationColor: 'var(--red)' },
  '.cm-md-ref': { color: 'var(--ref)', textDecorationStyle: 'dotted', textDecorationColor: 'color-mix(in srgb, var(--ref) 55%, transparent)' },
  '&.cm-ctrl .cm-md-ref': { textDecorationColor: 'var(--ref)' },
  // a pasted address while its page's title is being read
  '.cm-md-link-pending': { animation: 'millex-link-wait 1s ease-in-out infinite alternate' },
  '@keyframes millex-link-wait': { from: { opacity: '1' }, to: { opacity: '0.45' } }
}
