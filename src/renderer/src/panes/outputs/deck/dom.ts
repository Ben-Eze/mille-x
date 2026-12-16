// P10.5 · reading and changing the deck's document (index.html parsed with DOMParser): slides, boxes, their place and
// turn, ids, the CSS adapted to a shadow root, and the HTML shown for a slide (live images as they are now).
import { parseBox, rotOf, round, type Rect } from './model'

let seq = 0
export const newId = (p: string): string => `${p}${Date.now().toString(36).slice(-4)}${(seq++).toString(36)}`

export const serialize = (doc: Document): string => `<!doctype html>\n${doc.documentElement.outerHTML}\n`
export const slidesOf = (doc: Document): HTMLElement[] => [...doc.querySelectorAll<HTMLElement>('section.slide')]
export const isText = (el: Element): boolean => el.hasAttribute('data-md') || (el.tagName !== 'IMG' && el.tagName !== 'VIDEO' && !el.classList.contains('group') && !el.querySelector('img,video,canvas,svg,iframe'))
export const isGroup = (el: Element): boolean => el.classList.contains('group')
export const isLocked = (el: Element): boolean => el.hasAttribute('data-locked')

/** The things in a slide (or a group) that the editor moves: its element children but scripts, styles and the
 *  speaker notes (aside). */
export const boxesIn = (scope: Element): HTMLElement[] => [...scope.children].filter((c) => c.tagName !== 'SCRIPT' && c.tagName !== 'STYLE' && c.tagName !== 'ASIDE') as HTMLElement[]

/** Every slide and object with an id of its own. A copy made outside (Claude duplicating a slide) gets new ids: a
 *  slide whose id was taken, with everything on it (its connectors following the copies); an object whose id was
 *  taken, alone. True if anything changed. */
export function ensureIds(doc: Document): boolean {
  const seen = new Set<string>()
  let changed = false
  const own = (el: Element, p: string): void => {
    const id = el.getAttribute('data-id')
    if (!id || seen.has(id)) {
      el.setAttribute('data-id', newId(p))
      changed = true
    }
    seen.add(el.getAttribute('data-id')!)
  }
  const walk = (scope: Element): void => {
    for (const c of boxesIn(scope)) {
      own(c, 'b')
      if (isGroup(c)) walk(c)
    }
  }
  for (const s of slidesOf(doc)) {
    const id = s.getAttribute('data-id')
    if (id && seen.has(id)) {
      remapConns(boxesIn(s), freshIds(s))
      changed = true
    }
    own(s, 's')
    walk(s)
  }
  return changed
}

/** New ids for a copy (and everything grouped inside it); old id → new. */
export function freshIds(el: Element, map = new Map<string, string>()): Map<string, string> {
  const swap = (x: Element, p: string): void => {
    const n = newId(p)
    map.set(x.getAttribute('data-id') ?? '', n)
    x.setAttribute('data-id', n)
  }
  if (el.hasAttribute('data-id')) swap(el, el.tagName === 'SECTION' ? 's' : 'b')
  el.querySelectorAll('[data-id]').forEach((x) => swap(x, 'b'))
  return map
}

/** P10.5.8 · copies' connectors stick to the copies of what they stuck to; to anything else, they come loose. */
export function remapConns(els: Element[], map: Map<string, string>): void {
  for (const el of els)
    for (const c of [el, ...el.querySelectorAll('.conn')])
      for (const a of ['data-from', 'data-to']) {
        const v = c.getAttribute(a)
        if (!v) continue
        const i = v.lastIndexOf(':')
        const to = map.get(v.slice(0, i))
        if (to) c.setAttribute(a, `${to}${v.slice(i)}`)
        else c.removeAttribute(a)
      }
}

/** Where a box is on the slide (or in its group), in slide px: from its style, else measured from what's drawn. */
export function rectOf(el: HTMLElement, drawn?: HTMLElement | null): Rect {
  const p = parseBox(el.getAttribute('style') ?? '').r
  if (p) return p
  if (drawn) return { l: drawn.offsetLeft, t: drawn.offsetTop, w: drawn.offsetWidth, h: drawn.offsetHeight }
  return { l: 0, t: 0, w: 0, h: 0 }
}
export const rotOfEl = (el: Element): number => rotOf(el.getAttribute('style') ?? '')

export function setRect(el: HTMLElement, r: Rect): void {
  const q = round(r)
  el.style.left = `${q.l}px`
  el.style.top = `${q.t}px`
  el.style.width = `${q.w}px`
  el.style.height = `${q.h}px`
  if (!el.classList.contains('box')) el.classList.add('box')
}
export function setRot(el: HTMLElement, deg: number): void {
  const t = (el.style.transform || '').replace(/\s*rotate\([^)]*\)\s*/g, ' ').trim()
  const d = Math.round(deg * 10) / 10
  el.style.transform = [t, d ? `rotate(${d}deg)` : ''].filter(Boolean).join(' ')
  if (!el.style.transform) el.style.removeProperty('transform')
}

/** The deck's CSS, adapted to a shadow root (:root → :host; html/body → the stage). */
export function deckCss(doc: Document, base: string): string {
  const links = [...doc.querySelectorAll('link[rel="stylesheet"]')].map((l) => `@import url("${new URL(l.getAttribute('href') ?? '', base)}");`)
  // relative url()s (the logo, P10.5.11) against the deck's folder: in the editor the page's address is mille-X's
  const css = [...doc.querySelectorAll('style')]
    .map((s) => s.textContent ?? '')
    .join('\n')
    .replace(/url\((['"]?)(?!(?:https?:|data:|blob:|\/|#))([^)'"]+)\1\)/g, (_m, q: string, p: string) => `url(${q}${new URL(p, base)}${q})`)
  return `${links.join('\n')}\n${css.replace(/:root\b/g, ':host').replace(/(^|[\s,{}])(html|body)(?=[\s,{.:#[])/g, '$1.mx-stage')}`
}

/** A slide's HTML for display: scripts out, relative URLs made absolute, each live image as `liveUrl` says (the file
 *  as last loaded whole, else its last good copy). */
export function displayHtml(s: Element, base: string, origin: string, liveUrl: (img: Element) => string | null): string {
  const c = s.cloneNode(true) as Element
  c.querySelectorAll('script').forEach((x) => x.remove())
  const abs = (u: string): string => (/^(https?:|data:|blob:|#)/.test(u) ? u : u.startsWith('/') ? origin + u : base + u)
  c.querySelectorAll('[src]').forEach((el) => {
    const live = el.hasAttribute('data-live') ? liveUrl(el) : null
    el.setAttribute('src', live ?? abs(el.getAttribute('src') ?? ''))
  })
  c.querySelectorAll<HTMLElement>('[style*="url("]').forEach((el) =>
    el.setAttribute('style', (el.getAttribute('style') ?? '').replace(/url\((['"]?)([^)'"]+)\1\)/g, (_m, q: string, p: string) => `url(${q}${abs(p)}${q})`))
  )
  return c.outerHTML
}

/** Inline styles copied by Copy formatting (P10.5.4): how it looks, not where it is. */
export const STYLE_PROPS = [
  'font-size', 'font-family', 'font-weight', 'font-style', 'color', 'background', 'background-color', 'text-align', 'line-height',
  'letter-spacing', 'text-decoration', 'border', 'border-radius', 'box-shadow', 'opacity', 'padding', 'justify-content'
]
