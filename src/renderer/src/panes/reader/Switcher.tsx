// P4.8 · Paper switcher: the Reader's title is a button; it opens a searchable list of this project's papers, always
// most recently opened first (Item.opened, falling back to the trail). Ctrl+O (reader.switch) opens it from anywhere.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Item } from '@shared/types'
import { openedTimes, byLastOpened } from '@shared/opened'
import { pastWhen, whenLabel } from '@shared/when'
import { authorsShort, paneFor, shortLabel, useData } from '@/state/data'
import { tooltip } from '@/commands/registry'
import { Icon } from '@/components/icons'
import { onCtx } from '@/components/ContextMenu'
import { renameItem } from '@/components/RenameItem'

export const SWITCH_EVENT = 'millex:reader-switch'

export function PaperSwitcher({ it, mine, onPick }: { it: Item; mine: () => boolean; onPick: (it: Item, newCopy: boolean) => void }): ReactNode {
  const btn = useRef<HTMLButtonElement>(null)
  const [rect, setRect] = useState<DOMRect | null>(null)
  const open = (): void => setRect(btn.current?.getBoundingClientRect() ?? null)
  const mineRef = useRef(mine)
  mineRef.current = mine
  useEffect(() => {
    const on = (): void => {
      if (mineRef.current()) open()
    }
    window.addEventListener(SWITCH_EVENT, on)
    return () => window.removeEventListener(SWITCH_EVENT, on)
  }, [])
  return (
    <>
      <button
        ref={btn}
        className="paper-switch"
        data-spec-id="P4.8"
        title={`${it.title}\nSwitch paper · ${tooltip('reader.switch')} · double-click or right-click: rename`}
        aria-label="Switch paper"
        aria-haspopup="listbox"
        aria-expanded={!!rect}
        onClick={() => (rect ? setRect(null) : open())}
        onDoubleClick={() => {
          setRect(null)
          renameItem(it.id, btn.current)
        }}
        onContextMenu={onCtx(() => [{ icon: 'pencil', label: 'Rename', hint: 'F2 · double-click', run: () => renameItem(it.id, btn.current) }], 'P2.7')}
      >
        <strong>{shortLabel(it)}</strong>
        <Icon name="down" size={12} />
      </button>
      {rect && <SwitchList at={rect} current={it.id} onClose={() => setRect(null)} onPick={(x, copy) => { setRect(null); onPick(x, copy) }} />}
    </>
  )
}

function SwitchList({ at, current, onClose, onPick }: { at: DOMRect; current: string; onClose: () => void; onPick: (it: Item, newCopy: boolean) => void }): ReactNode {
  const data = useData((s) => s.data)
  const [q, setQ] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const times = useMemo(() => openedTimes(data?.allItems ?? [], data?.trails), [data])
  const papers = useMemo(() => (data?.items ?? []).filter((i) => paneFor(i) === 'reader').sort(byLastOpened(times)), [data, times])
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const rows = words.length ? papers.filter((i) => { const h = `${i.title} ${i.authors.join(' ')} ${i.key ?? ''} ${i.year ?? ''} ${i.tags.join(' ')}`.toLowerCase(); return words.every((w) => h.includes(w)) }) : papers
  const now = new Date()
  // Like Alt+Tab: with no query, Enter goes back to the paper opened before this one.
  const first = !words.length && rows[0]?.id === current && rows.length > 1 ? 1 : 0
  const [sel, setSel] = useState(first)

  useEffect(() => setSel(first), [q])
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${sel}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [sel])
  useEffect(() => {
    const away = (e: MouseEvent): void => {
      if (!box.current?.contains(e.target as Node)) onClose()
    }
    window.addEventListener('mousedown', away)
    return () => window.removeEventListener('mousedown', away)
  }, [onClose])

  const onKey = (e: React.KeyboardEvent): void => {
    if (e.key === 'ArrowDown') setSel((s) => Math.min(rows.length - 1, s + 1))
    else if (e.key === 'ArrowUp') setSel((s) => Math.max(0, s - 1))
    else if (e.key === 'PageDown') setSel((s) => Math.min(rows.length - 1, s + 8))
    else if (e.key === 'PageUp') setSel((s) => Math.max(0, s - 8))
    else if (e.key === 'Enter' && rows[sel]) onPick(rows[sel], e.shiftKey)
    else if (e.key === 'Escape') onClose()
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  const width = Math.min(440, window.innerWidth - 16)
  const left = Math.max(8, Math.min(window.innerWidth - width - 8, at.left))
  return (
    <div ref={box} className="popover fadein paper-switch-pop" data-spec-id="P4.8" role="dialog" aria-label="Switch paper" style={{ left, top: at.bottom + 4, width }}>
      <div className="row-flex" style={{ gap: 6, padding: '2px 4px 6px' }}>
        <Icon name="search" size={13} />
        <input
          className="fld grow"
          autoFocus
          placeholder="Find a paper"
          aria-label="Find a paper"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKey}
          style={{ padding: '4px 8px' }}
        />
      </div>
      <div ref={list} className="scroll" role="listbox" style={{ maxHeight: Math.max(160, Math.min(420, window.innerHeight - at.bottom - 70)) }}>
        {rows.length === 0 && <div className="muted" style={{ padding: '8px 10px', fontSize: 12 }}>{papers.length ? 'No match' : 'No PDFs in this project yet'}</div>}
        {rows.map((r, i) => {
          const t = times.get(r.id)
          return (
            <div
              key={r.id}
              data-i={i}
              role="option"
              aria-selected={i === sel}
              className={`menu-item paper-row${i === sel ? ' sel' : ''}${r.id === current ? ' cur' : ''}`}
              title={`${r.title}\nEnter: open · Shift+Enter or Shift+click: open in a new copy beside`}
              onMouseEnter={() => setSel(i)}
              onClick={(e) => onPick(r, e.shiftKey)}
              onAuxClick={(e) => e.button === 1 && onPick(r, true)}
            >
              <span className="col-flex grow" style={{ minWidth: 0, gap: 1 }}>
                <span className="ellipsis">{r.title}</span>
                <span className="muted ellipsis" style={{ fontSize: 11 }}>{authorsShort(r)}{r.year ? ` ${r.year}` : ''}{r.page && r.pages ? ` · p.${r.page}/${r.pages}` : ''}</span>
              </span>
              {r.id === current ? <span className="chip" style={{ fontSize: 10 }}>open</span> : t && <span className="muted" style={{ fontSize: 11 }} title={`Last opened ${whenLabel(t, now)}`}>{pastWhen(t, now)}</span>}
            </div>
          )
        })}
      </div>
    </div>
  )
}
