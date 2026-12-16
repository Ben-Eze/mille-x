// P10.5.14 · the DOM side of comparing versions: what diff.ts compares, read from a version's HTML; the HTML each side
// of the compare view shows (text boxes with their word diff inside, the new side with what was deleted kept for the
// animation); and reverts (a slide or an object of the old version put back into the deck as it is now).
import { mdOf } from '../mdBox'
import { isGroup, rectOf, rotOfEl, slidesOf } from '../dom'
import { isConn, isShape } from '../shapes'
import { tokens, wordDiff, type ElInfo, type ElKind, type SlideDiff, type SlideInfo } from './diff'
import type { Rect } from '../model'

/** An object's box on its slide (inside groups: their places added). */
export function slideRectOf(el: HTMLElement): Rect {
  let r = rectOf(el)
  for (let p = el.parentElement; p && !p.matches('section.slide'); p = p.parentElement) {
    const pr = rectOf(p)
    r = { ...r, l: r.l + pr.l, t: r.t + pr.t }
  }
  return r
}

/** Text as read, with a line break after each block. */
function textOf(el: Element): string {
  let out = ''
  const walk = (n: Node): void => {
    if (n.nodeType === Node.TEXT_NODE) out += (n.textContent ?? '').replace(/\s+/g, ' ')
    else if (n instanceof Element) {
      if (n.tagName === 'SCRIPT' || n.tagName === 'STYLE' || n.matches('svg.mx-shape, .katex-mathml')) return
      if (n.tagName === 'BR') out += '\n'
      n.childNodes.forEach(walk)
      if (/^(P|DIV|LI|H\d|TR|BLOCKQUOTE|PRE)$/.test(n.tagName) && !out.endsWith('\n')) out += '\n'
      else if ((n.tagName === 'TD' || n.tagName === 'TH') && !/\s$/.test(out)) out += ' '
    }
  }
  walk(el)
  return out.replace(/[ \t]+\n/g, '\n').trim()
}

const PLACE = new Set(['left', 'top', 'width', 'height'])
/** How it looks, without where it is: the style (its turn out), classes, the attributes that change its look. */
function lookOf(el: HTMLElement): string {
  const props: string[] = []
  for (let i = 0; i < el.style.length; i++) {
    const p = el.style.item(i)
    if (PLACE.has(p)) continue
    let v = el.style.getPropertyValue(p).trim()
    if (p === 'transform') v = v.replace(/rotate\([^)]*\)/g, '').trim()
    if (v) props.push(`${p}:${v}`)
  }
  const attrs = ['data-shape', 'data-dash', 'data-heads', 'data-route', 'data-from', 'data-to', 'data-fit', 'data-locked', 'alt']
    .filter((a) => el.hasAttribute(a))
    .map((a) => `${a}=${el.getAttribute(a)}`)
  return [[...el.classList].sort().join('.'), ...props.sort(), ...attrs].join(';')
}

const kindOf = (el: HTMLElement): ElKind =>
  isConn(el) ? 'line' : isShape(el) ? 'shape' : el.tagName === 'IMG' ? 'image' : isGroup(el) ? 'group' : el.hasAttribute('data-md') || !el.querySelector('img,video,canvas,svg,iframe') ? 'text' : 'other'

const clip = (s: string, n = 42): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** What diff.ts compares, for every slide of a version. */
export function slideInfos(doc: Document): SlideInfo[] {
  return slidesOf(doc).map((s) => {
    const els: ElInfo[] = []
    for (const el of s.querySelectorAll<HTMLElement>('[data-id]')) {
      if (el.closest('aside')) continue
      const kind = kindOf(el)
      const md = el.hasAttribute('data-md')
      const text = kind === 'text' || kind === 'shape' ? (md ? mdOf(el) : textOf(el)) : null
      const content = kind === 'image' || kind === 'group' || kind === 'line' ? '' : text ?? el.innerHTML.replace(/\s+/g, ' ').trim()
      const src = kind === 'image' ? el.getAttribute('data-live') ?? el.getAttribute('src') ?? '' : ''
      const good = el.getAttribute('data-good') ? `${el.getAttribute('data-good')}|${el.getAttribute('data-good-mtime') ?? ''}` : ''
      const first = (text ?? '').split('\n').find((l) => l.trim())?.trim() ?? ''
      const label =
        kind === 'image' ? `Image: ${src.split(/[\\/:]/).pop() || 'picture'}`
        : kind === 'line' ? (el.getAttribute('data-heads') && el.getAttribute('data-heads') !== 'none' ? 'Arrow' : 'Line')
        : kind === 'group' ? 'Group'
        : kind === 'shape' ? `Shape (${el.getAttribute('data-shape') ?? 'rect'})${first ? `: ${clip(first, 30)}` : ''}`
        : kind === 'text' ? `Text: ${clip(first || '(empty)')}`
        : 'Box'
      els.push({ id: el.getAttribute('data-id') ?? '', kind, label, r: slideRectOf(el), rot: rotOfEl(el), look: lookOf(el), content, text, ...(md ? { shown: textOf(el) } : {}), src, good })
    }
    // the first line of text that reads as a title (not a table row, a list mark or markup)
    const line = (t: string | null): string | undefined => t?.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('|') && !/^[-:| ]+$/.test(l))
    const title = (els.map((e) => (e.kind === 'text' ? line(e.text) : undefined)).find(Boolean) ?? '').replace(/^(#+|[-*+]|\d+\.)\s+/, '').replace(/[*_`$]/g, '').trim()
    const notes = s.querySelector(':scope > aside.notes')?.textContent?.replace(/\s+/g, ' ').trim() ?? ''
    const look = [[...s.classList].sort().join('.'), s.getAttribute('style') ?? ''].join(';')
    return { id: s.getAttribute('data-id') ?? '', title: clip(title || 'Untitled', 60), look, notes, els }
  })
}

// ------------------------------------------------------------------------------------------------ what each side shows

/** How the word diff inside a text box looks (added in the deck's CSS for the compare view). */
export const DIFF_CSS = `del.mx-w { background: rgba(220, 38, 38, 0.2); color: #b91c1c; text-decoration: line-through; text-decoration-thickness: 0.06em; border-radius: 0.12em; }
ins.mx-w { background: rgba(22, 163, 74, 0.22); color: #166534; text-decoration: none; border-radius: 0.12em; }
[data-mx-gone] { opacity: 0; pointer-events: none; }`

/** The words that went (old side) or came (new side) marked inside a text box as it's drawn: its look kept (sizes,
 *  bold, tables, maths), the changed words in red or green. The box's drawn text is walked in step with the word
 *  diff of the two sides' drawn texts. */
function markWords(box: HTMLElement, a: string, b: string, side: 'a' | 'b'): void {
  const mine = side === 'a' ? -1 : 1
  // this side's words in order, each with whether it changed (spaces left out: the drawn text spaces differently)
  const queue: { t: string; changed: boolean }[] = []
  for (const p of wordDiff(a, b)) {
    if (p.op !== 0 && p.op !== mine) continue
    for (const t of tokens(p.t)) if (t.trim()) queue.push({ t, changed: p.op !== 0 })
  }
  if (!queue.some((q) => q.changed)) return
  const doc = box.ownerDocument
  const walker = doc.createTreeWalker(box, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest('script, style, svg.mx-shape, .katex-mathml') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
  })
  const nodes: Text[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text)
  let qi = 0
  for (const n of nodes) {
    const parts = tokens(n.data)
    if (!parts.some((t) => t.trim())) continue
    const out: Node[] = []
    let plain = ''
    let marked: HTMLElement | null = null
    const flush = (): void => {
      if (plain) out.push(doc.createTextNode(plain))
      plain = ''
    }
    for (const t of parts) {
      if (!t.trim()) {
        if (marked) marked.textContent += t
        else plain += t
        continue
      }
      // in step with the diff's words; a word it doesn't have (drawn only) is skipped, a few ahead found again
      let k = qi
      while (k < queue.length && k < qi + 6 && queue[k].t !== t) k++
      const hit = k < queue.length && queue[k].t === t ? queue[k] : null
      if (hit) qi = k + 1
      if (hit?.changed) {
        if (!marked) {
          flush()
          marked = doc.createElement(side === 'a' ? 'del' : 'ins')
          marked.className = 'mx-w'
          out.push(marked)
        }
        marked.textContent += t
      } else {
        // trailing space inside a mark goes back out
        if (marked && /\s$/.test(marked.textContent ?? '')) {
          const sp = /\s+$/.exec(marked.textContent ?? '')![0]
          marked.textContent = marked.textContent!.slice(0, -sp.length)
          plain += sp
        }
        marked = null
        plain += t
      }
    }
    flush()
    n.replaceWith(...out)
  }
}

/** A slide for one side of the compare view: its text boxes that changed show their word diff (the old side what went,
 *  the new side what came), as the box's own text. `keepGone`: the new side also holds the old side's deleted objects
 *  (hidden), for the animation. */
export function sideSlide(slide: HTMLElement, d: SlideDiff, side: 'a' | 'b', textDiff: boolean, gone?: HTMLElement | null): HTMLElement {
  const c = slide.cloneNode(true) as HTMLElement
  if (textDiff) {
    for (const e of d.els) {
      if (e.st !== 'modified' || !e.what.includes('text') || e.a?.text == null || e.b?.text == null) continue
      const box = c.querySelector<HTMLElement>(`[data-id="${CSS.escape(e.id)}"]`)
      if (!box) continue
      markWords(box, e.a.shown ?? e.a.text, e.b.shown ?? e.b.text, side)
    }
  }
  // the deleted objects, kept hidden where they were (top level of the slide, at their place on it)
  if (side === 'b' && gone) {
    for (const e of d.els) {
      if (e.st !== 'deleted' || !e.a) continue
      const o = gone.querySelector<HTMLElement>(`[data-id="${CSS.escape(e.id)}"]`)
      if (!o) continue
      const k = o.cloneNode(true) as HTMLElement
      k.style.left = `${e.a.r.l}px`
      k.style.top = `${e.a.r.t}px`
      k.setAttribute('data-mx-gone', '')
      c.appendChild(k)
    }
  }
  return c
}

// ------------------------------------------------------------------------------------------------ reverts

/** The deck as it is now with one slide put back as it was in the old version (`row` from the diff of old → now):
 *  a deleted slide comes back where it was, a changed one is replaced, an added one goes. */
export function revertSlide(now: Document, old: Document, row: SlideDiff): void {
  // by place (`now` is the compare's new side, so its places are the row's)
  const cur = row.bi !== null ? slidesOf(now)[row.bi] : undefined
  const was = row.ai !== null ? slidesOf(old)[row.ai] : undefined
  if (row.st === 'added') return void cur?.remove()
  if (!was) return
  const back = now.importNode(was, true) as HTMLElement
  if (cur) return void cur.replaceWith(back)
  // where it was: after the slide that was before it (and is still here), else first
  const olds = slidesOf(old)
  const i = olds.indexOf(was)
  const prev = olds.slice(0, i).reverse().map((s) => now.querySelector(`section.slide[data-id="${CSS.escape(s.getAttribute('data-id') ?? '')}"]`)).find(Boolean)
  if (prev) prev.after(back)
  else {
    const first = slidesOf(now)[0]
    if (first) first.before(back)
    else now.body.prepend(back)
  }
}

/** The deck as it is now with one object of a slide put back as it was (deleted: back where it was; changed or
 *  moved: replaced; added: removed). */
export function revertEl(now: Document, old: Document, row: SlideDiff, elId: string): void {
  const eid = CSS.escape(elId)
  const slide = row.bi !== null ? slidesOf(now)[row.bi] : undefined
  if (!slide) return
  const cur = slide.querySelector<HTMLElement>(`[data-id="${eid}"]`)
  const was = row.ai !== null ? slidesOf(old)[row.ai]?.querySelector<HTMLElement>(`[data-id="${eid}"]`) : null
  if (!was) return void cur?.remove()
  const back = now.importNode(was, true) as HTMLElement
  if (cur) return void cur.replaceWith(back)
  // back in its old parent (a group still here) after the object that was before it, else on the slide
  const parentId = was.parentElement?.closest('[data-id]')?.getAttribute('data-id')
  const parent = (parentId && parentId !== row.id ? slide.querySelector(`[data-id="${CSS.escape(parentId)}"]`) : null) ?? slide
  let prev = was.previousElementSibling
  while (prev && !parent.querySelector(`:scope > [data-id="${CSS.escape(prev.getAttribute('data-id') ?? '')}"]`)) prev = prev.previousElementSibling
  const anchor = prev ? parent.querySelector(`:scope > [data-id="${CSS.escape(prev.getAttribute('data-id') ?? '')}"]`) : null
  if (anchor) anchor.after(back)
  else if (parent === slide) {
    const firstBox = [...slide.children].find((c) => c.tagName !== 'ASIDE' && c.tagName !== 'SCRIPT' && c.tagName !== 'STYLE')
    if (firstBox) firstBox.before(back)
    else slide.appendChild(back)
  } else parent.prepend(back)
}
