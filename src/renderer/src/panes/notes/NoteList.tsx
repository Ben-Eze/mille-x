// P5.1 · the notes list: a toolbar (hide the list, new note, daily note, add a file, new folder, Sort by), the filter
// (text, notes only, file types), the folders and notes as a tree, and Recently deleted. Folders are real folders in
// notes\; Sort by › Custom keeps the order you drag notes and folders into (notes\.order.json). Dragging onto a folder
// moves into it, in any order. P5.16: files beside notes (code, CSV, pictures), copied in or linked, show here too.
import { useRef, useState, type CSSProperties, type DragEvent, type MouseEvent, type ReactNode } from 'react'
import type { NoteMeta } from '@shared/types'
import type { NoteSort, PaneStates } from '@/state/store'
import { api } from '@/state/data'
import { useStore } from '@/state/store'
import { Menu } from '@/components/ui'
import { Icon, type IconName } from '@/components/icons'
import { onCtx, type CtxItem } from '@/components/ContextMenu'
import { copyNoteCard } from '@/components/noteCards'
import { CODE_LANGS, fileTitle, kindOf, subNotesOf, type NoteKind } from '@shared/noteFiles'
import { dropFor } from './NoteFile'
import { noteImageUrl } from './Notes'
import { addToDeck, fileDraft } from '@/state/tray'
import { keysFor } from '@/commands/registry'
import { keyLabel } from '@/commands/keys'

type St = PaneStates['notes']
type Entry = { kind: 'folder'; path: string } | { kind: 'note'; note: NoteMeta }
type Where = 'before' | 'after' | 'in'

export const parentOf = (rel: string): string => (rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '')
const baseOf = (rel: string): string => rel.slice(rel.lastIndexOf('/') + 1)
const pathOf = (e: Entry): string => (e.kind === 'folder' ? e.path : e.note.name)
/** an entry as notes\.order.json lists it: a note's file name, a folder's name + '/' */
const keyOf = (e: Entry): string => (e.kind === 'folder' ? `${baseOf(e.path)}/` : baseOf(e.note.name))

/** P5.16 · the file types (the filter's, and each row's icon) */
const KINDS: { id: NoteKind; label: string; icon: IconName }[] = [
  { id: 'note', label: 'Notes', icon: 'notepad' },
  { id: 'code', label: 'Code', icon: 'code' },
  { id: 'csv', label: 'CSV', icon: 'table' },
  { id: 'image', label: 'Images', icon: 'image' }
]
const errText = (e: unknown): string => String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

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
  noteMenu: (n: NoteMeta, rename?: () => void) => (e: MouseEvent) => void
  /** P5.1: rename a note (its title, i.e. its first line) */
  rename: (n: NoteMeta, title: string) => void
  openTrash: () => void
  /** writes the open note's unsaved text now (before it moves) */
  flush: () => Promise<void>
}

export function NoteList(p: NoteListProps): ReactNode {
  const { st, set, folders, order, name } = p
  // P5.16: the file types shown (none chosen: all)
  const kinds = st.kinds?.length ? new Set(st.kinds) : null
  const notes = kinds ? p.notes.filter((n) => kinds.has(n.kind)) : p.notes
  const [q, setQ] = useState('')
  /** Add file menu: the code languages showing (new or pasted), whether edits go to a file linked next */
  const [langs, setLangs] = useState<'new' | 'paste' | null>(null)
  const [linkWrite, setLinkWrite] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [over, setOver] = useState<{ path: string; where: Where } | null>(null)
  const drag = useRef<Entry | null>(null)
  const sort = st.sort ?? 'edited'
  const rev = !!st.rev && sort !== 'custom'
  const closed = new Set(st.closed ?? [])
  const target = ((f) => (folders.includes(f) ? f : ''))(st.folder ?? parentOf(name)) // where New note / New folder go
  const custom = sort === 'custom'

  // P5.1 · pages: a note whose folder of the same name is beside it ("plan.md" + "plan/") shows its sub-notes under it,
  // and that folder isn't listed on its own (a folder with no note of its name stays a plain folder)
  const subOf = new Map<string, string>()
  {
    const byLower = new Map(folders.map((f) => [f.toLowerCase(), f]))
    for (const n of notes) {
      const sub = n.kind === 'note' ? subNotesOf(n.name) : null
      const f = sub && byLower.get(sub.toLowerCase())
      if (f && parentOf(f) === parentOf(n.name)) subOf.set(n.name, f)
    }
  }
  const pageFolders = new Set(subOf.values())
  const children = (folder: string): Entry[] =>
    sorted(
      [...folders.filter((f) => parentOf(f) === folder && !pageFolders.has(f) && (!kinds || count(f) > 0 || !p.notes.some((n) => n.name.startsWith(`${f}/`)))).map((path): Entry => ({ kind: 'folder', path })), ...notes.filter((n) => parentOf(n.name) === folder).map((note): Entry => ({ kind: 'note', note }))],
      sort,
      rev,
      order[folder] ?? []
    )
  const count = (folder: string): number => notes.filter((n) => n.name.startsWith(`${folder}/`)).length // shown ones
  const toggle = (path: string): void => set({ closed: closed.has(path) ? [...closed].filter((c) => c !== path) : [...closed, path] })

  // P5.16 · files: new (code, CSV), pasted, from the computer (a copy, or linked); renamed
  const opened = (n: string, rename = false): void => {
    set({ note: n, folder: parentOf(n), closed: [...closed].filter((c) => c !== parentOf(n)), ...(kinds && !kinds.has(kindOf(n)?.kind ?? 'note') ? { kinds: [] } : {}) })
    if (rename) setRenaming(n)
  }
  const newFile = async (ext: string): Promise<void> => opened(await api<string>('notes:newFile', target, `untitled.${ext}`), true)
  /** false: it's text of a type not recognised: the menu stays open, asking which */
  const paste = async (lang?: string): Promise<boolean> => {
    type Pasted = { name?: string; ask?: boolean; error?: string }
    const r = await api<Pasted>('notes:paste', target, lang).catch((e): Pasted => ({ error: errText(e) }))
    if (r.ask) {
      setLangs('paste') // text, but which language? pick it in the menu
      return false
    }
    setLangs(null)
    if (r.name) opened(r.name, true)
    else if (r.error) useStore.getState().toast(r.error, 'warn')
    return true
  }
  const fromComputer = async (how: 'copy' | 'link'): Promise<void> => {
    const names = await api<string[]>('notes:pickFiles', target, how, linkWrite).catch((e) => (useStore.getState().toast(errText(e), 'warn'), []))
    if (names.length) opened(names[0])
  }
  const renameFile = async (from: string, typed: string): Promise<void> => {
    setRenaming(null)
    if (!typed.trim() || typed.trim() === fileTitle(from)) return
    if (from === name) await p.flush()
    const to = await api<string>('notes:renameFile', from, typed).catch((e) => (alert(errText(e)), from))
    if (from === name) set({ note: to })
  }
  /** the rename box is done: a note's title, or a file's name */
  const done = (n: NoteMeta, typed: string): void => {
    if (n.kind !== 'note') return void renameFile(n.name, typed)
    setRenaming(null)
    p.rename(n, typed)
  }
  const fileMenu = (n: NoteMeta) =>
    onCtx((): CtxItem[] => [
      { icon: 'pencil', label: 'Rename', run: () => setRenaming(n.name) },
      { icon: 'copy', label: 'Copy (paste into a note: its card)', run: () => copyNoteCard(n.title) },
      { icon: 'sidepanel', label: 'Open beside', hint: 'Shift+click', run: () => p.beside(n) },
      // P10.8: a picture or CSV goes to a deck's tray (live when the file is in the research or code folder)
      ...((d) => (d ? [{ icon: 'slide' as const, label: 'Add to deck…', hint: keysFor('deck.addTo')[0] && keyLabel(keysFor('deck.addTo')[0]), run: () => addToDeck(d) }] : []))(fileDraft(n, noteImageUrl)),
      ...(n.link
        ? [
            { icon: 'pencil' as const, label: n.link.write ? 'Stop edits changing the file' : 'Let edits change the file', run: () => void api('notes:linkWrite', n.name, !n.link!.write) },
            { icon: 'unlink' as const, label: 'Make it a copy here (unlink)', run: () => void api<string>('notes:unlink', n.name).then((c) => n.name === name && set({ note: c })) }
          ]
        : []),
      { icon: 'bin', label: 'Delete', danger: true, run: () => p.remove(n) }
    ], 'P5.16')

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
  const allowed = (dest: string): boolean => {
    const d = drag.current
    const own = d?.kind === 'folder' ? d.path : d && subNotesOf(d.note.name) // a page never goes into its own sub-notes
    return !own || (dest !== own && !dest.toLowerCase().startsWith(`${own.toLowerCase()}/`) && dest.toLowerCase() !== own.toLowerCase())
  }
  /** where a drop puts it: into a folder, under a note (its sub-notes), or beside the row */
  const destOf = (t: Entry | null, where: Where): string =>
    !t ? '' : where === 'in' && t.kind === 'folder' ? t.path : where === 'in' && t.kind === 'note' && t.note.kind === 'note' ? (subOf.get(t.note.name) ?? subNotesOf(t.note.name)!) : parentOf(pathOf(t))
  const onOver = (t: Entry) => (e: DragEvent): void => {
    if (!mine(e)) return
    e.stopPropagation() // not the list's own drop (to the top level) when this row refuses it
    const r = e.currentTarget.getBoundingClientRect()
    const y = (e.clientY - r.top) / r.height
    // on a note: its middle nests it under that note (a sub-note), its edges put it beside (Custom: before or after)
    const nest = t.kind === 'note' && t.note.kind === 'note' && drag.current?.kind === 'note' && y > 0.3 && y < 0.7
    const where: Where = t.kind === 'folder' ? (custom && y < 0.25 ? 'before' : custom && y > 0.75 && closed.has(t.path) ? 'after' : 'in') : nest ? 'in' : y < 0.5 ? 'before' : 'after'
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
        // also a card when dropped into a note (P5.14); P5.16: a picture, a live table of a CSV, a code file's card
        const d = dropFor(t.note)
        if (d.card) e.dataTransfer.setData('text/millex-card', d.card)
        else e.dataTransfer.setData('text/millex-note', t.note.title)
        e.dataTransfer.setData('text/plain', d.card ?? `[[${t.note.title}]]`)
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
      void drop(t, over?.path === pathOf(t) ? over.where : t.kind === 'folder' ? 'in' : 'after')
    }
  })
  const line = (path: string): CSSProperties =>
    over?.path !== path ? {} : over.where === 'in' ? { background: 'var(--bg-sel)', boxShadow: 'inset 0 0 0 1px var(--accent)' } : custom ? { boxShadow: `inset 0 ${over.where === 'before' ? 2 : -2}px 0 var(--accent)` } : { background: 'var(--bg-hover)' }

  const day = (iso: string): string => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const noteRow = (n: NoteMeta, depth: number, showFolder = false): ReactNode => {
    const sub = showFolder ? undefined : subOf.get(n.name)
    if (!sub) return noteLine(n, depth, showFolder)
    const open = !closed.has(sub)
    return (
      <div key={n.name}>
        {noteLine(n, depth, false, sub, open)}
        {open && tree(sub, depth + 1)}
      </div>
    )
  }
  const noteLine = (n: NoteMeta, depth: number, showFolder: boolean, sub?: string, open?: boolean): ReactNode => (
    <div
      key={n.name}
      className={`list-row${n.name === name ? ' sel' : ''}`}
      style={{ gap: 4, padding: `6px 4px 6px ${12 + depth * 14}px`, ...line(n.name) }}
      title="Click: open · Shift+click or middle-click: open in a new Notes beside · drag: move or reorder; onto the middle of a note: a sub-note of it; into a note's text: its card"
      {...dragProps({ kind: 'note', note: n })}
      onClick={(e) => (e.shiftKey ? p.beside(n) : set({ note: n.name, folder: parentOf(n.name) }))}
      onAuxClick={(e) => e.button === 1 && p.beside(n)}
      onContextMenu={n.kind === 'note' ? p.noteMenu(n, () => setRenaming(n.name)) : fileMenu(n)}
    >
      {sub && (
        <span
          role="button"
          title={open ? 'Fold its sub-notes' : 'Show its sub-notes'}
          style={{ display: 'inline-flex', alignSelf: 'flex-start', marginTop: 3, marginLeft: -12, transform: open ? undefined : 'rotate(-90deg)', transition: 'transform .12s', color: 'var(--muted)', cursor: 'pointer' }}
          onClick={(e) => {
            e.stopPropagation()
            toggle(sub)
          }}
        >
          <Icon name="down" size={11} />
        </span>
      )}
      {n.kind !== 'note' && (
        <span style={{ display: 'inline-flex', alignSelf: 'flex-start', marginTop: 2, color: 'var(--text-2)' }} title={KINDS.find((k) => k.id === n.kind)!.label}>
          <Icon name={KINDS.find((k) => k.id === n.kind)!.icon} size={14} />
        </span>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
        {renaming === n.name ? (
          <input
            className="fld"
            autoFocus
            defaultValue={n.title}
            style={{ padding: '1px 5px', fontSize: 13, minWidth: 0 }}
            onFocus={(e) => e.currentTarget.setSelectionRange(0, n.kind !== 'note' && n.title.lastIndexOf('.') > 0 ? n.title.lastIndexOf('.') : n.title.length)}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') done(n, e.currentTarget.value)
              if (e.key === 'Escape') setRenaming(null)
              e.stopPropagation()
            }}
            onBlur={(e) => done(n, e.currentTarget.value)}
          />
        ) : (
          <span style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0, maxWidth: '100%' }}>
            <span style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{n.title}</span>
            {n.link && <span title={`Linked to ${n.link.path}${n.link.write ? ' · edits change it' : ' · read-only'}`} style={{ display: 'inline-flex', flexShrink: 0, color: n.link.missing ? 'var(--bad)' : 'var(--muted)' }}><Icon name={n.link.missing ? 'unlink' : 'link'} size={12} /></span>}
          </span>
        )}
        <span className="muted" style={{ fontSize: 10, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {day(sort === 'created' ? n.created : n.updated)}
          {showFolder && parentOf(n.name) ? ` · ${parentOf(n.name)}` : ''}
          {sub && count(sub) ? ` · ${count(sub)} sub-note${count(sub) > 1 ? 's' : ''}` : ''}
        </span>
      </div>
      <button className="btn sm ghost row-del" title={n.kind === 'note' ? 'Delete this note' : 'Delete this file'} onClick={(e) => { e.stopPropagation(); p.remove(n) }}>×</button>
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
        {/* room for the pane's corner button (☰ show / hide the list, ListEdge.tsx), which stays where it is */}
        <span style={{ width: 26, flexShrink: 0 }} />
        <button className="btn sm ghost" title={`New note${where}`} onClick={() => p.newNote(target)}><Icon name="newnote" size={15} /></button>
        <button className="btn sm ghost" title="Today's daily note" onClick={p.daily}><Icon name="calendar" size={15} /></button>
        <Menu
          width={230}
          trigger={(o) => (
            <button className="btn sm ghost" data-spec-id="P5.16" title={`Add a file${where}: code, CSV, picture`} onClick={() => { setLangs(null); o() }}>
              <Icon name="addfile" size={15} />
            </button>
          )}
        >
          {(close) => (
            <div data-spec-id="P5.16">
              <div className={`menu-item${langs === 'new' ? ' on' : ''}`} onClick={() => setLangs(langs === 'new' ? null : 'new')}>
                <Icon name="code" size={14} /> <span className="grow" style={{ marginLeft: 8 }}>Code</span> <span className="muted">{langs === 'new' ? '▴' : '▾'}</span>
              </div>
              {langs && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: '4px 10px 8px' }}>
                  {langs === 'paste' && <span className="muted" style={{ fontSize: 11.5, width: '100%' }}>Paste as</span>}
                  {[...CODE_LANGS, ...(langs === 'paste' ? [{ id: 'csv', label: 'CSV', ext: 'csv' }] : [])].map((l) => (
                    <button key={l.id} className="btn sm" title={`.${l.ext}`} onClick={() => { close(); void (langs === 'new' ? newFile(l.ext) : paste(l.id)) }}>{l.label}</button>
                  ))}
                </div>
              )}
              <div className="menu-item" onClick={() => { close(); void newFile('csv') }}><Icon name="table" size={14} /> <span style={{ marginLeft: 8 }}>CSV</span></div>
              <div style={{ height: 1, background: 'var(--line)', margin: '4px 2px' }} />
              <div className="menu-item" title="A picture, or text (its type is recognised, or you pick it)" onClick={() => void paste().then((done) => done && close())}><Icon name="clipboard" size={14} /> <span style={{ marginLeft: 8 }}>Paste from clipboard</span></div>
              <div className="menu-item" title="A copy in Notes, frozen as it is now" onClick={() => { close(); void fromComputer('copy') }}><Icon name="addfile" size={14} /> <span style={{ marginLeft: 8 }}>Load from computer…</span></div>
              <div className="menu-item" title="Follows the file as it changes" onClick={() => { close(); void fromComputer('link') }}><Icon name="link" size={14} /> <span style={{ marginLeft: 8 }}>Link a file on computer…</span></div>
              <div className={`menu-item${linkWrite ? ' on' : ''}`} style={{ fontSize: 12, paddingLeft: 32 }} title="Linked files: edits made here change the file on disk (you can change this later)" onClick={() => setLinkWrite(!linkWrite)}>
                <span style={{ width: 14, display: 'inline-block' }}>{linkWrite ? '✓' : ''}</span>edits change the file
              </div>
            </div>
          )}
        </Menu>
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
      <div className="row-flex" style={{ gap: 1, marginBottom: 6 }}>
        <input className="fld grow" placeholder="Filter" value={q} onChange={(e) => setQ(e.target.value)} style={{ padding: '4px 8px', minWidth: 0 }} />
        <button className={`btn sm ghost${kinds?.size === 1 && kinds.has('note') ? ' on' : ''}`} data-spec-id="P5.16" title="Notes only (hide code, CSV and pictures)" onClick={() => set({ kinds: kinds?.size === 1 && kinds.has('note') ? [] : ['note'] })}>
          <Icon name="notepad" size={15} />
        </button>
        <Menu
          align="right"
          width={180}
          trigger={(o) => (
            <button className={`btn sm ghost${kinds ? ' on' : ''}`} data-spec-id="P5.16" title={`Show: ${kinds ? KINDS.filter((k) => kinds.has(k.id)).map((k) => k.label).join(', ') : 'everything'}`} onClick={o}>
              <Icon name="funnel" size={14} />
            </button>
          )}
        >
          {() => (
            <>
              {KINDS.map((k) => {
                const on = !kinds || kinds.has(k.id)
                const next = (): NoteKind[] => {
                  const cur = kinds ? [...kinds] : KINDS.map((x) => x.id)
                  const v = on ? cur.filter((x) => x !== k.id) : [...cur, k.id]
                  return v.length === KINDS.length || !v.length ? [] : v
                }
                return (
                  <div key={k.id} className={`menu-item${on && kinds ? ' on' : ''}`} onClick={() => set({ kinds: next() })}>
                    <span style={{ width: 14, display: 'inline-block' }}>{on ? '✓' : ''}</span>
                    <Icon name={k.icon} size={14} /> <span style={{ marginLeft: 6 }}>{k.label}</span>
                  </div>
                )
              })}
            </>
          )}
        </Menu>
      </div>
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
