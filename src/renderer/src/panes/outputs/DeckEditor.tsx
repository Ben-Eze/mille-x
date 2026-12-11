// P10 · Deck editor: a lightweight slide editor over a deck's index.html (see src/main/decks.ts for the format).
// The file is the source of truth and Claude Code edits it freely; this editor parses it, renders each slide in a
// shadow root (the deck's own CSS, isolated from mille-X), and edits it in place: select, move, resize, edit text,
// add text / images (drop files, figures from your code folder, shelf clips, note images; paste screenshots),
// live ↔ frozen images, slides (add, duplicate, delete, reorder), undo. Every change is written back to index.html
// (only what changed), and a change made outside (Claude, VS Code) reloads the editor.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, useData } from '@/state/data'
import { useStore } from '@/state/store'
import { copySuffix, type PaneId } from '@/panes/registry'
import * as L from '@/state/layout'
import { Menu } from '@/components/ui'
import { IconText } from '@/components/icons'
import './deck.css'

const W = 1920
const H = 1080
type Rect = { l: number; t: number; w: number; h: number }
type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const IMG_EXT = /\.(png|jpe?g|gif|svg|webp|bmp)$/i

let seq = 0
const newId = (p: string): string => `${p}${Date.now().toString(36).slice(-4)}${(seq++).toString(36)}`

/** The Claude Code session (a Claude copy, ST.5) each deck asks: its own, so it never types into another chat. */
const deckClaude = new Map<string, PaneId>()

/** While a text box is being edited (Ctrl+B / Ctrl+I go to it; see commands/defaults.ts). */
export let deckEditing = false

const serialize = (doc: Document): string => `<!doctype html>\n${doc.documentElement.outerHTML}\n`
const slidesOf = (doc: Document): HTMLElement[] => [...doc.querySelectorAll<HTMLElement>('section.slide')]
const isText = (el: Element): boolean => el.tagName !== 'IMG' && el.tagName !== 'VIDEO' && !el.querySelector('img,video,canvas,svg,iframe')

function ensureIds(doc: Document): void {
  for (const s of slidesOf(doc)) {
    if (!s.getAttribute('data-id')) s.setAttribute('data-id', newId('s'))
    for (const c of [...s.children]) if (c.tagName !== 'SCRIPT' && !c.getAttribute('data-id')) c.setAttribute('data-id', newId('b'))
  }
}

/** The deck's CSS, adapted to a shadow root (:root → :host; html/body → the stage). */
function deckCss(doc: Document, base: string): string {
  const links = [...doc.querySelectorAll('link[rel="stylesheet"]')].map((l) => `@import url("${new URL(l.getAttribute('href') ?? '', base)}");`)
  const css = [...doc.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n')
  return `${links.join('\n')}\n${css.replace(/:root\b/g, ':host').replace(/(^|[\s,{}])(html|body)(?=[\s,{.:#[])/g, '$1.mx-stage')}`
}

/** A slide's HTML for display: scripts out, relative / live URLs made absolute (live ones refreshed by `tick`). */
function displayHtml(s: Element, base: string, origin: string, tick: number): string {
  const c = s.cloneNode(true) as Element
  c.querySelectorAll('script').forEach((x) => x.remove())
  const abs = (u: string): string => (/^(https?:|data:|blob:|#)/.test(u) ? u : u.startsWith('/') ? origin + u : base + u)
  c.querySelectorAll('[src]').forEach((el) => {
    let u = abs(el.getAttribute('src') ?? '')
    if (el.hasAttribute('data-live')) u += `${u.includes('?') ? '&' : '?'}t=${tick}`
    el.setAttribute('src', u)
  })
  c.querySelectorAll<HTMLElement>('[style*="url("]').forEach((el) =>
    el.setAttribute('style', (el.getAttribute('style') ?? '').replace(/url\((['"]?)([^)'"]+)\1\)/g, (_m, q: string, p: string) => `url(${q}${abs(p)}${q})`))
  )
  return c.outerHTML
}

/** One slide, rendered in a shadow root at `scale`. */
function SlideView({ html, css, scale, onRoot, editable }: { html: string; css: string; scale: number; onRoot?: (r: ShadowRoot) => void; editable?: boolean }): ReactNode {
  const host = useRef<HTMLDivElement>(null)
  const root = useRef<ShadowRoot | null>(null)
  useLayoutEffect(() => {
    if (!host.current) return
    root.current ??= host.current.attachShadow({ mode: 'open' })
    root.current.innerHTML = `<style>${css}
.mx-stage { transform-origin: 0 0; width: ${W}px; height: ${H}px; user-select: ${editable ? 'text' : 'none'}; }
.mx-stage section.slide { margin: 0 !important; }
[contenteditable="true"] { outline: 2px solid #F2A541; outline-offset: 2px; cursor: text; }
</style><div class="mx-stage" style="transform: scale(${scale})">${html}</div>`
    onRoot?.(root.current)
  }, [html, css, scale])
  return <div ref={host} className="deck-slide-host" style={{ width: W * scale, height: H * scale }} />
}

// ------------------------------------------------------------------------------------------------ the editor

export function DeckEditor({ name, onClose }: { name: string; onClose: () => void }): ReactNode {
  const toast = useStore.getState().toast
  const doc = useRef<Document | null>(null)
  const [loc, setLoc] = useState<{ base: string; origin: string; dir: string } | null>(null)
  const locRef = useRef(loc)
  locRef.current = loc
  const [ver, setVer] = useState(0)
  const [cur, setCur] = useState(0)
  const [sel, setSel] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const [box, setBox] = useState<Rect | null>(null)
  const [ask, setAsk] = useState('')
  const [dropHot, setDropHot] = useState(false)
  const undo = useRef<string[]>([])
  const redo = useRef<string[]>([])
  const saveT = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingReload = useRef(false)
  const mainRoot = useRef<ShadowRoot | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState({ w: 1000, h: 600 })

  // ---------------------------------------------------------------- load / save / reload
  const load = useCallback(async (keep = false) => {
    const r = await api<{ html: string; base: string; origin: string; dir: string }>('deck:read', name)
    const d = new DOMParser().parseFromString(r.html, 'text/html')
    ensureIds(d)
    doc.current = d
    setLoc({ base: r.base, origin: r.origin, dir: r.dir })
    if (!keep) {
      setCur(0)
      setSel(null)
      undo.current = []
      redo.current = []
    }
    setVer((v) => v + 1)
  }, [name])

  useEffect(() => {
    void load()
    void api('deck:watch', name)
    const off = window.millex?.on<string>('deck:changed', (n) => {
      if (n !== name) return
      if (deckEditing) pendingReload.current = true
      else {
        void load(true)
        toast('Deck changed on disk (Claude?) · reloaded', 'info')
      }
    })
    // Live figures: redraw when a linked file has changed (its Last-Modified on the local server).
    const seen = new Map<string, string>()
    const live = setInterval(async () => {
      const d = doc.current
      const o = locRef.current?.origin
      if (!d || !o) return
      let changedAny = false
      for (const src of new Set([...d.querySelectorAll('img[data-live]')].map((i) => i.getAttribute('src') ?? ''))) {
        const m = await fetch(o + src.split('?')[0], { method: 'HEAD', cache: 'no-store' }).then((r) => r.headers.get('last-modified') ?? '').catch(() => '')
        if (seen.has(src) && seen.get(src) !== m) changedAny = true
        seen.set(src, m)
      }
      if (changedAny) setTick((t) => t + 1)
    }, 2500)
    return () => {
      off?.()
      clearInterval(live)
      void api('deck:watch', null)
      if (saveT.current) {
        clearTimeout(saveT.current)
        if (doc.current) void api('deck:write', name, serialize(doc.current))
      }
      deckEditing = false
    }
  }, [name])

  const save = (): void => {
    if (saveT.current) clearTimeout(saveT.current)
    saveT.current = setTimeout(() => {
      saveT.current = null
      if (doc.current) void api('deck:write', name, serialize(doc.current))
    }, 350)
  }
  /** Call before a change: remembers the current state for Ctrl+Z. */
  const checkpoint = (): void => {
    if (!doc.current) return
    undo.current.push(serialize(doc.current))
    if (undo.current.length > 100) undo.current.shift()
    redo.current = []
  }
  const changed = (): void => {
    setVer((v) => v + 1)
    save()
  }
  const restore = (html: string): void => {
    const d = new DOMParser().parseFromString(html, 'text/html')
    doc.current = d
    setSel(null)
    setCur((c) => Math.min(c, Math.max(0, slidesOf(d).length - 1)))
    changed()
  }
  const undoOnce = (): void => {
    const html = undo.current.pop()
    if (html && doc.current) {
      redo.current.push(serialize(doc.current))
      restore(html)
    }
  }
  const redoOnce = (): void => {
    const html = redo.current.pop()
    if (html && doc.current) {
      undo.current.push(serialize(doc.current))
      restore(html)
    }
  }
  const refocus = (): void => void setTimeout(() => wrap.current?.focus(), 0)

  // ---------------------------------------------------------------- derived
  const slides = useMemo(() => (doc.current ? slidesOf(doc.current) : []), [ver])
  const slide = slides[Math.min(cur, slides.length - 1)]
  const css = useMemo(() => (doc.current && loc ? deckCss(doc.current, loc.base) : ''), [ver, loc])
  const elOf = (id: string | null): HTMLElement | null => (id && slide ? slide.querySelector<HTMLElement>(`:scope > [data-id="${id}"]`) : null)
  const shadowOf = (id: string | null): HTMLElement | null => (id ? mainRoot.current?.querySelector<HTMLElement>(`section.slide > [data-id="${id}"]`) ?? null : null)

  // (The stage only exists once the deck has loaded, hence `loc` in the deps.)
  useEffect(() => {
    if (!wrap.current) return
    const ro = new ResizeObserver(([e]) => setArea({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(wrap.current)
    return () => ro.disconnect()
  }, [!!loc])
  const scale = Math.max(0.1, Math.min((area.w - 40) / W, (area.h - 40) / H))
  // While editing text, keep the slide as it is (re-rendering would drop the caret).
  const frozenHtml = useRef('')
  const mainHtml = useMemo(() => {
    if (editing) return frozenHtml.current
    frozenHtml.current = slide && loc ? displayHtml(slide, loc.base, loc.origin, tick) : ''
    return frozenHtml.current
  }, [slide, loc, ver, tick, editing])

  /** The selected element's box in slide px, measured from the rendered slide. */
  const measure = (): void => {
    const el = shadowOf(sel)
    const host = stage.current?.querySelector('.deck-slide-host')
    if (!el || !host) return setBox(null)
    const a = el.getBoundingClientRect()
    const b = host.getBoundingClientRect()
    setBox({ l: (a.left - b.left) / scale, t: (a.top - b.top) / scale, w: a.width / scale, h: a.height / scale })
  }
  useLayoutEffect(measure, [sel, mainHtml, scale])

  // ---------------------------------------------------------------- element ops
  const styleOf = (el: HTMLElement, r: Rect): void => {
    el.style.position = 'absolute'
    el.style.left = `${Math.round(r.l)}px`
    el.style.top = `${Math.round(r.t)}px`
    el.style.width = `${Math.round(r.w)}px`
    el.style.height = `${Math.round(r.h)}px`
    if (!el.classList.contains('box')) el.classList.add('box')
  }
  const apply = (id: string, r: Rect): void => {
    const el = elOf(id)
    const sh = shadowOf(id)
    if (el) styleOf(el, r)
    if (sh) styleOf(sh, r)
    setBox(r)
  }
  const addElement = (html: string, select = true): string | null => {
    if (!doc.current || !slide) return null
    checkpoint()
    const t = doc.current.createElement('template')
    t.innerHTML = html.trim()
    const el = t.content.firstElementChild as HTMLElement
    if (!el) return null
    const id = el.getAttribute('data-id') ?? newId('b')
    el.setAttribute('data-id', id)
    slide.appendChild(doc.current.importNode(el, true))
    if (select) setSel(id)
    changed()
    return id
  }
  const addText = (at?: { x: number; y: number }, text = 'Text'): void => {
    const l = at ? Math.max(0, at.x - 300) : 160
    const t = at ? Math.max(0, at.y - 50) : 400
    const html = text.split(/\n{2,}/).map((p) => `<p>${p.replace(/[&<]/g, (c) => (c === '&' ? '&amp;' : '&lt;')).replace(/\n/g, '<br>')}</p>`).join('')
    addElement(`<div class="box text" style="left:${l}px;top:${t}px;width:600px;height:${Math.min(600, 80 + 60 * text.split('\n').length)}px">${html}</div>`)
  }
  /** Add an image: from a path (live when it's in the code / research folder) or bytes (frozen). */
  const addImage = async (from: { path?: string; bytes?: Uint8Array; ext?: string }, at?: { x: number; y: number }, live = true): Promise<void> => {
    if (!loc) return
    const r = await api<{ src: string; live?: string; origin?: string; frozeOutside?: boolean }>('deck:image', name, from, live)
    const url = r.src.startsWith('/') ? loc.origin + r.src : loc.base + r.src
    const dims = await new Promise<{ w: number; h: number }>((ok) => {
      const im = new Image()
      im.onload = () => ok({ w: im.naturalWidth || 800, h: im.naturalHeight || 600 })
      im.onerror = () => ok({ w: 800, h: 600 })
      im.src = url
    })
    const k = Math.min(1, 900 / dims.w, 700 / dims.h)
    const w = Math.round(dims.w * k)
    const h = Math.round(dims.h * k)
    const l = Math.max(0, Math.min(W - w, (at?.x ?? W / 2) - w / 2))
    const t = Math.max(0, Math.min(H - h, (at?.y ?? H / 2) - h / 2))
    addElement(`<img class="box" src="${r.src}"${r.live ? ` data-live="${r.live}"` : ''}${r.origin ? ` data-origin="${r.origin}"` : ''} alt="" style="left:${l}px;top:${t}px;width:${w}px;height:${h}px">`)
    if (r.live) toast('Linked live: it shows the file as it is now · Freeze in the toolbar copies it in', 'info')
    else if (r.frozeOutside) toast('That file is outside your code / research folders, so it was copied in (frozen)', 'info')
  }
  const remove = (): void => {
    const el = elOf(sel)
    if (!el) return
    checkpoint()
    el.remove()
    setSel(null)
    changed()
  }
  const duplicate = (): void => {
    const el = elOf(sel)
    if (!el || !slide) return
    checkpoint()
    const c = el.cloneNode(true) as HTMLElement
    const id = newId('b')
    c.setAttribute('data-id', id)
    c.style.left = `${(parseFloat(c.style.left) || 0) + 30}px`
    c.style.top = `${(parseFloat(c.style.top) || 0) + 30}px`
    el.after(c)
    setSel(id)
    changed()
  }
  const zOrder = (dir: 1 | -1): void => {
    const el = elOf(sel)
    if (!el) return
    checkpoint()
    if (dir > 0 && el.nextElementSibling && el.nextElementSibling.tagName !== 'SCRIPT') el.nextElementSibling.after(el)
    if (dir < 0 && el.previousElementSibling) el.previousElementSibling.before(el)
    changed()
  }
  const fontSize = (d: number): void => {
    const el = elOf(sel)
    const sh = shadowOf(sel)
    if (!el || !sh) return
    checkpoint()
    const now = parseFloat(getComputedStyle(sh).fontSize) || 44
    el.style.fontSize = `${Math.max(10, Math.round(now + d))}px`
    changed()
  }
  const toggleLive = async (): Promise<void> => {
    const el = elOf(sel)
    if (!el || el.tagName !== 'IMG') return
    try {
      checkpoint()
      const liveRef = el.getAttribute('data-live')
      if (liveRef) {
        const r = await api<{ src: string }>('deck:freeze', name, liveRef)
        el.setAttribute('src', r.src)
        el.removeAttribute('data-live')
        el.setAttribute('data-origin', liveRef)
        toast('Frozen: copied into the deck (assets/)', 'ok')
      } else {
        const origin = el.getAttribute('data-origin')
        if (!origin) return toast('This image has no linked file to follow', 'info')
        const r = await api<{ src: string; live: string }>('deck:unfreeze', origin)
        el.setAttribute('src', r.src)
        el.setAttribute('data-live', r.live)
        el.removeAttribute('data-origin')
        toast('Live again: follows the file', 'ok')
      }
      changed()
    } catch (e) {
      toast((e as Error).message, 'warn')
    }
  }

  // ---------------------------------------------------------------- slides
  const goSlide = (i: number): void => {
    setCur(Math.max(0, Math.min(slides.length - 1, i)))
    setSel(null)
  }
  const addSlide = (): void => {
    if (!doc.current || !slide) return
    checkpoint()
    const s = doc.current.createElement('section')
    s.className = 'slide'
    s.setAttribute('data-id', newId('s'))
    s.innerHTML = `\n  <div class="box text" data-id="${newId('b')}" style="left:120px;top:90px;width:1680px;height:150px;font-size:64px;font-weight:700">Title</div>\n`
    slide.after(s)
    changed()
    setCur(cur + 1)
    setSel(null)
  }
  const dupSlide = (): void => {
    if (!slide) return
    checkpoint()
    const c = slide.cloneNode(true) as HTMLElement
    c.setAttribute('data-id', newId('s'))
    c.querySelectorAll(':scope > [data-id]').forEach((x) => x.setAttribute('data-id', newId('b')))
    slide.after(c)
    changed()
    setCur(cur + 1)
  }
  const delSlide = (): void => {
    if (!slide || slides.length < 2) return
    checkpoint()
    slide.remove()
    changed()
    setCur(Math.max(0, cur - 1))
    setSel(null)
  }
  const moveSlide = (from: number, to: number): void => {
    if (from === to || !slides[from] || !slides[to]) return
    checkpoint()
    const a = slides[from]
    if (to > from) slides[to].after(a)
    else slides[to].before(a)
    changed()
    setCur(to)
  }

  // ---------------------------------------------------------------- pointer: select, move, resize, edit text
  const slidePoint = (cx: number, cy: number): { x: number; y: number } => {
    const b = stage.current!.querySelector('.deck-slide-host')!.getBoundingClientRect()
    return { x: (cx - b.left) / scale, y: (cy - b.top) / scale }
  }
  const topLevel = (path: EventTarget[]): HTMLElement | null => {
    for (const t of path) {
      const el = t as HTMLElement
      if (el?.parentElement?.matches?.('section.slide')) return el
    }
    return null
  }
  const drag = (e: React.PointerEvent, id: string, mode: 'move' | Handle): void => {
    const start = slidePoint(e.clientX, e.clientY)
    const el = shadowOf(id)
    if (!el) return
    const host = stage.current!.querySelector('.deck-slide-host')!.getBoundingClientRect()
    const a = el.getBoundingClientRect()
    const r0: Rect = { l: (a.left - host.left) / scale, t: (a.top - host.top) / scale, w: a.width / scale, h: a.height / scale }
    const keepAspect = el.tagName === 'IMG'
    let moved = false
    const onMove = (ev: PointerEvent): void => {
      const p = slidePoint(ev.clientX, ev.clientY)
      const dx = p.x - start.x
      const dy = p.y - start.y
      if (!moved && Math.abs(dx) + Math.abs(dy) < 3) return
      if (!moved) checkpoint()
      moved = true
      const r = { ...r0 }
      if (mode === 'move') {
        r.l = r0.l + dx
        r.t = r0.t + dy
        // Snap to the slide's centre lines.
        if (Math.abs(r.l + r.w / 2 - W / 2) < 10 / scale) r.l = W / 2 - r.w / 2
        if (Math.abs(r.t + r.h / 2 - H / 2) < 10 / scale) r.t = H / 2 - r.h / 2
      } else {
        if (mode.includes('e')) r.w = Math.max(20, r0.w + dx)
        if (mode.includes('s')) r.h = Math.max(20, r0.h + dy)
        if (mode.includes('w')) {
          r.w = Math.max(20, r0.w - dx)
          r.l = r0.l + r0.w - r.w
        }
        if (mode.includes('n')) {
          r.h = Math.max(20, r0.h - dy)
          r.t = r0.t + r0.h - r.h
        }
        if (keepAspect && mode.length === 2 && !ev.shiftKey) {
          const k = r0.w / r0.h
          r.h = r.w / k
          if (mode.includes('n')) r.t = r0.t + r0.h - r.h
        }
      }
      apply(id, r)
    }
    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      if (moved) changed()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }
  const onPointerDown = (e: React.PointerEvent): void => {
    if (e.button !== 0) return
    const el = topLevel(e.nativeEvent.composedPath())
    if (editing && el?.getAttribute('data-id') === editing) return // caret moves inside the text
    if (editing) commitText()
    if (!el) return setSel(null)
    const id = el.getAttribute('data-id')
    if (!id) return
    setSel(id)
    wrap.current?.focus()
    drag(e, id, 'move')
  }
  const onDoubleClick = (e: React.MouseEvent): void => {
    const el = topLevel(e.nativeEvent.composedPath())
    if (!el || !isText(el)) return
    const id = el.getAttribute('data-id')!
    setSel(id)
    setEditing(id)
    deckEditing = true
    el.contentEditable = 'true'
    el.focus()
    el.addEventListener('blur', commitText, { once: true })
  }
  const commitText = (): void => {
    const id = editing ?? [...(mainRoot.current?.querySelectorAll<HTMLElement>('[contenteditable="true"]') ?? [])][0]?.getAttribute('data-id')
    const sh = shadowOf(id ?? null)
    const el = elOf(id ?? null)
    deckEditing = false
    setEditing(null)
    if (!sh || !el) return
    sh.removeAttribute('contenteditable')
    if (sh.innerHTML !== el.innerHTML) {
      checkpoint()
      el.innerHTML = sh.innerHTML
      changed()
    }
    if (pendingReload.current) {
      pendingReload.current = false
      void load(true)
    }
  }

  // ---------------------------------------------------------------- keys, paste, drop
  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (editing) {
      if (e.key === 'Escape') (shadowOf(editing) as HTMLElement | null)?.blur()
      return
    }
    if ((e.target as HTMLElement).tagName === 'INPUT') return // the Ask Claude box
    const mod = e.ctrlKey || e.metaKey
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      if (e.shiftKey) redoOnce()
      else undoOnce()
    } else if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault()
      redoOnce()
    } else if (mod && e.key.toLowerCase() === 'd') {
      e.preventDefault()
      duplicate()
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && sel) {
      e.preventDefault()
      remove()
    } else if (e.key.startsWith('Arrow') && sel && box) {
      e.preventDefault()
      const d = e.shiftKey ? 10 : 1
      checkpoint()
      apply(sel, { ...box, l: box.l + (e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0), t: box.t + (e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0) })
      save()
    } else if (!sel && (e.key === 'PageDown' || e.key === 'ArrowDown' || e.key === 'ArrowRight')) goSlide(cur + 1)
    else if (!sel && (e.key === 'PageUp' || e.key === 'ArrowUp' || e.key === 'ArrowLeft')) goSlide(cur - 1)
    else if (e.key === 'Escape') setSel(null)
    else if (e.key === 'Enter' && sel) {
      const el = shadowOf(sel)
      if (el && isText(el)) onDoubleClick({ nativeEvent: { composedPath: () => [el] } } as never)
    }
  }
  const onPaste = (e: React.ClipboardEvent): void => {
    if (editing) return
    const img = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'))
    if (img) {
      e.preventDefault()
      void img.arrayBuffer().then((b) => addImage({ bytes: new Uint8Array(b), ext: img.type.split('/')[1]?.replace('jpeg', 'jpg') ?? 'png' }))
      return
    }
    const text = e.clipboardData.getData('text/plain')
    if (text.trim()) {
      e.preventDefault()
      addText(undefined, text.trim())
    }
  }
  /** A path from a dropped URI: file:///…, millex-file://local/…, vscode-file / vscode-remote with a Windows path. */
  const pathFromUri = (u: string): string | null => {
    const s = u.trim()
    if (s.startsWith('millex-file://local/')) return decodeURIComponent(s.slice('millex-file://local/'.length).split('?')[0])
    const m = /^(?:file|vscode-file|vscode-remote):\/\/[^/]*\/(.+)$/.exec(s)
    if (m) return decodeURIComponent(m[1]).replace(/\//g, '\\').replace(/^([a-z])%3A/i, '$1:')
    if (/^[a-z]:[\\/]/i.test(s)) return s
    return null
  }
  const onDrop = async (e: React.DragEvent): Promise<void> => {
    e.preventDefault()
    setDropHot(false)
    if (!loc) return
    const at = slidePoint(e.clientX, e.clientY)
    const dt = e.dataTransfer
    // Shelf clips: photos link to their file; text becomes a text box.
    const clipId = dt.getData('text/millex-clip')
    if (clipId) {
      const c = useData.getState().data?.shelf.find((x) => x.id === clipId)
      useStore.setState({ dragging: null })
      if (c?.tag === 'IMG' && c.locator) return addImage({ path: c.locator }, at)
      if (c) return addText(at, c.text)
    }
    const files = [...dt.files]
    if (files.length) {
      for (const f of files) {
        if (!f.type.startsWith('image/') && !IMG_EXT.test(f.name)) continue
        const p = window.millex?.pathForFile(f)
        if (p) await addImage({ path: p }, at)
        else await addImage({ bytes: new Uint8Array(await f.arrayBuffer()), ext: f.name.split('.').pop() ?? 'png' }, at)
      }
      return
    }
    // From VS Code / a note: URIs or paths.
    const uris = (dt.getData('text/uri-list') || dt.getData('resourceurls') || '').split(/[\r\n]+|","|^\["|"\]$/).filter(Boolean)
    const plain = dt.getData('text/plain')
    for (const u of uris.length ? uris : [plain]) {
      const p = pathFromUri(u)
      if (p && IMG_EXT.test(p)) return addImage({ path: p }, at)
    }
    if (plain.trim()) addText(at, plain.trim())
  }

  // ---------------------------------------------------------------- Claude
  const askClaude = async (): Promise<void> => {
    if (!loc || !ask.trim()) return
    const el = elOf(sel)
    const where = `slide ${cur + 1} (data-id="${slide?.getAttribute('data-id')}")${el ? `, the selected element data-id="${sel}"` : ''}`
    const request = `In the slide deck "${loc.dir}\\index.html" (read DECK.md next to it for the conventions), looking at ${where}: ${ask.trim()}`
    // The deck's own Claude Code session: a new Claude pane the first time (your other chats are left alone), the same
    // one for follow-ups while it's open. Claude is started with the request, or gets it if it's already running.
    const s = useStore.getState()
    const open = [...L.focusPanes(s.layout.focus), ...s.layout.left, ...s.layout.right]
    let copy = deckClaude.get(name)
    if (!copy || !open.includes(copy)) {
      copy = s.newCopy('claude', 'beside', { tab: 'code' })
      deckClaude.set(name, copy)
    } else {
      s.setCopy(copy, { tab: 'code' })
      s.openPane(copy, 'beside')
    }
    const r = await api<string>('claude:ask', `claude-code${copySuffix(copy)}`, request)
    toast(r === 'started' ? 'Claude Code started in its own session with your request · the deck reloads when it edits' : 'Sent to the deck’s Claude Code session', 'ok')
    setAsk('')
  }

  // ---------------------------------------------------------------- render
  if (!loc || !doc.current) return <div className="muted" style={{ padding: 20 }}>Opening the deck…</div>
  const selEl = elOf(sel)
  const isImg = selEl?.tagName === 'IMG'
  const isLive = !!selEl?.hasAttribute('data-live')

  return (
    <div className="deck" data-spec-id="P10.5" onKeyDown={onKeyDown}>
      <div className="deck-bar">
        <button className="btn ghost sm" onClick={onClose} title="Back to the Outputs list"><IconText icon="back" label="Outputs" size={14} /></button>
        <strong className="deck-name">{name.replace(/\.deck$/, '')}</strong>
        <span className="deck-sep" />
        <button className="btn sm" disabled={!undo.current.length} onClick={() => { undoOnce(); refocus() }} title="Undo (Ctrl+Z)">↶</button>
        <button className="btn sm" disabled={!redo.current.length} onClick={() => { redoOnce(); refocus() }} title="Redo (Ctrl+Y)">↷</button>
        <span className="deck-sep" />
        <button className="btn sm" onClick={() => addText()} title="Add a text box (or paste text)">+ Text</button>
        <button className="btn sm" onClick={async () => { const f = await api<string | null>('deck:pickImage'); if (f) void addImage({ path: f }) }} title="Add an image (or drop / paste one)">+ Image</button>
        <span className="deck-sep" />
        <button className="btn sm" disabled={!selEl || isImg} onClick={() => fontSize(-4)} title="Smaller text">A−</button>
        <button className="btn sm" disabled={!selEl || isImg} onClick={() => fontSize(4)} title="Bigger text">A+</button>
        <button className="btn sm" disabled={!selEl} onClick={() => zOrder(1)} title="Bring forward">↑</button>
        <button className="btn sm" disabled={!selEl} onClick={() => zOrder(-1)} title="Send backward">↓</button>
        {isImg && (
          <button className={`btn sm${isLive ? ' on' : ''}`} onClick={() => void toggleLive()} title={isLive ? 'Live: shows the file as it is now. Click to freeze (copy it into the deck)' : 'Frozen copy. Click to follow the original file again'}>
            {isLive ? '↻ Live' : '❄ Frozen'}
          </button>
        )}
        <button className="btn sm" disabled={!selEl} onClick={remove} title="Delete (Del)">Delete</button>
        <span className="grow" />
        <input
          className="fld deck-ask"
          placeholder={sel ? 'Ask Claude about this element…' : 'Ask Claude about this slide / deck…'}
          value={ask}
          onChange={(e) => setAsk(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') void askClaude()
          }}
        />
        <button
          className="btn sm"
          data-spec-id="P10.6"
          title="Make a Stage talk from these slides: each slide becomes a place on one canvas with a beat, so you can zoom, build, cut and script it (this deck stays as it is)"
          onClick={async () => {
            const n = await api<string>('stage:fromSlides', name)
            useStore.getState().setPane('outputs', { sel: n, deck: n })
            toast('A talk made from the slides · each slide is a frame on the canvas with its own beat', 'ok')
          }}
        >
          → Talk
        </button>
        <button className="btn pri sm" onClick={() => api('deck:present', name, cur + 1)} title="Present in your browser (local server) from this slide · F full screen, O overview">Present ▸</button>
        <Menu align="right" width={260} trigger={(o) => <button className="btn sm" title="Export" onClick={o}><IconText icon="export" label="Export" size={13} /> ▾</button>}>
          {(close) => (
            <>
              <div className="menu-item" onClick={async () => { close(); const p = await api<string>('deck:exportHtml', name); toast(`One self-contained file · ${p.split(/[\\/]/).pop()}`, 'ok') }}>Single HTML file (images inside)</div>
              <div className="menu-item" onClick={async () => { close(); const p = await api<string | null>('deck:exportFolder', name); if (p) toast(`Folder copy (live images frozen) · ${p}`, 'ok') }}>Folder copy, to work on elsewhere…</div>
              <div className="menu-item" onClick={async () => { close(); toast('Building the PDF…', 'info'); const p = await api<string>('deck:pdf', name); toast(`PDF · ${p.split(/[\\/]/).pop()}`, 'ok') }}>PDF</div>
              <div className="menu-item" onClick={async () => { close(); const u = await api<string>('deck:url', name); void api('clipboard:write', u); toast(`Copied ${u}`, 'ok') }}>Copy the local URL</div>
              <div className="menu-item" onClick={() => { close(); void api('deck:folder', name) }}>Open the deck folder</div>
            </>
          )}
        </Menu>
      </div>

      <div className="deck-body">
        <div className="deck-thumbs">
          {slides.map((s, i) => (
            <div
              key={s.getAttribute('data-id') ?? i}
              className={`deck-thumb${i === cur ? ' on' : ''}`}
              onClick={() => goSlide(i)}
              draggable
              onDragStart={(e) => e.dataTransfer.setData('text/mx-slide', String(i))}
              onDragOver={(e) => e.dataTransfer.types.includes('text/mx-slide') && e.preventDefault()}
              onDrop={(e) => {
                const from = Number(e.dataTransfer.getData('text/mx-slide'))
                if (!Number.isNaN(from)) moveSlide(from, i)
              }}
            >
              <span className="deck-num">{i + 1}</span>
              <SlideView html={displayHtml(s, loc.base, loc.origin, tick)} css={css} scale={0.092} />
            </div>
          ))}
          <div className="row-flex" style={{ gap: 4, flexWrap: 'wrap', padding: '6px 2px' }}>
            <button className="btn sm" onClick={() => { addSlide(); refocus() }}>+ Slide</button>
            <button className="btn sm" onClick={() => { dupSlide(); refocus() }} title="Duplicate this slide">Dup</button>
            <button className="btn sm" disabled={slides.length < 2} onClick={() => { delSlide(); refocus() }} title="Delete this slide (Ctrl+Z brings it back)">Del</button>
          </div>
        </div>

        <div
          ref={wrap}
          className={`deck-stage-wrap${dropHot ? ' drop' : ''}`}
          tabIndex={0}
          onPaste={onPaste}
          onDragOver={(e) => {
            e.preventDefault()
            setDropHot(true)
          }}
          onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropHot(false)}
          onDrop={(e) => void onDrop(e)}
        >
          <div
            ref={stage}
            className="deck-stage"
            onPointerDown={onPointerDown}
            onDoubleClick={onDoubleClick}
            // a press on an image moves it (onPointerDown); the browser's own image drag would also start, and its drop
            // (the picture's file and address) landed here as a second copy of the image
            // (selected text in the box being edited still drags)
            onDragStart={(e) => {
              const n = e.nativeEvent.composedPath()[0] as Node | undefined
              const el = n instanceof Element ? n : n?.parentElement
              if (!el?.closest('[contenteditable="true"]')) e.preventDefault()
            }}
          >
            {slide && <SlideView html={mainHtml} css={css} scale={scale} editable onRoot={(r) => (mainRoot.current = r)} />}
            {box && sel && !editing && (
              <div className="deck-sel" style={{ left: box.l * scale, top: box.t * scale, width: box.w * scale, height: box.h * scale }}>
                {isImg && <span className={`deck-badge${isLive ? ' live' : ''}`}>{isLive ? '↻ LIVE' : '❄ FROZEN'}</span>}
                {HANDLES.map((h) => (
                  <span
                    key={h}
                    className={`deck-h ${h}`}
                    onPointerDown={(e) => {
                      e.stopPropagation()
                      drag(e, sel, h)
                    }}
                  />
                ))}
              </div>
            )}
          </div>
          <div className="deck-hint">
            Drop images (files, VS Code, shelf, notes) or paste a screenshot · double-click text to edit · Ctrl+Z undo · Ctrl+D duplicate · slide {cur + 1} / {slides.length}
          </div>
        </div>
      </div>
    </div>
  )
}
