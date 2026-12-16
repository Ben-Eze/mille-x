// P5.9 link editor and P5.10 right-click menu for the notes editor.
//  - Link (Ctrl+Alt+K, the 🔗 button, or right-click › Link): one small box under the text with the address and the
//    name. It fills itself in: selected text becomes the name (and a URL on the clipboard the address); a selected URL
//    becomes the address and gets a name (the library's title, a guess from the address, then the page's own title);
//    on an existing link it edits it. Enter writes [name](url), Esc leaves it, a click outside keeps what's typed.
//  - Right-click: the top bar's formatting as icons (bold / italic when text is selected), the link actions (open,
//    edit, copy, remove when on a link), cut / copy / paste and headings. Every entry is a registered command.
import { useEffect, useMemo, useRef, useState, type Dispatch, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject, type SetStateAction } from 'react'
import { EditorSelection } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { linkAt, looksLikeUrl, nameFromUrl, normaliseUrl, unlink, writeLink, type NoteLink } from '@/components/noteLinks'
import { activeNotesView } from '@/components/notesLive'
import { run, tooltip, keysFor } from '@/commands/registry'
import { keyLabel } from '@/commands/keys'
import { Icon, type IconName } from '@/components/icons'
import { openUrl } from '@/state/open'
import { openInDefault } from '@/components/LinkOut'
import { api, useData } from '@/state/data'
import { useStore } from '@/state/store'
import { addToDeck, noteDraft, registerTrayTarget } from '@/state/tray'
import { findPlaces, type Place, type PlaceKind } from '@/state/places'
import { installCalendarSync } from '@/state/calendar'

const PLACE_ICON: Record<PlaceKind, IconName> = { paper: 'page', note: 'notepad', ticket: 'kanban', event: 'calendar', slide: 'slide', web: 'link' }

const EVENT = 'millex:note-link'

/** Open the link box on the notes editor's selection (the notes.link command). */
export function openLinkEditor(view: EditorView): void {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: view }))
}

interface LinkBox {
  view: EditorView
  from: number
  to: number
  existing: NoteLink | null
  left: number
  top: number
  url: string
  text: string
  /** the name is ours to fill in (not typed, not the selected text) */
  auto: boolean
  focus: 'url' | 'text'
}

interface CtxMenu {
  view: EditorView
  x: number
  y: number
  link: NoteLink | null
  /** show the formatting (not when the menu is for a link the cursor isn't in) */
  format: boolean
  /** P10.8: a picture right-clicked */
  img: HTMLImageElement | null
}

/** Mounted once per Notes pane; handles the editor inside `host`. */
export function NoteMenus({ host }: { host: RefObject<HTMLElement | null> }): ReactNode {
  const [box, setBox] = useState<LinkBox | null>(null)
  const [menu, setMenu] = useState<CtxMenu | null>(null)

  const startLink = async (view: EditorView, at?: NoteLink | null): Promise<void> => {
    const { state } = view
    const r = state.selection.main
    const existing = at !== undefined ? at : linkAt(state, r.head)
    const sel = state.sliceDoc(r.from, r.to)
    let from = r.from
    let to = r.to
    let url = ''
    let text = ''
    let auto = false
    let focus: LinkBox['focus'] = 'url'
    if (existing) {
      ;[from, to] = [existing.from, existing.to]
      url = existing.url
      text = existing.text
      auto = !existing.text
      focus = existing.text ? 'url' : 'text'
    } else if (sel && looksLikeUrl(sel)) {
      url = sel.trim()
      auto = true
      focus = 'text'
    } else {
      text = sel.replace(/\s*\n\s*/g, ' ').trim()
      const clip = (await api<string>('clipboard:read').catch(() => ''))?.trim() ?? ''
      if (looksLikeUrl(clip)) url = clip
      auto = !text
      focus = !text && url ? 'text' : 'url'
    }
    const c = view.coordsAtPos(from) ?? view.coordsAtPos(r.head)
    const left = Math.max(8, Math.min(window.innerWidth - 368, c?.left ?? 200))
    const top = c ? (c.bottom + 110 > window.innerHeight ? c.top - 104 : c.bottom + 6) : 200
    setMenu(null)
    setBox({ view, from, to, existing, left, top, url, text: auto && url && !text ? nameFromUrl(url) : text, auto, focus })
  }

  useEffect(() => {
    const onLink = (e: Event): void => {
      const v = (e as CustomEvent<EditorView>).detail
      if (host.current?.contains(v.dom)) void startLink(v)
    }
    window.addEventListener(EVENT, onLink)
    return () => window.removeEventListener(EVENT, onLink)
  })

  // P10.8 · leader o a: the note's selection, or the table the cursor is in
  useEffect(
    () =>
      registerTrayTarget(() => {
        const view = activeNotesView()
        if (!view?.hasFocus) return null
        const draft = noteDraft(view)
        const c = draft && view.coordsAtPos(view.state.selection.main.head)
        return draft ? { draft, x: c?.left, y: c ? c.bottom + 6 : undefined } : null
      }),
    []
  )

  // Right-click in the editor
  useEffect(() => {
    const el = host.current
    if (!el) return
    const onCtx = (e: MouseEvent): void => {
      const view = activeNotesView()
      if (!view || !view.dom.contains(e.target as Node)) return
      e.preventDefault()
      const keyboard = e.clientX === 0 && e.clientY === 0 // the menu key / Shift+F10
      let x = e.clientX
      let y = e.clientY
      let pos = keyboard ? view.state.selection.main.head : view.posAtCoords({ x, y })
      if (keyboard) {
        const c = view.coordsAtPos(pos!)
        ;[x, y] = [c?.left ?? 200, c?.bottom ?? 200]
      }
      pos ??= view.state.selection.main.head
      // Right-click outside the selection moves the cursor there (like any editor); inside keeps the selection. On a
      // link the cursor stays put, so the link keeps looking like a link while its menu is open.
      const link = linkAt(view.state, pos)
      const inSel = view.state.selection.ranges.some((r) => pos! >= r.from && pos! <= r.to && !r.empty)
      if (!inSel && !link) view.dispatch({ selection: EditorSelection.cursor(pos) })
      view.focus()
      setBox(null)
      const img = (e.target as HTMLElement | null)?.closest?.('.cm-md-img-box')?.querySelector('img') ?? null
      setMenu({ view, x: x + 2, y: y + 4, link, format: (inSel || !link) && !img, img })
    }
    el.addEventListener('contextmenu', onCtx)
    return () => el.removeEventListener('contextmenu', onCtx)
  })

  return (
    <>
      {box && <LinkEditor box={box} setBox={setBox} />}
      {menu && <ContextMenu menu={menu} close={() => setMenu(null)} editLink={(l) => void startLink(menu.view, l)} />}
    </>
  )
}

// ------------------------------------------------------------------ link box

function LinkEditor({ box, setBox }: { box: LinkBox; setBox: Dispatch<SetStateAction<LinkBox | null>> }): ReactNode {
  const items = useData((s) => s.data?.allItems)
  const urlRef = useRef<HTMLInputElement>(null)
  const textRef = useRef<HTMLInputElement>(null)
  const ref = useRef<HTMLDivElement>(null)
  const [fetching, setFetching] = useState(false)
  const latest = useRef(box)
  latest.current = box

  useEffect(() => {
    const f = box.focus === 'url' ? urlRef.current : textRef.current
    f?.focus()
    f?.select()
  }, [])

  // While the name is ours, follow the address: the library's title, else a guess, then the page's title.
  useEffect(() => {
    if (!box.auto || !looksLikeUrl(box.url)) return
    const url = normaliseUrl(box.url)
    const known = items?.find((i) => i.url && normaliseUrl(i.url) === url)?.title
    if (known) return void setBox((b) => b && { ...b, text: known })
    const guess = nameFromUrl(url)
    if (guess !== box.text) setBox((b) => b && { ...b, text: guess })
    const t = setTimeout(() => {
      setFetching(true)
      void api<string | null>('ingest:linkTitle', url)
        // Functional update: if the box has closed meanwhile (b is null), it stays closed.
        .then((title) => setBox((b) => (title && b?.auto && normaliseUrl(b.url) === url ? { ...b, text: title } : b)))
        .catch(() => undefined)
        .finally(() => setFetching(false))
    }, 350)
    return () => clearTimeout(t)
  }, [box.url, box.auto])

  const done = (keep: boolean): void => {
    const b = latest.current
    setBox(null)
    const v = b.view
    if (!v.dom.isConnected) return
    if (keep) {
      if (b.url.trim()) writeLink(v, b.from, b.to, b.text, b.url)
      else if (b.existing) unlink(v, b.existing)
    }
    v.focus()
  }

  // A click outside keeps what's typed (nothing is lost); Esc leaves the note as it was.
  useEffect(() => {
    const down = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) done(true)
    }
    window.addEventListener('mousedown', down, true)
    return () => window.removeEventListener('mousedown', down, true)
  }, [])

  // P10.5.13 · words typed for the address (not a URL): places in mille-X to link to, picked with ↓ ↑ Enter
  const [hi, setHi] = useState(0)
  const q = box.url.trim()
  const inDeck = !!box.view.dom.closest('.deck')
  const places = useMemo(() => (q && !looksLikeUrl(q) && !/^([a-z][\w+.-]*:|#)/i.test(q) ? findPlaces(q, { slides: inDeck }) : []), [q, inDeck])
  useEffect(() => setHi(0), [q])
  useEffect(() => installCalendarSync(), [])
  const pick = (p: Place): void => {
    const b = latest.current
    setBox(null)
    if (!b.view.dom.isConnected) return
    writeLink(b.view, b.from, b.to, b.text.trim() && !b.auto ? b.text : p.label, p.href)
    b.view.focus()
  }

  const keys = (e: ReactKeyboardEvent): void => {
    if (places.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      setHi((i) => (i + (e.key === 'ArrowDown' ? 1 : places.length - 1)) % places.length)
    } else if (e.key === 'Enter' && places.length) {
      e.preventDefault()
      pick(places[hi] ?? places[0])
    } else if (e.key === 'Enter') {
      e.preventDefault()
      done(true)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      done(false)
    }
  }
  const url = box.url.trim() ? normaliseUrl(box.url) : ''
  return (
    <div ref={ref} className="popover fadein note-linkbox" data-spec-id="P5.9" style={{ left: box.left, top: box.top }} onKeyDown={keys}>
      <label className="note-linkbox-row" title="Address (a URL, DOI or arXiv id)">
        <Icon name="link" size={14} />
        <input ref={urlRef} className="fld" spellCheck={false} value={box.url} onChange={(e) => setBox({ ...box, url: e.target.value })} />
        {url && (
          <button className="btn ghost sm" title="Open in mille-X" onMouseDown={(e) => e.preventDefault()} onClick={() => openUrl(url)}>
            <Icon name="export" size={13} />
          </button>
        )}
        {box.existing && (
          <button className="btn ghost sm" title="Remove link (keep the text)" onMouseDown={(e) => e.preventDefault()} onClick={() => { setBox(null); unlink(box.view, box.existing!); box.view.focus() }}>
            <Icon name="unlink" size={13} />
          </button>
        )}
      </label>
      <label className="note-linkbox-row" title="Name shown in the note">
        <span className="note-linkbox-t">T</span>
        <input ref={textRef} className="fld" value={box.text} onChange={(e) => setBox({ ...box, text: e.target.value, auto: false })} />
        {fetching && box.auto && <span className="muted note-linkbox-busy" title="Reading the page’s title"><Icon name="hourglass" size={12} /></span>}
      </label>
      {places.length > 0 && (
        <div className="note-linkbox-places" data-spec-id="P10.5.13">
          {places.map((p, i) => (
            <div key={p.href} className={`menu-item${i === hi ? ' sel' : ''}`} onMouseEnter={() => setHi(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(p)} title={p.href}>
              <Icon name={PLACE_ICON[p.kind]} size={12} />
              <span>{p.title}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ right-click menu

const ROW: { id: string; icon: IconName; sel?: boolean }[] = [
  { id: 'notes.bold', icon: 'bold', sel: true },
  { id: 'notes.italic', icon: 'italic', sel: true },
  { id: 'notes.bullet', icon: 'list' },
  { id: 'notes.task', icon: 'tasks' },
  { id: 'notes.codeBlock', icon: 'code' },
  { id: 'notes.inlineMath', icon: 'sumin' },
  { id: 'notes.mathBlock', icon: 'sumblk' },
  { id: 'notes.imgLatex', icon: 'imgsum' }
]

function ContextMenu({ menu, close, editLink }: { menu: CtxMenu; close: () => void; editLink: (l: NoteLink) => void }): ReactNode {
  const { view, link } = menu
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: menu.x, top: menu.y })
  const toast = useStore.getState().toast
  const r = view.state.selection.main
  const sel = view.state.sliceDoc(r.from, r.to)
  const url = link ? normaliseUrl(link.url) : ''

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    setPos({ left: Math.max(6, Math.min(menu.x, window.innerWidth - width - 6)), top: menu.y + height > window.innerHeight - 6 ? Math.max(6, menu.y - height) : menu.y })
    const down = (e: MouseEvent): void => void (!el.contains(e.target as Node) && close())
    const esc = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close()
      view.focus()
    }
    window.addEventListener('mousedown', down, true)
    window.addEventListener('keydown', esc, true)
    window.addEventListener('scroll', close, true)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('mousedown', down, true)
      window.removeEventListener('keydown', esc, true)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('blur', close)
    }
  }, [])

  const go = (f: () => void) => (): void => {
    close()
    view.focus()
    f()
  }
  const cmd = (id: string) => go(() => run(id, 'mouse'))
  const copy = (): void => void api('clipboard:write', view.state.selection.ranges.map((x) => view.state.sliceDoc(x.from, x.to)).join('\n'))
  const paste = async (): Promise<void> => {
    const t = (await api<string>('clipboard:read').catch(() => '')) ?? ''
    if (!t) return
    const s = view.state.selection.main
    const over = view.state.sliceDoc(s.from, s.to)
    if (over && !/\n/.test(over) && !looksLikeUrl(over) && looksLikeUrl(t)) return writeLink(view, s.from, s.to, over, t)
    view.dispatch(view.state.replaceSelection(t), { scrollIntoView: true, userEvent: 'input.paste' })
  }
  const draft = noteDraft(view, menu.img)
  const linkLabel = link ? 'Edit link' : sel && looksLikeUrl(sel) ? 'Name this link' : sel ? 'Link this text' : 'Insert link'

  return (
    <div ref={ref} className="popover fadein note-ctx" data-spec-id="P5.10" style={pos} onMouseDown={(e) => e.preventDefault()} onContextMenu={(e) => e.preventDefault()}>
      {menu.format && (
        <>
          <div className="note-ctx-row">
            {ROW.filter((b) => !b.sel || sel).map((b) => (
              <button key={b.id} className="btn ghost sm" title={tooltip(b.id)} onClick={cmd(b.id)}>
                <Icon name={b.icon} size={15} />
              </button>
            ))}
          </div>
          <div className="note-ctx-row">
            {[1, 2, 3].map((n) => (
              <button key={n} className="btn ghost sm note-ctx-h" title={tooltip(`notes.h${n}`)} onClick={cmd(`notes.h${n}`)}>
                H{n}
              </button>
            ))}
            <button className="btn ghost sm note-ctx-h" title={tooltip('notes.h0')} onClick={cmd('notes.h0')}>
              ¶
            </button>
          </div>
          <div className="note-ctx-sep" />
        </>
      )}
      {link && (
        <>
          <Item icon="computer" label="Open in mille-X" keys="Ctrl+Click" onClick={go(() => openUrl(url))} />
          <Item icon="export" label="Open in default browser" onClick={go(() => openInDefault(url))} />
        </>
      )}
      <Item icon="link" label={linkLabel} keys={keysFor('notes.link')[0]} onClick={() => { close(); editLink(link as NoteLink) }} />
      {link && (
        <>
          <Item icon="copy" label="Copy link address" onClick={go(() => { void api('clipboard:write', url); toast('Link copied', 'ok') })} />
          <Item icon="unlink" label="Remove link" onClick={go(() => unlink(view, link))} />
        </>
      )}
      {draft && (
        <>
          <div className="note-ctx-sep" />
          <Item icon="slide" label="Add to deck…" keys={keysFor('deck.addTo')[0]} onClick={() => { close(); addToDeck(draft, menu.x, menu.y) }} />
        </>
      )}
      <div className="note-ctx-sep" />
      {sel && <Item icon="scissors" label="Cut" keys="Ctrl+X" onClick={go(() => { copy(); view.dispatch(view.state.replaceSelection(''), { userEvent: 'delete.cut' }) })} />}
      {sel && <Item icon="copy" label="Copy" keys="Ctrl+C" onClick={go(copy)} />}
      <Item icon="clipboard" label="Paste" keys="Ctrl+V" onClick={go(() => void paste())} />
    </div>
  )
}

function Item({ icon, label, keys, onClick }: { icon: IconName; label: string; keys?: string; onClick: () => void }): ReactNode {
  return (
    <div className="menu-item" onClick={onClick}>
      <Icon name={icon} size={14} />
      {label}
      {keys && <span className="keys muted">{keys.includes('Click') ? keys : keyLabel(keys)}</span>}
    </div>
  )
}
