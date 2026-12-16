// P10.10 · The feedback box of the presenter view: typed lines and handwriting on one page, each filed by the slide
// shown when it was started. When the talk ends it becomes a note: a section per slide with feedback (its thumbnail,
// the ink of that section as an SVG picture beside it, then the typed lines). Pure, so it's unit-tested
// (tests/feedback.unit.mts); main writes the files (present.ts), the presenter view draws the page (Feedback.tsx).
import { centreLine } from './ink'

/** A typed line (or lines) at a place on the page, in page px. */
export interface FbText {
  id: string
  slide: number
  x: number
  y: number
  text: string
}
/** A pen stroke: points in page px, with pressure (0.5 when there was none). */
export interface FbStroke {
  id: string
  slide: number
  pts: [number, number, number][]
}
/** Where the page says a slide's feedback starts. */
export interface FbDivider {
  slide: number
  y: number
}
export interface Feedback {
  texts: FbText[]
  strokes: FbStroke[]
  dividers: FbDivider[]
  /** each slide's title (index: slide number − 1), for the note's headings */
  titles: string[]
}

export const FB_PEN = 2.4
export const FB_INK = '#2b6fe0'

export const emptyFeedback = (): Feedback => ({ texts: [], strokes: [], dividers: [], titles: [] })
export const hasFeedback = (f: Feedback | null | undefined): boolean => !!f && (f.texts.some((t) => t.text.trim()) || f.strokes.length > 0)

/** The slides that have feedback, in order. */
export const fedSlides = (f: Feedback): number[] =>
  [...new Set([...f.texts.filter((t) => t.text.trim()).map((t) => t.slide), ...f.strokes.map((s) => s.slide)])].sort((a, b) => a - b)

/** A stroke's path (a smooth centre line; a dot for a tap). */
export function strokeD(pts: [number, number, number][]): string {
  if (!pts.length) return ''
  if (pts.length === 1 || pts.every((p) => Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) < 0.5)) return `M${pts[0][0]} ${pts[0][1]}l0.1 0`
  return centreLine(pts).d
}

/** The strokes as one SVG picture, cropped to them (with a margin); null when there are none. */
export function inkSvg(strokes: FbStroke[], colour = FB_INK): { svg: string; w: number; h: number } | null {
  const pts = strokes.flatMap((s) => s.pts)
  if (!pts.length) return null
  const m = 8
  const x0 = Math.min(...pts.map((p) => p[0])) - m
  const y0 = Math.min(...pts.map((p) => p[1])) - m
  const w = Math.ceil(Math.max(...pts.map((p) => p[0])) - x0 + m)
  const h = Math.ceil(Math.max(...pts.map((p) => p[1])) - y0 + m)
  const paths = strokes
    .map((s) => `<path d="${strokeD(s.pts.map((p) => [Math.round((p[0] - x0) * 10) / 10, Math.round((p[1] - y0) * 10) / 10, p[2]]))}"/>`)
    .join('')
  return {
    w,
    h,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><g fill="none" stroke="${colour}" stroke-width="${FB_PEN}" stroke-linecap="round" stroke-linejoin="round">${paths}</g></svg>`
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "Feedback · Weekly · 15 Dec" (a practice run: "Practice feedback · …"). */
export const feedbackTitle = (deck: string, at: Date, practice: boolean): string => `${practice ? 'Practice feedback' : 'Feedback'} · ${deck} · ${at.getDate()} ${MONTHS[at.getMonth()]}`

/** The typed lines of a slide, top to bottom (left to right on the same line). */
export const slideTexts = (f: Feedback, n: number): FbText[] =>
  f.texts.filter((t) => t.slide === n && t.text.trim()).sort((a, b) => (Math.abs(a.y - b.y) < 8 ? a.x - b.x : a.y - b.y))

/** The note's body (after its # title): a line about the talk, then a section per slide with feedback. `pics(n)`:
 *  the paths (relative to the note) of slide n's thumbnail and its ink, when they were written. */
export function feedbackMd(f: Feedback, about: string, pics: (n: number) => { thumb?: string; ink?: string }): string {
  const out: string[] = [`*${about}*`, '']
  for (const n of fedSlides(f)) {
    const title = (f.titles[n - 1] ?? '').replace(/\s+/g, ' ').trim()
    out.push(`## Slide ${n}${title ? ` · ${title}` : ''}`, '')
    const p = pics(n)
    const row = [p.thumb ? `![Slide ${n}](${p.thumb}){width=45%}` : '', p.ink ? `![Notes written on slide ${n}](${p.ink}){width=50%}` : ''].filter(Boolean)
    if (row.length) out.push(row.join(' '), '')
    for (const t of slideTexts(f, n)) out.push(t.text.trim().replace(/\n{2,}/g, '\n'), '')
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n'
}

/** A name for the folder of the note's pictures (in notes\images\). */
export const picFolder = (deck: string, at: Date): string => {
  const p = (n: number): string => String(n).padStart(2, '0')
  const slug = deck.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'deck'
  return `feedback-${slug}-${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}_${p(at.getHours())}${p(at.getMinutes())}`
}
