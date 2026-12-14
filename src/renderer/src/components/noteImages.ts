// P5.8 · Image size and side-by-side images in notes. Plain markdown, the pandoc way, so it exports as it looks:
//   ![alt](images/a.png){width=40%}                      a picture at 40% of the text width
//   ![](a.png){width=49%} ![](b.png){width=49%}          pictures on the same line sit side by side
// The editor (notesLive.ts) and Preview (Markdown.tsx) both draw a line of only pictures as one row. These are the
// pure parts: finding pictures in a line, setting a width, and moving a picture beside another or onto its own line.

/** ![alt](path) with an optional {attributes} straight after. */
export const IMAGE = /!\[([^\]\n]*)\]\(([^)\s]+)\)(?:\{([^}\n]*)\})?/g

export interface Img {
  /** offsets within the line */
  from: number
  to: number
  alt: string
  path: string
  /** the {…} contents, without braces ('' if none) */
  attrs: string
  /** width in % of the text width, or null for the picture's own size */
  width: number | null
  raw: string
}

export const widthOf = (attrs: string): number | null => {
  const m = /(?:^|\s)width\s*=\s*"?(\d+(?:\.\d+)?)%?"?/.exec(attrs)
  return m ? Math.max(5, Math.min(100, Number(m[1]))) : null
}

export function findImages(line: string): Img[] {
  return [...line.matchAll(IMAGE)].map((m) => ({
    from: m.index!,
    to: m.index! + m[0].length,
    alt: m[1],
    path: m[2],
    attrs: m[3] ?? '',
    width: widthOf(m[3] ?? ''),
    raw: m[0]
  }))
}

/** The pictures, if the line holds nothing else (whitespace aside); else null. */
export function imageRow(line: string): Img[] | null {
  const imgs = findImages(line)
  if (!imgs.length) return null
  let rest = line
  for (const i of [...imgs].reverse()) rest = rest.slice(0, i.from) + rest.slice(i.to)
  return rest.trim() ? null : imgs
}

/** The same picture with its width set (whole %), or taken off (null); other {attributes} are kept. */
export function withWidth(img: Pick<Img, 'alt' | 'path' | 'attrs'>, width: number | null): string {
  const others = img.attrs.replace(/(?:^|\s)width\s*=\s*"?[\d.]+%?"?/g, ' ').trim()
  const attrs = [width === null ? '' : `width=${Math.round(width)}%`, others].filter(Boolean).join(' ')
  return `![${img.alt}](${img.path})${attrs ? `{${attrs}}` : ''}`
}

/** Room for n pictures in a row: 100%, less a 1% gap between neighbours. */
const room = (n: number): number => 100 - (n - 1)

/** Make a row fit: pictures without a width share what's left; if they'd still overflow, everything scales down. */
export function fitRow(imgs: Img[]): string[] {
  if (imgs.length < 2) return imgs.map((i) => i.raw)
  const avail = room(imgs.length)
  const known = imgs.reduce((a, i) => a + (i.width ?? 0), 0)
  const unknown = imgs.filter((i) => i.width === null).length
  let widths: number[]
  if (unknown) {
    const each = Math.floor((avail - known) / unknown)
    widths = each >= 15 ? imgs.map((i) => i.width ?? each) : imgs.map(() => Math.floor(avail / imgs.length))
  } else if (known > avail) widths = imgs.map((i) => Math.floor(((i.width ?? 0) * avail) / known))
  else return imgs.map((i) => i.raw)
  return imgs.map((i, k) => (widths[k] === i.width ? i.raw : withWidth(i, widths[k])))
}

/** A picture in the note: the line (0-based) and which picture on it. */
export interface ImgAt {
  line: number
  idx: number
}
/** Where to put it: beside a picture in a row of pictures, or on a line of its own before/after a line. */
export type Drop = { kind: 'beside'; line: number; idx: number; side: 'left' | 'right' } | { kind: 'line'; line: number; where: 'before' | 'after' }

/** The note with the picture moved; null if that changes nothing (or the move doesn't make sense). */
export function moveImage(text: string, from: ImgAt, to: Drop): string | null {
  const lines = text.split('\n')
  const srcLine = lines[from.line]
  if (srcLine === undefined) return null
  const srcImgs = findImages(srcLine)
  const img = srcImgs[from.idx]
  if (!img) return null
  // The source line without it: a row is rebuilt from its other pictures; in a line of text, just the picture goes.
  const row = imageRow(srcLine)
  let left: string
  if (row) left = row.filter((_, k) => k !== from.idx).map((i) => i.raw).join(' ')
  else {
    const before = srcLine.slice(0, img.from).replace(/[ \t]+$/, '')
    const after = srcLine.slice(img.to).replace(/^[ \t]+/, '')
    left = before + (before.trim() && after.trim() ? ' ' : '') + after
  }
  const indent = row ? (/^\s*/.exec(srcLine)?.[0] ?? '') : ''
  const out: string[][] = lines.map((l) => [l])
  out[from.line] = left.trim() ? [row ? indent + left : left] : []
  // A picture that had a line to itself between blank lines: take one of the blank lines too (no double gaps left).
  if (!left.trim()) {
    const blank = (k: number): boolean => lines[k] !== undefined && !lines[k].trim() && to.line !== k
    if (blank(from.line - 1) && blank(from.line + 1)) out[from.line + 1] = []
    else if (blank(from.line - 1) && from.line === lines.length - 1) out[from.line - 1] = []
  }

  if (to.kind === 'beside') {
    if (to.line === from.line && to.idx === from.idx) return null
    const base = to.line === from.line ? left : lines[to.line]
    if (base === undefined) return null
    const target = imageRow(base)
    if (!target) return null
    // On the same line, the target shifts left once the picture is taken out before it.
    const tIdx = to.line === from.line && from.idx < to.idx ? to.idx - 1 : to.idx
    if (!target[tIdx]) return null
    const at = to.side === 'left' ? tIdx : tIdx + 1
    const next = [...target.slice(0, at), img, ...target.slice(at)]
    const ind = /^\s*/.exec(lines[to.line])?.[0] ?? ''
    // A picture joining a row makes the row fit; reordering a row leaves its sizes alone.
    out[to.line] = [ind + (to.line === from.line && row ? next.map((i) => i.raw) : fitRow(next)).join(' ')]
  } else {
    if (lines[to.line] === undefined) return null
    // Already alone on that line, or dropped right next to its own line: nothing to do.
    if (row && row.length === 1 && Math.abs(to.line - from.line) <= 1 && (to.line === from.line || (to.where === 'after' ? to.line + 1 : to.line - 1) === from.line)) return null
    const cell = out[to.line]
    if (to.where === 'before') cell.unshift(img.raw)
    else cell.push(img.raw)
  }
  const result = out.flat().join('\n')
  return result === text ? null : result
}

// ------------------------------------------------------------------ captions (P5.8)
// A picture's caption is its alt text, pandoc's figure caption: ![Error per step](plot.png). Only on a line of only
// pictures, as pandoc makes figures of those; numbered down the note (Figure 1, 2…), as tables are (P5.15.8).

/** The alt text a picture gets by itself (empty, "image", its file's name): not a caption. */
function standIn(alt: string, path: string): boolean {
  const a = alt.trim().toLowerCase()
  if (!a || a === 'image') return true
  const file = (path.split(/[\\/]/).pop() ?? '').replace(/\.link$/i, '').toLowerCase()
  return a === file || a === file.replace(/\.\w+$/, '') || /^pasted-[\d-]+$/.test(a)
}

/** A picture's caption ('' when it has none). */
export const captionOf = (img: Pick<Img, 'alt' | 'path'>): string => (standIn(img.alt, img.path) ? '' : img.alt.trim())

/** The same picture with this caption (its alt text); '' takes it off. Size and other {attributes} are kept. */
export function withCaption(img: Pick<Img, 'path' | 'attrs'>, caption: string): string {
  const alt = caption.replace(/[\r\n]+/g, ' ').replace(/[[\]]/g, '').trim()
  return `![${alt}](${img.path})${img.attrs ? `{${img.attrs}}` : ''}`
}
