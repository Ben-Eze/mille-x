// P5.1 · the notes list: a toolbar (hide the list, new note, daily note, new folder, Sort by), the filter, the folders
// and notes as a tree, and Recently deleted. Folders are real folders in notes\; Sort by › Custom keeps the order you
// drag notes and folders into (notes\.order.json). Dragging onto a folder moves into it, in any order.
import { useRef, useState, type CSSProperties, type DragEvent, type MouseEvent, type ReactNode } from 'react'
import type { NoteMeta } from '@shared/types'
import type { NoteSort, PaneStates } from '@/state/store'
import { tooltip } from '@/commands/registry'
import { api } from '@/state/data'
import { Menu } from '@/components/ui'
import { Icon } from '@/components/icons'
import { onCtx } from '@/components/ContextMenu'

type St = PaneStates['notes']
type Entry = { kind: 'folder'; path: string } | { kind: 'note'; note: NoteMeta }
type Where = 'before' | 'after' | 'in'

export const parentOf = (rel: string): string => (rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '')
const baseOf = (rel: string): string => rel.slice(rel.lastIndexOf('/') + 1)
const pathOf = (e: Entry): string => (e.kind === 'folder' ? e.path : e.note.name)
/** an entry as notes\.order.json lists it: a note's file name, a folder's name + '/' */
const keyOf = (e: Entry): string => (e.kind === 'folder' ? `${baseOf(e.path)}/` : baseOf(e.note.name))

const SORTS: { id: NoteSort; label: string }[] = [
  { id: 'name', label: 'Name' },
  { id: 'created', label: 'Date created' },
  { id: 'edited', label: 'Last edited' },
  { id: 'custom', label: 'Custom (drag to reorder)' }
]

/** One folder's contents in the list's order. Name sorts A→Z, dates newest first; Reverse flips that. Folders come
 *  first (by name), except in Custom, where everything is where it was dragged (new, unplaced ones first). */
function sorted(entries: Entry[], sort: NoteSort, rev: boolean, order: string[]): Entry[] {
  const byName = (a: Entry, b: Entry): number => (a.kind === 'folder' ? baseOf(a.path) : a.note.title).localeCompare(b.kind === 'folder' ? baseOf(b.path) : b.note.title, undefined, { numeric: true, sensitivity: 'base' })
  const date = (e: Entry, k: 'created' | 'updated'): string => (e.kind === 'note' ? e.note[k] : '')
  if (sort === 'custom') {
    const at = new Map(order.map((k, i) => [k, i]))
    const loose = entries.filter((e) => !at.has(keyOf(e))).sort((a, b) => (a.kind !== b.kind ? (a.kind === 'folder' ? -1 : 1) : a.kind === 'folder' ? byName(a, b) : date(b, 'updated').localeCompare(date(a, 'updated'))))
    return [...loose, ...entries.filter((e) => at.has(keyOf(e))).sort((a, b) => at.get(keyOf(a))! - at.get(keyOf(b))!)]
  }
  const cmp = sort === 'name' ? byName : (a: Entry, b: Entry): number => date(b, sort === 'created' ? 'created' : 'updated').localeCompare(date(a, sort === 'created' ? 'created' : 'updated'))
  const dir = rev ? -1 : 1
  const folders = entries.filter((e) => e.kind === 'folder').sort((a, b) => byName(a, b) * (sort === 'name' ? dir : 1))
  return [...folders, ...entries.filter((e) => e.kind === 'note').sort((a, b) => cmp(a, b) * dir)]
}

export interface NoteListProps {
  st: St
  set: (p: Partial<St>) => void
  notes: NoteMeta[]
  folders: string[]
  order: Record<string, string[]>
  /** the open note */
  name: string
  trashCount: number
  newNote: (folder: string) => void
  daily: () => void
  beside: (n: NoteMeta) => void
  remove: (n: NoteMeta) => void
  noteMenu: (n: NoteMeta) => (e: MouseEvent) => void
  openTrash: () => void
  /** writes the open note's unsaved text now (before it moves) */
  flush: () => Promise<void>
}

export function NoteList(p: NoteListProps): ReactNode {
  const { st, set, notes, folders, order, name } = p
  const [q, setQ] = useState('')
  const [renaming, setRenaming] = useState<string | null>(null)
  const [over, setOver] = useState<{ path: string; where: Where } | null>(null)
  const drag = useRef<Entry | null>(null)
  const sort = st.sort ?? 'edited'
  const rev = !!st.rev && sort !== 'custom'
  const closed = new Set(st.closed ?? [])
  const target = ((f) => (folders.includes(f) ? f : ''))(st.folder ?? parentOf(name)) // where New note / New folder go
  const custom = sort === 'custom'

  const children = (folder: string): Entry[] =>
    sorted(
      [...folders.filter((f) => parentOf(f) === folder).map((path): Entry => ({ kind: 'folder', path })), ...notes.filter((n) => parentOf(n.name) === folder).map((note): Entry => ({ kind: 'note', note }))],
      sort,
      rev,
      order[folder] ?? []
    )
  const count = (folder: string): number => notes.filter((n) => n.name.startsWith(`${folder}/`)).length
  const toggle = (path: string): void => set({ closed: closed.has(path) ? [...closed].filter((c) => c !== path) : [...closed, path] })

  const newFolder = async (parent: string): Promise<void> => {
    const f = await api<string>('notes:mkdir', parent, 'New folder')
    set({ folder: f, closed: [...closed].filter((c) => c !== parent) })
    setRenaming(f)
  }
  const rename = async (from: string, to: string): Promise<void> => {
    setRenaming(null)
    const t = to.trim()
    if (!t || t === baseOf(from)) return
    const parent = parentOf(from)
    await moveFolder(from, parent ? `${parent}/${t}` : t)
  }
  const moveFolder = async (from: string, to: string): Promise<string> => {
    try {
      const at = await api<string>('notes:moveFolder', from, to)
      const re = (x: string): string => (x === from ? at : x.startsWith(`${from}/`) ? at + x.slice(from.length) : x)
      set({ folder: re(st.folder ?? ''), closed: [...closed].map(re), ...(name.startsWith(`${from}/`) ? { note: at + name.slice(from.length) } : {}) })
      return at
    } catch (e) {
      alert(String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
      return from
    }
  }
  const deleteFolder = async (path: string): Promise<void> => {
    const n = count(path)
    if (n && !confirm(`Delete the folder “${baseOf(path)}”? Its ${n} note${n > 1 ? 's go' : ' goes'} to Recently deleted.`)) return
    await p.flush()
    await api('notes:deleteFolder', path)
    if (target === path || target.startsWith(`${path}/`)) set({ folder: parentOf(path) })
  }
  const folderMenu = (path: string) =>
    onCtx(() => [
      { icon: 'newnote', label: 'New note here', run: () => p.newNote(path) },
      { icon: 'newfolder', label: 'New folder here', run: () => void newFolder(path) },
      { icon: 'pencil', label: 'Rename', run: () => setRenaming(path) },
      { icon: 'bin', label: 'Delete folder', danger: true, run: () => void deleteFolder(path) }
    ], 'P5.1')

  // ---------------------------------------------------------------- drag and drop: move into a folder, or reorder
  const mine = (e: DragEvent): boolean => e.dataTransfer.types.includes('text/millex-note-entry') && !!drag.current
  /** can't drop a folder into itself or a folder inside it */
  const allowed = (dest: string): boolean => drag.current?.kind !== 'folder' || (dest !== drag.current.path && !dest.startsWith(`${drag.current.path}/`))
  const destOf = (t: Entry | null, where: Where): string => (!t ? '' : where === 'in' && t.kind === 'folder' ? t.path : parentOf(pathOf(t)))
  const onOver = (t: Entry) => (e: DragEvent): void => {
    if (!mine(e)) return
    e.stopPropagation() // not the list's own drop (to the top level) when this row refuses it
    const r = e.currentTarget.getBoundingClientRect()
    const y = (e.clientY - r.top) / r.height
    const where: Where = t.kind === 'folder' ? (custom && y < 0.25 ? 'before' : custom && y > 0.75 && closed.has(t.path) ? 'after' : 'in') : custom ? (y < 0.5 ? 'before' : 'after') : 'in'
    if (!allowed(destOf(t, where)) || pathOf(t) === pathOf(drag.current!)) return setOver(null)
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (over?.path !== pathOf(t) || over.where !== where) setOver({ path: pathOf(t), where })
  }
  const drop = async (t: Entry | null, where: Where): Promise<void> => {
    const d = drag.current
    drag.current = null
    setOver(null)
    if (!d || (t && pathOf(t) === pathOf(d))) return
    const dest = destOf(t, where)
    if (!allowed(dest)) return
    let key = keyOf(d)
    if (d.kind === 'note' && parentOf(d.note.name) !== dest) {
      if (d.note.name === name) await p.flush()
      const moved = await api<string>('notes:move', d.note.name, dest)
      if (d.note.name === name) set({ note: moved, folder: dest })
      key = baseOf(moved)
    } else if (d.kind === 'folder' && parentOf(d.path) !== dest) {
      if (name.startsWith(`${d.path}/`)) await p.flush()
      key = `${baseOf(await moveFolder(d.path, dest ? `${dest}/${baseOf(d.path)}` : baseOf(d.path)))}/`
    }
    if (dest && closed.has(dest)) set({ closed: [...closed].filter((c) => c !== dest) })
    if (!custom || !t || where === 'in') return
    // Custom: write this folder's whole order, with the dragged entry where it was dropped
    const keys = children(dest).map(keyOf).filter((k) => k !== keyOf(d) && k !== key)
    const i = keys.indexOf(keyOf(t))
    keys.splice(where === 'after' ? i + 1 : i, 0, key)
    await api('notes:setOrder', dest, keys)
  }
  const dragProps = (t: Entry) => ({
    draggable: renaming !== pathOf(t),
    onDragStart: (e: DragEvent): void => {
      drag.current = t
      e.dataTransfer.setData('text/millex-note-entry', pathOf(t))
      if (t.kind === 'note') {
        // also a card when dropped into a note (P5.14)
        e.dataTransfer.setData('text/millex-note', t.note.title)
        e.dataTransfer.setData('text/plain', `[[${t.note.title}]]`)
      }
      e.dataTransfer.effectAllowed = 'copyMove'
    },
    onDragEnd: (): void => {
      drag.current = null
      setOver(null)
    },
    onDragOver: onOver(t),
    onDragLeave: (e: DragEvent): void => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver((o) => (o?.path === pathOf(t) ? null : o))
    },
    onDrop: (e: DragEvent): void => {
      if (!mine(e)) return
      e.preventDefault()
      e.stopPropagation()
      void drop(t, over?.path === pathOf(t) ? over.where : 'in')
    }
  })
  const line = (path: string): CSSProperties =>
    over?.path !== path ? {} : over.where === 'in' ? { background: 'var(--bg-sel)', boxShadow: 'inset 0 0 0 1px var(--accent)' } : { boxShadow: `inset 0 ${over.where === 'before' ? 2 : -2}px 0 var(--accent)` }

  const day = (iso: string): string => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const noteRow = (n: NoteMeta, depth: number, showFolder = false): ReactNode => (
    <div
      key={n.name}
      className={`list-row${n.name === name ? ' sel' : ''}`}
      style={{ gap: 4, padding: `6px 4px 6px ${9 + depth * 14}px`, ...line(n.name) }}
      title="Click: open · Shift+click or middle-click: open in a new Notes beside · drag: move or reorder; into a note: its card"
      {...dragProps({ kind: 'note', note: n })}
      onClick={(e) => (e.shiftKey ? p.beside(n) : set({ note: n.name, folder: parentOf(n.name) }))}
      onAuxClick={(e) => e.button === 1 && p.beside(n)}
      onContextMenu={p.noteMenu(n)}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
        <span style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>{n.title}</span>
        <span className="muted" style={{ fontSize: 10, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {day(sort === 'created' ? n.created : n.updated)}
          {showFolder && parentOf(n.name) ? ` · ${parentOf(n.name)}` : ''}
        </span>
      </div>
      <button className="btn sm ghost row-del" title="Delete this note" onClick={(e) => { e.stopPropagation(); p.remove(n) }}>×</button>
    </div>
  )
  const folderRow = (path: string, depth: number): ReactNode => {
    const open = !closed.has(path)
    return (
      <div key={`${path}/`}>
        <div
          className="list-row"
          data-spec-id="P5.1"
          style={{ gap: 5, padding: `5px 6px 5px ${5 + depth * 14}px`, ...line(path) }}
          title="Click: open or fold · drag: move or reorder · right-click: new note here, rename, delete"
          {...dragProps({ kind: 'folder', path })}
          onClick={() => {
            if (renaming === path) return
            set({ folder: path })
            toggle(path)
          }}
          onContextMenu={folderMenu(path)}
        >
          <span style={{ display: 'inline-flex', transform: open ? undefined : 'rotate(-90deg)', transition: 'transform .12s', color: 'var(--muted)' }}><Icon name="down" size={11} /></span>
          <span style={{ display: 'inline-flex', color: target === path ? 'var(--accent)' : 'var(--text-2)' }}><Icon name="folder" size={14} /></span>
          {renaming === path ? (
            <input
              className="fld grow"
              autoFocus
              defaultValue={baseOf(path)}
              style={{ padding: '1px 5px', fontSize: 13, minWidth: 0 }}
              onFocus={(e) => e.currentTarget.select()}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void rename(path, e.currentTarget.value)
                if (e.key === 'Escape') setRenaming(null)
                e.stopPropagation()
              }}
              onBlur={(e) => void rename(path, e.currentTarget.value)}
            />
          ) : (
            <span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 500 }}>{baseOf(path)}</span>
          )}
          <span className="muted" style={{ fontSize: 10.5 }}>{count(path) || ''}</span>
        </div>
        {open && tree(path, depth + 1)}
      </div>
    )
  }
  const tree = (folder: string, depth: number): ReactNode[] => children(folder).map((e) => (e.kind === 'folder' ? folderRow(e.path, depth) : noteRow(e.note, depth)))

  const ql = q.trim().toLowerCase()
  const matches = ql ? sorted(notes.filter((n) => n.title.toLowerCase().includes(ql) || n.name.toLowerCase().includes(ql)).map((note): Entry => ({ kind: 'note', note })), custom ? 'edited' : sort, rev, []) : []
  const where = target ? ` (in ${baseOf(target)})` : ''

  return (
    <>
      <div className="row-flex" data-spec-id="P5.1" style={{ gap: 1, marginBottom: 6 }}>
        <button className="btn sm ghost on" title={tooltip('notes.list')} onClick={() => set({ list: false })}>☰</button>
        <button className="btn sm ghost" title={`New note${where}`} onClick={() => p.newNote(target)}><Icon name="newnote" size={15} /></button>
        <button className="btn sm ghost" title="Today's daily note" onClick={p.daily}><Icon name="calendar" size={15} /></button>
        <button className="btn sm ghost" title={`New folder${where}`} onClick={() => void newFolder(target)}><Icon name="newfolder" size={15} /></button>
        <span className="grow" />
        <Menu
          align="right"
          width={210}
          trigger={(o) => (
            <button className={`btn sm ghost${sort !== 'edited' || rev ? ' on' : ''}`} title={`Sort by: ${SORTS.find((s) => s.id === sort)!.label}${rev ? ', reversed' : ''}`} onClick={o}>
              <Icon name="sort" size={15} /> <span className="muted">▾</span>
            </button>
          )}
        >
          {(close) => (
            <>
              <div className="muted" style={{ fontSize: 11, padding: '4px 10px 2px' }}>Sort by</div>
              {SORTS.map((s) => (
                <div key={s.id} className={`menu-item${sort === s.id ? ' on' : ''}`} onClick={() => { set({ sort: s.id }); close() }}>
                  <span style={{ width: 14, display: 'inline-block' }}>{sort === s.id ? '✓' : ''}</span>{s.label}
                </div>
              ))}
              <div style={{ height: 1, background: 'var(--line)', margin: '4px 2px' }} />
              <div className={`menu-item${rev ? ' on' : ''}`} style={custom ? { opacity: 0.45, pointerEvents: 'none' } : undefined} onClick={() => set({ rev: !st.rev })}>
                <span style={{ width: 14, display: 'inline-block' }}>{rev ? '✓' : ''}</span>Reverse order
              </div>
            </>
          )}
        </Menu>
      </div>
      <input className="fld" placeholder="Filter notes" value={q} onChange={(e) => setQ(e.target.value)} style={{ padding: '4px 8px', marginBottom: 6 }} />
      <div
        className="col-flex"
        style={{ gap: 2, flex: '1 0 auto', minHeight: 40 }}
        onClick={(e) => e.target === e.currentTarget && set({ folder: '' })}
        onDragOver={(e) => {
          if (!mine(e)) return
          e.preventDefault()
          setOver(null)
        }}
        onDrop={(e) => {
          if (!mine(e)) return
          e.preventDefault()
          void drop(null, 'in') // on the empty space below: to the top level
        }}
      >
        {ql ? matches.map((e) => e.kind === 'note' && noteRow(e.note, 0, true)) : tree('', 0)}
      </div>
      <div className="list-row" data-spec-id="P5.1" style={{ marginTop: 6, padding: '7px 9px', gap: 7, fontSize: 12, color: 'var(--text-2)' }} title="Deleted notes, kept for 30 days: restore or delete for good" onClick={p.openTrash}>
        <span aria-hidden>🗑</span>
        <span className="grow">Recently deleted</span>
        {p.trashCount > 0 && <span className="muted" style={{ fontSize: 11 }}>{p.trashCount}</span>}
      </div>
    </>
  )
}
