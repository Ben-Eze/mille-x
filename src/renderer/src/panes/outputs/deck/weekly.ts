// P10.5.11 / P10.5.16 · the deck's document, for the weekly deck: layouts (placeholders with data-ph, the slide's
// data-layout), slide numbers (data-n, for the footer), the footer and logo (<style id="mx-foot">), the theme's colours
// and fonts (<style id="theme">), and the papers the deck cites. The pure parts are in @shared/deckWeekly.
import {
  FONT_PAIRS, HEAD_RULE, NO_FOOT, footAttrs, footCss, hasFoot, readFoot, relayoutPlan, setThemeVars, slideNumbers, slotsOf, themeVar,
  citedKeys, type Foot, type LayoutId, type Slot
} from '@shared/deckWeekly'
import { boxesIn, newId, setRect, slidesOf } from './dom'
import { parseBox } from './model'
import { MD_SCRIPT, htmlToMd, mdBoxHtml, mdOf, setMd } from './mdBox'

/** Each shown slide's number on it (data-n); hidden slides have none. True if anything changed. */
export function numberSlides(doc: Document): boolean {
  const ss = slidesOf(doc)
  const ns = slideNumbers(ss.map((s) => s.hasAttribute('data-hidden')))
  let changed = false
  ss.forEach((s, i) => {
    const want = ns[i] == null ? null : String(ns[i])
    if (s.getAttribute('data-n') === want) return
    if (want == null) s.removeAttribute('data-n')
    else s.setAttribute('data-n', want)
    changed = true
  })
  return changed
}

export const layoutOf = (s: Element): LayoutId | null => (s.getAttribute('data-layout') as LayoutId | null) || null

const SLOT_PROPS = ['font-size', 'font-weight', 'text-align', 'color', 'justify-content']

/** A placeholder's markup: an empty markdown box (a picture's place: an empty box). */
export function slotHtml(slot: Slot): string {
  const at = `left:${slot.r.l}px;top:${slot.r.t}px;width:${slot.r.w}px;height:${slot.r.h}px`
  if (slot.ph === 'pic') return `<div class="box" data-ph="pic" data-id="${newId('b')}" style="${at}"></div>`
  return mdBoxHtml('', newId('b'), `${at};${slot.style}`).replace('<div ', `<div data-ph="${slot.ph}" `)
}

/** A new slide's inside, for a layout. */
export const layoutHtml = (id: LayoutId): string => `\n  ${slotsOf(id).map(slotHtml).join('\n  ')}\n`

/** Nothing typed or placed in it yet. */
export const isEmptyPh = (el: Element): boolean => (el.hasAttribute('data-md') ? !mdOf(el).trim() : el.getAttribute('data-ph') === 'pic' && !el.children.length)

/** P10.5.11 · the slide in another layout (see relayoutPlan: only untouched placeholders move). */
export function applyLayout(s: HTMLElement, to: LayoutId): void {
  const doc = s.ownerDocument
  const phs = boxesIn(s).filter((b) => b.hasAttribute('data-ph'))
  const plan = relayoutPlan(
    phs.map((b) => ({ id: b.getAttribute('data-id') ?? '', ph: b.getAttribute('data-ph') ?? '', r: parseBox(b.getAttribute('style') ?? '').r ?? { l: 0, t: 0, w: 0, h: 0 }, empty: isEmptyPh(b) })),
    layoutOf(s),
    to
  )
  const byId = (id: string): HTMLElement | undefined => phs.find((b) => b.getAttribute('data-id') === id)
  for (const m of plan.move) {
    const el = byId(m.id)
    if (!el) continue
    setRect(el, m.slot.r)
    if (el.hasAttribute('data-md')) {
      for (const p of SLOT_PROPS) el.style.removeProperty(p)
      for (const d of m.slot.style.split(';')) {
        const [k, ...v] = d.split(':')
        if (k?.trim() && v.length) el.style.setProperty(k.trim(), v.join(':').trim())
      }
    }
    el.setAttribute('data-ph', m.slot.ph)
  }
  for (const id of plan.remove) byId(id)?.remove()
  for (const slot of plan.add) {
    const t = doc.createElement('template')
    t.innerHTML = slotHtml(slot)
    const el = t.content.firstElementChild
    // titles behind the rest, so a picture or text over them stays on top
    if (el) slot.ph === 'title' ? s.prepend(doc.importNode(el, true)) : s.appendChild(doc.importNode(el, true))
  }
  if (to === 'blank') s.removeAttribute('data-layout')
  else s.setAttribute('data-layout', to)
}

// ---------------------------------------------------------------------------------------------- footer and logo

export const footOf = (doc: Document): Foot => {
  const st = doc.getElementById('mx-foot')
  return st ? readFoot((n) => st.getAttribute(n)) : { ...NO_FOOT }
}
/** The footer as set (its CSS made again); nothing on: the style removed. */
export function setFoot(doc: Document, f: Foot): void {
  let st = doc.getElementById('mx-foot')
  if (!hasFoot(f)) {
    st?.remove()
    return
  }
  if (!st) {
    st = doc.createElement('style')
    st.id = 'mx-foot'
    const theme = doc.getElementById('theme')
    if (theme) theme.after(st)
    else doc.head.appendChild(st)
  }
  for (const [k, v] of Object.entries(footAttrs(f))) v == null ? st.removeAttribute(k) : st.setAttribute(k, v)
  st.textContent = `\n${footCss(f)}\n`
}

// ---------------------------------------------------------------------------------------------- theme

export function themeStyle(doc: Document): HTMLStyleElement {
  let st = doc.getElementById('theme') as HTMLStyleElement | null
  if (!st) {
    st = doc.createElement('style')
    st.id = 'theme'
    doc.head.prepend(st)
  }
  return st
}
export const themeGet = (doc: Document, v: string): string | null => themeVar(doc.getElementById('theme')?.textContent ?? '', v)
/** Set theme variables (--bg, --fg, --muted, --accent, --font, --font-head); titles take --font-head. */
export function themeSet(doc: Document, vars: Record<string, string>): void {
  const st = themeStyle(doc)
  let css = setThemeVars(st.textContent ?? '', vars)
  if (!css.includes(HEAD_RULE)) css = `${css.replace(/\s*$/, '')}\n${HEAD_RULE}\n`
  st.textContent = css.startsWith('\n') ? css : `\n${css}`
}
export const fontPairOf = (doc: Document): number => {
  const body = themeGet(doc, '--font')
  const head = themeGet(doc, '--font-head') ?? body
  return FONT_PAIRS.findIndex((p) => p.body === body && p.head === head)
}

// ---------------------------------------------------------------------------------------------- references

/** P10.5.16 · the papers cited on the deck's shown slides (markdown, links, cards), first citation first. */
export function deckCitedKeys(doc: Document): string[] {
  const texts: string[] = []
  for (const s of slidesOf(doc)) {
    if (s.hasAttribute('data-hidden')) continue
    for (const el of s.querySelectorAll('[data-md]')) if (el.getAttribute('data-snap') !== 'refs') texts.push(el.querySelector(`:scope > ${MD_SCRIPT}`)?.textContent ?? '')
    for (const a of s.querySelectorAll('[data-go], [href]')) {
      if (a.closest('[data-snap="refs"]')) continue
      texts.push(`${a.getAttribute('data-go') ?? ''} ${a.getAttribute('href') ?? ''}`)
    }
  }
  return citedKeys(texts)
}

// ---------------------------------------------------------------------------------------------- speaker notes

/** P10.5.11 · a slide's speaker notes as markdown (older notes, plain HTML, read as markdown). */
export function notesMdOf(s: Element): string {
  const a = s.querySelector(':scope > aside.notes')
  if (!a) return ''
  return a.hasAttribute('data-md') ? mdOf(a) : htmlToMd(a)
}
/** Write a slide's speaker notes (markdown kept, rendered for the presenter view); empty: the notes go. */
export function setNotesMd(s: Element, md: string): void {
  let a = s.querySelector<HTMLElement>(':scope > aside.notes')
  if (!md.trim()) {
    a?.remove()
    return
  }
  if (!a) {
    a = s.ownerDocument.createElement('aside')
    a.className = 'notes'
    a.setAttribute('style', 'display:none')
    s.appendChild(a)
  }
  setMd(a, md)
}
