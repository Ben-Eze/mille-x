// SH · Clipboard history (Ctrl+Shift+V anywhere): your recent copies in mille-X and anything pinned, at the cursor.
// 1–9 or Enter pastes (plain text, into whatever had focus, embedded pages included); typing filters (SH.4); hover a row
// and its source glows (O4); drag a row into a pane; pin keeps it (SH.3). Nothing stays on screen in between.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Clip } from '@shared/types'
import { useStore } from '@/state/store'
import { api, useData } from '@/state/data'
import { pastePlainNext } from '@/state/clips'
import { TAG_COLOURS } from '@/components/colours'
import { Icon } from '@/components/icons'
import { shortWhen } from '@shared/when'

const W = 440

export function ClipHistory(): ReactNode {
  const shelf = useData((s) => s.data?.shelf ?? [])
  const keep = useData((s) => s.research.historySize)
  const s = useStore.getState
  const [q, setQ] = useState(String(useStore.getState().overlay?.props?.q ?? ''))
  const [sel, setSel] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  // What had focus when the history opened: the paste goes back there (an embedded page if the app had no focus).
  const back = useRef<{ el: HTMLElement | null; intoPage: boolean; at: { x: number; y: number } } | null>(null)
  if (!back.current) {
    const el = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null
    const r = (window.getSelection()?.rangeCount ? window.getSelection()!.getRangeAt(0).getBoundingClientRect() : null) ?? el?.getBoundingClientRect()
    const ok = r && (r.width || r.height || r.left)
    back.current = { el, intoPage: !el || !document.hasFocus(), at: ok ? { x: r.left, y: r.bottom + 6 } : { x: window.innerWidth / 2 - W / 2, y: window.innerHeight * 0.18 } }
  }
  const list = useMemo(() => {
    const pinned = shelf.filter((c) => c.pinned)
    const recent = shelf.filter((c) => !c.pinned).slice(0, keep)
    const all = [...pinned, ...recent]
    const t = q.trim().toLowerCase()
    return t ? all.filter((c) => (c.text + ' ' + c.src).toLowerCase().includes(t)) : all
  }, [shelf, keep, q])
  useEffect(() => setSel((i) => Math.min(i, Math.max(0, list.length - 1))), [list.length])
  useEffect(() => input.current?.focus(), [])

  const close = (): void => {
    useStore.setState({ hoverClip: null })
    s().closeOverlay()
    back.current?.el?.focus()
  }
  const paste = async (c: Clip): Promise<void> => {
    const into = back.current
    await api('clipboard:write', c.text)
    close()
    pastePlainNext()
    setTimeout(() => void api('clipboard:paste', !!into?.intoPage), 20)
  }

  const onKey = (e: React.KeyboardEvent): void => {
    const n = Number(e.key)
    if (!q && !e.ctrlKey && !e.altKey && n >= 1 && n <= 9) {
      e.preventDefault()
      if (list[n - 1]) void paste(list[n - 1])
      return
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setSel((i) => Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))))
    } else if (e.key === 'Enter' && list[sel]) {
      e.preventDefault()
      void paste(list[sel])
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
    } else if (e.key.toLowerCase() === 'p' && e.ctrlKey && list[sel]) {
      e.preventDefault()
      s().togglePinClip(list[sel].id)
    } else if (e.key === 'Delete' && list[sel]) {
      e.preventDefault()
      s().removeClip(list[sel].id)
    }
  }

  const at = back.current.at
  const left = Math.max(8, Math.min(at.x, window.innerWidth - W - 8))
  const top = Math.max(48, Math.min(at.y, window.innerHeight - 420))
  return (
    <>
      <div style={{ position: 'fixed', inset: 0, zIndex: 70 }} onMouseDown={close} />
      <div className="overlay fadein clip-hist" data-spec-id="SH.1" style={{ position: 'fixed', left, top, width: W, padding: 6, zIndex: 71 }} onKeyDown={onKey}>
        <div className="row-flex" style={{ padding: '2px 6px 6px', gap: 6 }} data-spec-id="SH.4">
          <span className="muted" style={{ display: 'grid' }}><Icon name="clipboard" size={14} /></span>
          <input ref={input} className="clip-hist-q" value={q} onChange={(e) => { setQ(e.target.value); setSel(0) }} aria-label="Filter the clipboard history" />
        </div>
        <div className="clip-hist-list" data-spec-id="SH.2">
          {list.map((c, i) => (
            <div
              key={c.id}
              className={`clip-row${i === sel ? ' cur' : ''}`}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('text/millex-clip', c.id)
                e.dataTransfer.setData('text/plain', c.text)
                useStore.setState({ hoverClip: null })
                setTimeout(close)
              }}
              onMouseEnter={() => { setSel(i); useStore.setState({ hoverClip: c }) }}
              onMouseLeave={() => useStore.setState({ hoverClip: null })}
              onClick={() => void paste(c)}
              title={`${c.text.slice(0, 600)}\n\n${c.src}`}
            >
              {i < 9 && !q ? <span className="kc">{i + 1}</span> : <span />}
              {c.tag === 'IMG' && c.locator ? <img src={`millex-file://local/${encodeURIComponent(c.locator)}`} className="clip-thumb" /> : <span className="clip-tag" style={{ color: TAG_COLOURS[c.tag] }}>{c.tag}</span>}
              <span className="clip-txt">
                <span>{c.text.replace(/\s+/g, ' ')}</span>
                <span className="src">{c.src}{c.device && c.device !== 'laptop' ? ` · ${c.device === 'ipad' ? 'iPad' : 'phone'}` : ''} · {shortWhen(c.created, new Date())}</span>
              </span>
              <button className={`btn sm ghost icon${c.pinned ? ' on' : ''}`} title={c.pinned ? 'Unpin · Ctrl+P' : 'Pin: never ages out · Ctrl+P'} data-spec-id="SH.3" onClick={(e) => { e.stopPropagation(); s().togglePinClip(c.id) }}>
                <Icon name="pin" size={13} />
              </button>
            </div>
          ))}
          {!list.length && <div className="muted" style={{ padding: '14px 10px', fontSize: 12 }}>{q ? 'No copies match' : 'Copies you make in mille-X appear here, with where they came from'}</div>}
        </div>
      </div>
    </>
  )
}
