// SH · shelf: drop zone (SH.1), cards (SH.2) with provenance hover (O4), filter (SH.3), open/search (SH.4).
import { useEffect, useState, type ReactNode } from 'react'
import { useStore } from '@/state/store'
import { tooltip } from '@/commands/registry'
import { isTyping } from '@/commands/keyboard'
import { Keys, Menu, Seg, useWindowSize } from '@/components/ui'
import type { Clip } from '@shared/types'
import { TAG_COLOURS } from '@/components/colours'
import { useData } from '@/state/data'
import { Icon, useWords } from '@/components/icons'
import { draftFromClip } from '@/state/tickets'

const FILTERS = ['All', 'Text', 'Images', 'Code', 'Links', 'From phone'] as const
const match = (c: Clip, f: string): boolean =>
  f === 'All' || (f === 'Text' && ['TEXT', 'CLAUDE', 'MATH'].includes(c.tag)) || (f === 'Images' && c.tag === 'IMG') || (f === 'Code' && c.tag === 'CODE') || (f === 'Links' && ['LINK', 'VIDEO'].includes(c.tag)) || (f === 'From phone' && (c.device === 'phone' || c.device === 'ipad'))

const isNew = (c: Clip): boolean => Date.now() - Date.parse(c.created) < 60_000
const when = (c: Clip): string => {
  const d = new Date(c.created)
  return d.toDateString() === new Date().toDateString() ? d.toTimeString().slice(0, 5) : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

export function Shelf(): ReactNode {
  const shelf = useData((s) => s.data?.shelf ?? [])
  const open = useStore((s) => s.shelfOpen)
  const words = useWords()
  const filter = useStore((s) => s.shelfFilter)
  const q = useStore((s) => s.shelfQuery)
  const [over, setOver] = useState(false)
  const set = useStore.setState
  const { w } = useWindowSize()
  const cards = [...shelf.filter((c) => c.pinned), ...shelf.filter((c) => !c.pinned)].filter((c) => match(c, filter) && (!q || (c.text + c.src).toLowerCase().includes(q.toLowerCase())))

  // Ctrl+Shift+V opens the shelf; 1–9 then pastes that card (copies it and closes).
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (useStore.getState().overlay || isTyping(e.target) || e.ctrlKey || e.altKey) return
      const n = Number(e.key)
      if (n >= 1 && n <= 9 && cards[n - 1]) {
        e.preventDefault()
        e.stopPropagation()
        if (window.millex) void window.millex.invoke('clipboard:write', cards[n - 1].text)
        else navigator.clipboard?.writeText(cards[n - 1].text)
        useStore.getState().toast(`Pasted card ${n}: ${cards[n - 1].text.slice(0, 40)}…`, 'ok')
        set({ shelfOpen: false })
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, cards, set])

  return (
    <div className="shelf" data-spec-id="SH" style={{ height: open ? 'min(260px, 38vh)' : 62 }}>
      <div className="shelf-bar">
        <div
          className={`shelf-drop${over ? ' over' : ''}`}
          data-spec-id="SH.1"
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            const text = e.dataTransfer.getData('text/plain') || e.dataTransfer.files[0]?.name
            if (text) useStore.getState().addClip({ tag: /^https?:/.test(text) ? 'LINK' : 'TEXT', text, src: 'Dropped' })
          }}
          title={tooltip('shelf.paste')}
        >
          {words ? 'Drop here' : <Icon name="tray" size={15} />}
          <Keys k="Ctrl+Shift+V" style={{ transform: 'scale(.85)' }} />
        </div>
        {!open ? (
          <div className="shelf-cards" data-spec-id="SH.2">
            {cards.length === 0 && <span className="muted" style={{ fontSize: 12, alignSelf: 'center' }}>Nothing on the shelf yet · Ctrl+Shift+C clips a selection; copies inside mille-X land here too</span>}
            {cards.map((c) => (
              <Card key={c.id} c={c} />
            ))}
          </div>
        ) : (
          <div className="row-flex grow">
            <strong style={{ fontSize: 13 }}>Shelf · {shelf.length} clips</strong>
            <input className="fld" style={{ maxWidth: 280, padding: '5px 10px' }} placeholder="Search clips…" value={q} onChange={(e) => set({ shelfQuery: e.target.value })} />
            <span className="muted" style={{ fontSize: 11 }}>Press 1–9 to paste · hover to see where it came from · drag into any pane</span>
          </div>
        )}
        {words && (w >= 1500 || open) ? (
          <Seg spec="SH.3" options={FILTERS} value={filter as (typeof FILTERS)[number]} onChange={(f) => set({ shelfFilter: f })} />
        ) : (
          <Menu
            align="right"
            width={160}
            trigger={(o) => (
              <button className={`btn icon${filter !== 'All' ? ' on' : ''}`} data-spec-id="SH.3" title={`Show: ${filter}`} onClick={o}>
                {words ? `${filter} ▾` : <Icon name="funnel" size={15} />}
              </button>
            )}
          >
            {(close) => FILTERS.map((f) => <div key={f} className={`menu-item${f === filter ? ' sel' : ''}`} onClick={() => { set({ shelfFilter: f }); close() }}>{f}</div>)}
          </Menu>
        )}
        <button className="btn" data-spec-id="SH.4" title={tooltip('shelf.toggle')} onClick={() => set({ shelfOpen: !open })}>
          {words ? (open ? 'Close ▾' : 'Open shelf ▴') : <span className="ic-text"><Icon name="tray" size={15} /><span className="muted">{open ? '▾' : '▴'}</span></span>}
        </button>
      </div>
      {open && (
        <div className="shelf-open">
          <div className="shelf-grid">
            {cards.map((c, i) => (
              <Card key={c.id} c={c} n={i < 9 ? i + 1 : undefined} />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function Card({ c, n }: { c: Clip; n?: number }): ReactNode {
  const hover = useStore((s) => s.hoverClip?.id === c.id)
  const s = useStore.getState
  const send = (to: string): void => {
    if (to === 'Ticket') s().open({ id: 'newTicket', props: { draft: draftFromClip(c) } })
    else if (to === 'Note') s().dropClip('notes', c.id)
    else if (to === 'Claude Code') s().dropClip('claude', c.id)
    else if (to === 'Map') s().dropClip('library', c.id)
    else s().toast(`Sent to ${to}`, 'ok')
  }
  return (
    <div
      className={`clip-card${isNew(c) ? ' new' : ''}${hover ? ' hot' : ''}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/millex-clip', c.id)
        e.dataTransfer.setData('text/plain', c.text)
        useStore.setState({ hoverClip: null })
      }}
      onMouseEnter={() => useStore.setState({ hoverClip: c })}
      onMouseLeave={() => useStore.setState({ hoverClip: null })}
      onClick={() => {
        if (window.millex) void window.millex.invoke('clipboard:write', c.text)
        else navigator.clipboard?.writeText(c.text)
        s().toast('Copied to the clipboard', 'ok')
      }}
      title={`${c.text}\n${c.src} · ${when(c)}\nclick: copy · drag: into a pane · hover: see the source`}
    >
      {n && <span className="k num">{n}</span>}
      {c.pinned && <span className="pinmark"><Icon name="pin" size={11} /></span>}
      {c.tag === 'IMG' && c.locator ? <img src={`millex-file://local/${encodeURIComponent(c.locator)}`} style={{ width: 34, height: 34, objectFit: 'cover', borderRadius: 5, flexShrink: 0 }} /> : <span className="tag" style={{ color: TAG_COLOURS[c.tag] }}>{c.tag}</span>}
      <div className="txt">
        <span>{c.text}</span>
        <span className="src">{c.src}{c.device && c.device !== 'laptop' ? ` · from ${c.device}` : ''} · {when(c)}</span>
      </div>
      <div className="acts" onClick={(e) => e.stopPropagation()}>
        <button className="btn sm ghost" title={c.pinned ? 'Unpin' : 'Pin (never ages out)'} onClick={() => s().togglePinClip(c.id)}><Icon name="pin" size={13} /></button>
        <Menu
          align="right"
          width={200}
          trigger={(open) => (
            <button className="btn sm ghost" title="Send to…" onClick={open}><Icon name="send" size={13} /></button>
          )}
        >
          {(close) => (
            <>
              <div className="grp">Send to</div>
              {c.locator && /\.(jpg|m4a|webm|ogg)$/i.test(c.locator) && <div className="menu-item" onClick={() => { void window.millex?.invoke('shell:openPath', c.locator); close() }}>{c.tag === 'IMG' ? 'Open photo' : 'Play voice note'}</div>}
              {c.locator && /:\d+$/.test(c.locator) && c.srcPane === 'code' && (
                <div className="menu-item" onClick={() => { const m = c.locator!.match(/^(.*):(\d+)$/)!; void window.millex?.invoke('code:openVSCode', m[1], Number(m[2])); close() }}>Open in VS Code at the line</div>
              )}
              {['Ticket', 'Note', 'Map', 'Claude Code', 'claude.ai', 'iPad', 'Phone'].map((t) => (
                <div key={t} className="menu-item" onClick={() => { send(t); close() }}>{t}</div>
              ))}
              <div className="menu-item" style={{ color: '#FF8A8A' }} onClick={() => { s().removeClip(c.id); close() }}>Remove</div>
            </>
          )}
        </Menu>
      </div>
    </div>
  )
}
