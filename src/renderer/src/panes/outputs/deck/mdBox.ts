// P10.5.5 · A text box written in markdown. On disk it keeps its source and the HTML it renders to, so the deck
// presents and exports without the editor and Claude can read (and should edit) the source:
//   <div class="box text" data-md data-id="b12" style="left:…">
//     <script type="text/x-mx-md">- Error drops *4×* with $\lambda = 0.1$</script>
//     <div class="mx-md">…rendered by the Notes preview (components/Markdown.tsx)…</div>
//   </div>
// The deck gets <style id="mx-md"> (how the rendered markdown looks, in the deck's own colours) and a link to KaTeX's
// CSS copied into assets\katex\ (offline; @font-face can't load inside the editor's shadow roots, so there mille-X's
// own KaTeX fonts are used). Shrink to fit (data-fit, on for new boxes) scales the text down so it never overflows;
// the scale is kept in the HTML (font-size on .mx-md) so a presented deck needs no script for it.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Markdown, withPlainChips } from '@/components/Markdown'
import { authorsShort, useData } from '@/state/data'
import { CARD_CSS, renderSlideCard } from './slideCards'

/** A citation on a slide: (Author Year, p. N), or @key when it isn't in the library. */
function citeText(key: string, page?: number): string {
  const it = useData.getState().data?.allItems.find((i) => i.key === key)
  if (!it) return `@${key}${page ? `, p. ${page}` : ''}`
  // (a PDF without its authors: its title)
  const who = it.authors.length ? authorsShort(it) : it.title.length > 40 ? `${it.title.slice(0, 38)}…` : it.title
  return `(${who}${it.year ? ` ${it.year}` : ''}${page ? `, p. ${page}` : ''})`
}

export const MD_SCRIPT = 'script[type="text/x-mx-md"]'

export const isMdBox = (el: Element | null | undefined): boolean => !!el && el.hasAttribute('data-md')

/** A box's markdown source. */
export function mdOf(el: Element): string {
  const s = el.querySelector(`:scope > ${MD_SCRIPT}`)
  return (s?.textContent ?? '').replace(/<\\\/script/gi, '</script')
}

/** The markdown rendered as the Notes preview renders it, as static HTML. */
export function renderMd(md: string): string {
  if (!md.trim()) return ''
  try {
    return withPlainChips(citeText, () => renderToStaticMarkup(createElement(Markdown, { src: md })), renderSlideCard)
  } catch (e) {
    const esc = md.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)
    console.error('deck markdown', e)
    return `<p>${esc.replace(/\n/g, '<br>')}</p>`
  }
}

/** A short hash (FNV-1a), for noticing what was changed outside. */
const hash = (s: string): string => {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(36)
}
const rendered = (el: Element): string => el.querySelector(':scope > .mx-md')?.innerHTML ?? ''

/** data-md="<source's hash>-<rendering's hash>": which of the two was changed outside mille-X (by Claude, say). */
const stamp = (el: Element, md: string): void => el.setAttribute('data-md', `${hash(md)}-${hash(rendered(el))}`)

/** A markdown box as found when the deck is read: its source changed (or it's new, written by hand) → rendered again;
 *  only its HTML changed → it becomes a plain HTML box, so that HTML is kept. */
export function reconcile(el: HTMLElement): 'ok' | 'rendered' | 'plain' {
  const md = mdOf(el)
  const [m, h] = (el.getAttribute('data-md') ?? '').split('-')
  const mdSame = m === hash(md)
  if (mdSame && h === hash(rendered(el))) return 'ok'
  if (mdSame && h) {
    el.removeAttribute('data-md')
    el.querySelector(`:scope > ${MD_SCRIPT}`)?.remove()
    return 'plain'
  }
  setMd(el, md)
  return 'rendered'
}

/** Write a box's source and its rendering (keeps the box's own style and attributes). */
export function setMd(el: HTMLElement, md: string): void {
  const doc = el.ownerDocument
  el.setAttribute('data-md', '')
  let s = el.querySelector<HTMLScriptElement>(`:scope > ${MD_SCRIPT}`)
  if (!s) {
    s = doc.createElement('script')
    s.type = 'text/x-mx-md'
  }
  s.textContent = md.replace(/<\/script/gi, '<\\/script')
  const out = doc.createElement('div')
  out.className = 'mx-md'
  out.innerHTML = renderMd(md)
  const keepFit = el.querySelector<HTMLElement>(':scope > .mx-md')?.style.fontSize
  if (keepFit) out.style.fontSize = keepFit
  // a shape's drawing (P10.5.7) stays behind its text
  const svg = el.querySelector(':scope > svg.mx-shape')
  el.replaceChildren(...(svg ? [svg] : []), s, out)
  stamp(el, md)
}

/** After shrink to fit changed the rendering's size (its style only, so the stamp stays right). */
export function setFit(el: HTMLElement, k: number): void {
  const out = el.querySelector<HTMLElement>(':scope > .mx-md')
  if (out) out.style.fontSize = k < 1 ? `${Math.round(k * 100)}%` : ''
}

/** A new markdown box's markup. */
export function mdBoxHtml(md: string, id: string, style: string): string {
  const d = document.implementation.createHTMLDocument('')
  const el = d.createElement('div')
  el.className = 'box text'
  el.setAttribute('data-id', id)
  el.setAttribute('data-fit', '')
  el.setAttribute('style', style)
  setMd(el, md)
  return el.outerHTML
}

/** An older box (HTML, edited in place) as markdown: paragraphs, lists, bold / italic, line breaks. */
export function htmlToMd(el: Element): string {
  const walk = (n: Node, depth = 0): string => {
    if (n.nodeType === Node.TEXT_NODE) return (n.textContent ?? '').replace(/\s+/g, ' ')
    if (!(n instanceof Element)) return ''
    const kids = (d = depth): string => [...n.childNodes].map((c) => walk(c, d)).join('')
    // maths (KaTeX keeps its TeX), and markdown that was rendered here before (its lists are divs)
    const cls = n.classList
    if (cls.contains('katex-display') || cls.contains('katex')) {
      const tex = n.querySelector('annotation[encoding="application/x-tex"]')?.textContent ?? ''
      return cls.contains('katex-display') ? `\n$$${tex}$$\n` : `$${tex}$`
    }
    if (cls.contains('md-li-mark') || cls.contains('md-pre-lang')) return ''
    if (cls.contains('md-list')) {
      const items = [...n.children].filter((c) => c.classList.contains('md-li'))
      return (
        items
          .map((li) => {
            const mark = li.querySelector(':scope > .md-li-mark')
            const m = !mark || mark.classList.contains('bullet') ? '-' : (mark.textContent ?? '-').trim()
            const indent = Math.round((parseFloat((li as HTMLElement).style.marginLeft) || 0) / 22)
            return `${'  '.repeat(indent)}${m} ${[...li.childNodes].map((c) => walk(c, depth)).join('').trim()}`
          })
          .join('\n') + '\n\n'
      )
    }
    switch (n.tagName) {
      case 'B':
      case 'STRONG':
        return `*${kids().trim()}*`
      case 'I':
      case 'EM':
        return `_${kids().trim()}_`
      case 'CODE':
        return `\`${kids()}\``
      case 'BR':
        return '\n'
      case 'P':
      case 'DIV':
      case 'H1':
      case 'H2':
      case 'H3':
        return `${n.tagName.startsWith('H') ? '#'.repeat(Number(n.tagName[1])) + ' ' : ''}${kids().trim()}\n\n`
      case 'UL':
      case 'OL':
        return (
          [...n.children]
            .filter((c) => c.tagName === 'LI')
            .map((li, i) => `${'  '.repeat(depth)}${n.tagName === 'OL' ? `${i + 1}.` : '-'} ${walk(li, depth + 1).trim()}`)
            .join('\n') + '\n\n'
        )
      case 'LI':
        return [...n.childNodes].map((c) => (c instanceof Element && /^(UL|OL)$/.test(c.tagName) ? '\n' + walk(c, depth) : walk(c, depth))).join('')
      case 'SCRIPT':
      case 'STYLE':
        return ''
      default:
        return kids()
    }
  }
  return walk(el).replace(/\n{3,}/g, '\n\n').trim()
}

/** How rendered markdown looks on a slide: sizes in em of the box's font, colours from the deck's theme. */
export const MD_CSS = `section.slide .box[data-md] { display: flex; flex-direction: column; }
section.slide .box[data-md] > script { display: none; }
.mx-md { line-height: inherit; }
.mx-md .md-p { margin: 0 0 0.35em; }
.mx-md .md-h { font-weight: 700; line-height: 1.15; margin: 0 0 0.3em; }
.mx-md .md-h1 { font-size: 1.6em; } .mx-md .md-h2 { font-size: 1.3em; } .mx-md .md-h3 { font-size: 1.12em; } .mx-md .md-h4 { font-size: 1em; }
.mx-md .md-list { margin: 0 0 0.35em; padding: 0; display: flex; flex-direction: column; gap: 0.2em; }
.mx-md .md-li { display: flex; gap: 0.45em; align-items: baseline; }
.mx-md .md-li-mark { flex-shrink: 0; min-width: 1.1em; text-align: right; color: var(--muted); font-variant-numeric: tabular-nums; }
.mx-md .md-li-mark.bullet { color: var(--accent); font-weight: 700; text-align: center; }
.mx-md .md-box { display: inline-flex; width: 0.8em; height: 0.8em; border: 0.08em solid var(--muted); border-radius: 0.15em; align-items: center; justify-content: center; font-size: 0.8em; }
.mx-md .md-code { font-family: 'JetBrains Mono', Consolas, monospace; font-size: 0.88em; background: rgba(127, 127, 127, 0.14); padding: 0.05em 0.3em; border-radius: 0.2em; }
.mx-md .md-pre { font: 0.6em/1.45 'JetBrains Mono', Consolas, monospace; background: rgba(127, 127, 127, 0.1); border-radius: 0.4em; padding: 0.6em 0.8em; margin: 0 0 0.4em; white-space: pre-wrap; }
.mx-md .md-pre-lang { display: none; }
.mx-md .md-math { text-align: center; margin: 0.2em 0 0.4em; }
.mx-md .md-quote { margin: 0 0 0.4em; padding-left: 0.6em; border-left: 0.12em solid var(--accent); color: inherit; }
.mx-md .md-link, .mx-md a { color: var(--accent); text-decoration: none; }
.mx-md .md-cite { color: var(--muted); }
.mx-md table { border-collapse: collapse; margin: 0.1em 0 0.4em; font-size: 0.75em; width: 100%; }
.mx-md th, .mx-md td { border-bottom: 1px solid rgba(127, 127, 127, 0.35); padding: 0.25em 0.7em; text-align: left; }
.mx-md th { font-weight: 700; }
.mx-md .tb-sort, .mx-md .tb-grip, .mx-md .tb-plus, .mx-md .tb-bar, .mx-md .tb-status { display: none !important; }
.mx-md .md-math-err { color: #c0392b; font-size: 0.6em; }`

/** Add the markdown CSS and the KaTeX link to the deck's <head> if they aren't there yet. */
export function ensureMdHead(doc: Document): boolean {
  let changed = false
  if (!doc.getElementById('mx-md')) {
    const st = doc.createElement('style')
    st.id = 'mx-md'
    st.textContent = `\n${MD_CSS}\n`
    doc.head.appendChild(st)
    changed = true
  }
  // P10.5.18 · cards' CSS, once the deck has a card (brought up to date when mille-X's changes)
  const cards = doc.getElementById('mx-cards')
  if (cards ? cards.textContent?.trim() !== CARD_CSS.trim() : doc.querySelector('.mx-card, .md-quote.ref, [data-card]')) {
    const st = cards ?? doc.head.appendChild(doc.createElement('style'))
    st.id = 'mx-cards'
    st.textContent = `\n${CARD_CSS}\n`
    changed = true
  }
  if (!doc.getElementById('mx-katex')) {
    const l = doc.createElement('link')
    l.id = 'mx-katex'
    l.rel = 'stylesheet'
    l.href = 'assets/katex/katex.min.css'
    doc.head.appendChild(l)
    changed = true
  }
  return changed
}

/** Shrink to fit: the largest scale (100% down to 40%) at which the rendered text fits the box. Measured on the
 *  drawn copy (in the editor's shadow root), then written to the document's box. */
export function fitScale(drawn: HTMLElement): number {
  const md = drawn.querySelector<HTMLElement>(':scope > .mx-md')
  if (!md) return 1
  const cs = getComputedStyle(drawn)
  const box = drawn.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)
  const was = md.style.fontSize
  let lo = 0.4
  let hi = 1
  md.style.fontSize = '100%'
  if (md.scrollHeight <= box + 1) {
    md.style.fontSize = was
    return 1
  }
  for (let i = 0; i < 7; i++) {
    const mid = (lo + hi) / 2
    md.style.fontSize = `${Math.round(mid * 100)}%`
    if (md.scrollHeight <= box + 1) lo = mid
    else hi = mid
  }
  md.style.fontSize = was
  return Math.floor(lo * 100) / 100
}
