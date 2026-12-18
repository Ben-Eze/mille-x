// P5 · Notes: plain .md files in the project's notes\ folder (readable in VS Code/Obsidian). List (P5.1), editor with
// preview, maths, @cite and [[link]] autocomplete, clip embeds (P5.2), backlinks (P5.3), export (P5.5). Autosaves.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { CompletionSource } from '@codemirror/autocomplete'
import { CodeEditor } from '@/components/CodeEditor'
import { EditorSelection } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { notesLive, notesMarkdown, setActiveNotesView, setNoteImages, slashCompletions } from '@/components/notesLive'
import { keysFor, run, tooltip } from '@/commands/registry'
import type { Clip, Item, TrashedNote } from '@shared/types'
import { PaneHeader, usePaneCtx, usePaneState } from '../PaneFrame'
import { useStore } from '@/state/store'
import { api, shortLabel, useData } from '@/state/data'
import { openItem } from '@/state/open'
import { Menu } from '@/components/ui'
import { Markdown } from '@/components/Markdown'
import { IconText, type IconName } from '@/components/icons'
import { storedToAbs } from '@shared/paths'
import { NoteMenus } from './NoteMenus'
import { NoteList, parentOf } from './NoteList'
import { FileView, LinkMenu } from './NoteFile'
import { subNotesOf, type NoteKind } from '@shared/noteFiles'
import { onCtx, openCtxMenu, type CtxItem } from '@/components/ContextMenu'
import { deletedToast } from '@/state/trash'
import { copyNoteCard } from '@/components/noteCards'
import { noteMarkdown } from './NotePrint'
import { HIDE_BELOW, listWidth, useListEdge } from './ListEdge'

interface NoteFull {
  name: string
  title: string
  kind: NoteKind
  text: string
}

/** A note's picture path as a URL: relative to the note (pasted ones go to notes\images\), or to the research root for
 *  photos from the phone (inbox/…). Also used where a note is previewed outside this pane (the Web's panel). */
export function noteImageUrl(p: string): string {
  if (/^(https?|millex-file|data):/.test(p)) return p
  const data = useData.getState().data
  // P5.16: a picture in the notes list (copied there, or linked: the file on disk), as of its last change
  const file = data?.notes.find((n) => n.name === p.replace(/^\.\//, ''))
  if (file?.link) return `millex-file://local/${encodeURIComponent(file.link.path)}?v=${Date.parse(file.updated)}`
  const root = data?.researchRoot ?? ''
  const sep = root.includes('\\') ? '\\' : '/' // Windows roots use '\', macOS ones '/'; stored paths may use either
  const rel = /^(inbox|papers|web|projects)[\\/]/.test(p) ? p : `projects/${data?.project.slug ?? ''}/notes/${p}`
  return `millex-file://local/${encodeURIComponent(storedToAbs(root, rel, sep))}`
}

export function Notes(): ReactNode {
  const [st, set] = usePaneState('notes') // ST.5: this copy's state
  const data = useData((s) => s.data)
  const ctx = usePaneCtx()
  const toast = useStore.getState().toast
  const notes = data?.notes ?? []
  const name = notes.some((n) => n.name === st.note) ? st.note : (notes.find((n) => n.kind === 'note') ?? notes[0])?.name ?? ''
  // P5.16: a note, or a file beside notes (code, CSV, picture), maybe linked to a file on disk
  const meta = notes.find((n) => n.name === name)
  const kind = meta?.kind ?? 'note'
  const [text, setText] = useState('')
  const [loadedFor, setLoadedFor] = useState('')
  const [all, setAll] = useState<NoteFull[]>([])
  // P5.1 Recently deleted: the list column swaps to deleted notes; picking one previews it read-only.
  const trashView = !!st.trash
  const setTrashView = (v: boolean): void => set({ trash: v })
  const trashSel = st.trashSel ?? null
  const setTrashSel = (id: string | null): void => set({ trashSel: id })
  const [trash, setTrash] = useState<TrashedNote[]>([])
  const [trashText, setTrashText] = useState('')
  const bodyRef = useRef<HTMLDivElement>(null)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Double-click in Preview opens Edit with the cursor on what you clicked (line, and the word if there is one).
  const editAt = useRef<{ line: number; word: string } | null>(null)
  const onEditorReady = (v: EditorView | null): void => {
    setActiveNotesView(v)
    const at = editAt.current
    if (!v) return
    editAt.current = null
    if (!at) return
    const doc = v.state.doc
    const line = doc.line(Math.min(doc.lines, at.line + 1))
    const i = at.word ? doc.sliceString(line.from).indexOf(at.word) : -1
    const sel = i >= 0 ? EditorSelection.range(line.from + i, line.from + i + at.word.length) : EditorSelection.cursor(line.to)
    v.dispatch({ selection: sel, scrollIntoView: true })
    v.focus()
  }

  useEffect(() => {
    if (!name || !window.millex) return
    // P5.16: a linked file is read again when it changes on disk (unless something typed here is still to be saved)
    if (loadedFor === name && pending.current) return
    api<string>('notes:read', name).then(
      (t) => {
        setText(t)
        setLoadedFor(name)
      },
      () => {
        setText('')
        setLoadedFor(name)
      }
    )
    if (name !== st.note) set({ note: name })
  }, [name, meta?.link ? meta.updated : ''])

  useEffect(() => {
    if (window.millex) api<NoteFull[]>('notes:all').then(setAll)
  }, [data?.notes.length, loadedFor])

  const loadTrash = (): void => void (window.millex && api<TrashedNote[]>('notes:trash').then(setTrash))
  useEffect(loadTrash, [data?.notes.length, data?.project.slug])
  const sel = trash.find((t) => t.id === trashSel) ?? null
  useEffect(() => {
    if (sel) void api<string>('notes:trashRead', sel.id).then(setTrashText)
  }, [sel?.id])

  const pending = useRef<{ name: string; text: string } | null>(null)
  const write = (t: string): void => {
    if (meta?.link && !meta.link.write) return
    setText(t)
    if (saveTimer.current) clearTimeout(saveTimer.current)
    pending.current = { name, text: t }
    saveTimer.current = setTimeout(() => void flush(), 600)
  }
  /** Saves what's typed now (before the note moves to another folder, so the late save can't write it back). */
  const flush = async (): Promise<void> => {
    if (saveTimer.current) clearTimeout(saveTimer.current)
    const p = pending.current
    pending.current = null
    if (p) await api('notes:write', p.name, p.text)
  }

  // Shelf card dropped on Notes → embedded as a clip block with its source (SH.2).
  useEffect(() => {
    const onDrop = (e: Event): void => {
      const { pane, clip } = (e as CustomEvent<{ pane: string; clip: Clip }>).detail
      if (pane !== ctx.id || !name || kind !== 'note') return
      if (clip.tag === 'IMG' && clip.locator && data) {
        // Photos from the phone live in <research root>\inbox\; embed them by a path relative to the root.
        const rel = clip.locator.startsWith(data.researchRoot) ? clip.locator.slice(data.researchRoot.length + 1).replace(/\\/g, '/') : clip.locator
        write(`${text.trimEnd()}\n\n![${clip.text}](${rel})\n`)
        return toast('Photo embedded in the note', 'ok')
      }
      const key = clip.srcItem ? data?.allItems.find((i) => i.id === clip.srcItem)?.key : undefined
      const src = key ? `${clip.src} @${key}` : clip.url ? `[${clip.src}](${clip.url})` : clip.src
      write(`${text.trimEnd()}\n\n> [!${clip.tag === 'CLAUDE' ? 'claude' : 'clip'}] ${src}\n${clip.text.split('\n').map((l) => `> ${l}`).join('\n')}\n`)
      toast('Clip embedded in the note (with a link back to its source)', 'ok')
    }
    window.addEventListener('millex:clip-drop', onDrop)
    return () => window.removeEventListener('millex:clip-drop', onDrop)
  })

  const title = kind !== 'note' ? meta?.title ?? name : text.split('\n').find((l) => l.trim())?.replace(/^#+\s*/, '').replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1') ?? name
  const backlinks = all.filter((n) => n.name !== name && n.kind === 'note' && n.text.includes(`[[${title}]]`))
  const cited = kind !== 'note' ? [] : [...new Set([...text.matchAll(/@([a-z][\w-]*\d{2,4}[\w-]*)/gi)].map((m) => m[1]))].map((k) => data?.allItems.find((i) => i.key === k)).filter(Boolean) as Item[]
  const roomForList = ctx.width > 620 && !ctx.inCutout
  const showList = roomForList && (st.list || trashView)
  const paneBody = useRef<HTMLDivElement>(null)
  const listW = listWidth(st.listW, ctx.width)
  const { dragW, edge, corner } = useListEdge({ shown: showList, width: listW, room: ctx.width, body: paneBody, set: (p) => set(p) })
  // while the edge is dragged the list follows it (shown even from hidden; hides on letting go if too thin)
  const listShown = showList || (roomForList && dragW !== null && dragW > 0)
  const listAt = dragW ?? listW
  const showSide = ctx.width > 980 && !ctx.reserve

  // Images: paths are relative to the note (pasted ones go to notes\images\), or to the research root for photos
  // from the phone (inbox/…). Set before the editor below is created, so it shows images straight away.
  const imgUrl = noteImageUrl
  setNoteImages(data ? { resolve: imgUrl, save: (bytes, ext) => api<string>('notes:saveImage', bytes, ext) } : null)

  // P5.5 · exports for someone else: the PDF as Notes draws it, or portable markdown
  const noteTitle = (): string => meta?.title ?? name.replace(/\.md$/, '')
  const exportPdf = async (close: () => void): Promise<void> => {
    close()
    toast('Making the PDF…', 'info')
    try {
      await flush()
      const pdf = await api<string>('outputs:notePdf', name)
      toast(`PDF written: ${pdf.split(/[\\/]/).pop()}`, 'ok', { label: 'Show', run: () => window.millex?.showInFolder(pdf) })
    } catch (e) {
      toast(`Couldn't make the PDF: ${(e as Error).message}`, 'warn')
    }
  }
  const exportMd = async (close: () => void): Promise<void> => {
    close()
    await flush()
    const slug = noteTitle().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'note'
    const { md, images } = await noteMarkdown(text, `${slug}-images`)
    const file = await api<string>('outputs:noteMd', noteTitle(), md, images)
    toast(`Markdown written: ${file.split(/[\\/]/).pop()}${images.length ? ` (+ ${images.length} pictures)` : ''}`, 'ok', { label: 'Show', run: () => window.millex?.showInFolder(file) })
  }

  const create = async (t: string, body = '', folder = ''): Promise<void> => {
    const n = await api<string>('notes:create', t, body, folder)
    set({ note: n, preview: false })
  }
  const daily = (): void => {
    const d = new Date().toISOString().slice(0, 10)
    const ex = notes.find((n) => n.title === `Daily · ${d}`)
    if (ex) set({ note: ex.name })
    else void create(`Daily · ${d}`)
  }
  const remove = async (n: { name: string; title: string }): Promise<void> => {
    await api('notes:delete', n.name)
    if (n.name === name) set({ note: '' })
    loadTrash()
    deletedToast(`“${n.title}”`, 'note')
  }
  // D32 · a note's right-click: Copy (a [[link]] to it), Duplicate, Open beside (as Shift+click), Delete
  const copyNote = (n: { title: string }): void => {
    copyNoteCard(n.title) // P5.14: pastes into a note as its card
  }
  const duplicate = async (n: { name: string; title: string }): Promise<void> => {
    const text = await api<string>('notes:read', n.name)
    await create(`${n.title} (copy)`, text.replace(/^\s*#[^\n]*\n+/, ''), parentOf(n.name))
    toast(`Duplicated “${n.title}”`, 'ok')
  }
  const beside = (n: { name: string }): void => void useStore.getState().newCopy('notes', 'beside', { note: n.name, preview: st.preview })
  // P5.2 · a double-click in the preview edits there: on a block, at that block (the word double-clicked selected);
  // anywhere below the text, or beside it, at the block nearest above (below the end: the end of the note)
  const previewing = !!st.preview && !trashView && !!name && kind === 'note'
  const editFromPreview = (e: React.MouseEvent): void => {
    const t = e.target as HTMLElement
    if (t.closest('a, .md-cite, .md-wikilink, .md-task, button, input')) return
    let line = Number(t.closest<HTMLElement>('[data-line]')?.dataset.line ?? -1)
    let word = (window.getSelection()?.toString() ?? '').trim()
    if (line < 0) {
      const blocks = [...(bodyRef.current?.querySelectorAll<HTMLElement>('.md > [data-line]') ?? [])]
      const above = blocks.filter((b) => b.getBoundingClientRect().top <= e.clientY)
      const last = blocks[blocks.length - 1]
      line = last && e.clientY > last.getBoundingClientRect().bottom ? text.split('\n').length - 1 : Number(above[above.length - 1]?.dataset.line ?? 0)
      word = ''
    }
    editAt.current = { line, word: /\n/.test(word) ? '' : word }
    set({ preview: false })
  }
  // P5.1 · rename a note (right-click › Rename): its first line, and [[links]] to it in the other notes
  const renameNote = async (n: { name: string; title: string }, typed: string): Promise<void> => {
    const t = typed.replace(/\s+/g, ' ').trim()
    if (!t || t === n.title) return
    const open = n.name === name
    if (open) await flush()
    const k = await api<number>('notes:rename', n.name, t).catch((e) => (toast(`Couldn't rename: ${(e as Error).message}`, 'warn'), -1))
    if (k < 0) return
    if (open) setText(await api<string>('notes:read', n.name))
    toast(`Renamed to “${t}”${k ? ` · links in ${k} other note${k > 1 ? 's' : ''} updated` : ''}`, 'ok')
  }
  const noteMenu = (n: { name: string; title: string }, rename?: () => void) =>
    onCtx(() => [
      ...(rename ? [{ icon: 'pencil' as const, label: 'Rename', run: rename }] : []),
      { icon: 'copy', label: 'Copy', run: () => copyNote(n) },
      { icon: 'newnote', label: 'Duplicate', run: () => void duplicate(n) },
      // P5.1: a page's sub-notes are in the folder of its name ("plan.md" → "plan/"); create() opens the new one
      ...(subNotesOf(n.name) ? [{ icon: 'newnote' as const, label: 'New sub-note', run: () => void create('Untitled note', '', subNotesOf(n.name)!) }] : []),
      { icon: 'sidepanel', label: 'Open beside', hint: 'Shift+click', run: () => beside(n) },
      { icon: 'bin', label: 'Delete', danger: true, run: () => void remove(n) }
    ], 'P5.1')
  const restore = async (t: TrashedNote): Promise<void> => {
    const n = await api<string>('notes:restore', t.id)
    setTrashSel(null)
    setTrashView(false)
    loadTrash()
    set({ note: n })
    toast(`Restored “${t.title}”`, 'ok')
  }
  const purge = async (t: TrashedNote): Promise<void> => {
    if (!confirm(`Delete “${t.title}” for good? This can't be undone.`)) return
    await api('notes:purge', t.id)
    if (trashSel === t.id) setTrashSel(null)
    loadTrash()
  }
  const purgeAll = async (): Promise<void> => {
    if (!confirm(`Delete all ${trash.length} notes in Recently deleted for good? This can't be undone.`)) return
    for (const t of trash) await api('notes:purge', t.id)
    setTrashSel(null)
    loadTrash()
  }
  const day = (iso: string): string => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
  const daysLeft = (t: TrashedNote): number => Math.max(0, Math.ceil((Date.parse(t.expires) - Date.now()) / 86400000))

  return (
    <>
      <PaneHeader
        title="Notes"
        chip={trashView ? 'Recently deleted' : name ? title : undefined}
        research={false}
        spec="P5"
        more={[
          ...(roomForList ? [{ label: st.list ? 'Hide notes list' : 'Show notes list', run: () => set({ list: !st.list }), keys: 'Ctrl+Shift+L' }] : []),
          ...(name ? [{ label: 'Copy as a card (paste into another note)', run: () => copyNoteCard(title) }] : []),
          ...(name ? [{ label: `Delete this ${kind === 'note' ? 'note' : 'file'} (to Recently deleted)`, run: () => void remove({ name, title }) }] : []),
          ...(roomForList ? [{ label: `Recently deleted · ${trash.length}`, run: () => setTrashView(true) }] : []),
          { label: 'LaTeX macros…', run: () => run('notes.macros', 'mouse') }
        ]}
        actions={
          <>
            {name && !trashView && kind === 'note' && !st.preview && !ctx.tiny && <FormatBar compact={ctx.width < 760} />}
            {name && !trashView && meta?.link && <LinkMenu meta={meta} onCopied={(n) => set({ note: n })} />}
            {name && !trashView && (kind === 'note' || kind === 'csv') && <button className={`btn${st.preview ? '' : ' on'}`} onClick={() => set({ preview: !st.preview })} title={st.preview ? 'Edit' : 'Preview'}><IconText icon={st.preview ? 'pencil' : 'eye'} label={st.preview ? 'Edit' : 'Preview'} /></button>}
            {!ctx.tiny && name && !trashView && kind === 'note' && (
              <Menu align="right" width={240} trigger={(o) => <button className="btn icon" data-spec-id="P5.5" title="Export" onClick={o}><IconText icon="export" label="Export" /> <span className="muted">▾</span></button>}>
                {(close) => (
                  <>
                    <div className="menu-item" onClick={() => { void api('clipboard:write', text); toast('Markdown copied', 'ok'); close() }}>Copy as markdown</div>
                    <div className="menu-item" onClick={() => void exportPdf(close)}>PDF → Outputs</div>
                    <div className="menu-item" title="Plain markdown anyone can edit: cards, chips and live tables written out as text, pictures copied beside it" onClick={() => void exportMd(close)}>Markdown (.md) → Outputs</div>
                  </>
                )}
              </Menu>
            )}
          </>
        }
      />
      <div ref={paneBody} className="pane-body" style={{ flexDirection: 'row' }}>
        {roomForList && corner}
        {roomForList && edge}
        {listShown && (
          <div data-spec-id="P5.1" className={`notes-list${dragW !== null && dragW < HIDE_BELOW ? ' hiding' : ''}`} style={{ width: listAt, borderRight: '1px solid var(--line)', padding: '10px 8px', display: 'flex', flexDirection: 'column', gap: 2, fontSize: 13, flexShrink: 0, overflow: 'auto' }}>
            {trashView ? (
              <>
                <button className="btn sm ghost" style={{ alignSelf: 'flex-start', marginBottom: 4, marginLeft: 28 }} onClick={() => { setTrashView(false); setTrashSel(null) }}>← Notes</button>
                <strong style={{ fontSize: 13, padding: '0 4px' }}>Recently deleted</strong>
                <span className="muted" style={{ fontSize: 11, padding: '0 4px 6px', lineHeight: 1.4 }}>Deleted notes are kept for 30 days, then removed for good.</span>
                {trash.length === 0 && <span className="muted" style={{ fontSize: 12, padding: '6px 4px' }}>Nothing here.</span>}
                {trash.map((t) => (
                  <div key={t.id} className={`list-row${t.id === trashSel ? ' sel' : ''}`} style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2, padding: '6px 9px' }} onClick={() => setTrashSel(t.id)}>
                    <span style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>{t.title}</span>
                    <span className="muted" style={{ fontSize: 10 }}>deleted {day(t.deleted)} · {daysLeft(t)} days left</span>
                  </div>
                ))}
                {trash.length > 1 && <button className="btn sm ghost" style={{ alignSelf: 'flex-start', marginTop: 6, color: 'var(--bad)' }} onClick={() => void purgeAll()}>Empty Recently deleted…</button>}
              </>
            ) : (
              <>
            <NoteList
              st={st}
              set={set}
              notes={notes}
              folders={data?.noteFolders ?? []}
              order={data?.noteOrder ?? {}}
              name={name}
              trashCount={trash.length}
              newNote={(folder) => void create('Untitled note', '', folder)}
              daily={daily}
              beside={beside}
              remove={(n) => void remove(n)}
              noteMenu={noteMenu}
              openTrash={() => setTrashView(true)}
              flush={flush}
              rename={(n, t) => void renameNote(n, t)}
            />
              </>
            )}
          </div>
        )}
        <div
          ref={bodyRef}
          className="grow scroll"
          data-spec-id="P5.2"
          style={{ padding: ctx.inCutout ? '12px 14px' : '22px 32px', position: 'relative' }}
          onDoubleClick={previewing ? editFromPreview : undefined}
        >
          {ctx.reserve && ctx.reserve.corner !== 'strip' && st.preview && <div className="reserve-float" style={{ width: Math.max(0, ctx.reserve.w - (listShown ? listAt + 10 : 20)), height: ctx.reserve.h - 70 }} />}
          {trashView ? (
            sel ? (
              <div className="col-flex" style={{ gap: 14 }}>
                <div className="row-flex" style={{ gap: 8, padding: '9px 12px', border: '1px solid var(--line-strong)', borderRadius: 9, background: 'var(--bg-hover)', flexWrap: 'wrap' }}>
                  <span className="grow" style={{ fontSize: 12.5 }}>Deleted {day(sel.deleted)} · removed for good on {day(sel.expires)} ({daysLeft(sel)} days left)</span>
                  <button className="btn pri sm" onClick={() => void restore(sel)}>Restore</button>
                  <button className="btn sm" style={{ color: 'var(--bad)' }} onClick={() => void purge(sel)}>Delete forever</button>
                </div>
                <div style={{ opacity: 0.85 }}>
                  <Markdown src={trashText} h={{ resolveImg: imgUrl }} />
                </div>
              </div>
            ) : (
              <span className="muted">{trash.length ? 'Pick a deleted note to preview it, then restore it or delete it for good.' : 'No deleted notes.'}</span>
            )
          ) : !name ? (
            <div className="col-flex" style={{ maxWidth: 480, gap: 12 }}>
              <strong style={{ fontSize: 16 }}>No notes yet</strong>
              <span className="muted">Notes are markdown files in this project's notes\ folder. Use @ to cite from your library and [[ to link notes.</span>
              <button className="btn pri" style={{ alignSelf: 'flex-start' }} onClick={() => create('Untitled note')}>New note</button>
            </div>
          ) : kind !== 'note' && meta ? (
            loadedFor === name || kind === 'image' ? <FileView key={name} meta={meta} text={text} url={noteImageUrl(name)} preview={!!st.preview} onChange={write} /> : null
          ) : st.preview ? (
            <div title="Double-click to edit">
            <Markdown
              src={text}
              h={{
                citeExists: (k) => !!data?.allItems.some((i) => i.key === k),
                resolveImg: imgUrl,
                onCite: (k) => { const it = data?.allItems.find((i) => i.key === k); if (it) openItem(it, { beside: true }) },
                onLink: (t) => { const n = notes.find((x) => x.title === t); if (n) set({ note: n.name }); else void create(t) },
                onToggleTask: (line) => { const ls = text.split('\n'); ls[line] = ls[line].replace(/\[( |x)?\]/i, (m) => (m.toLowerCase() === '[x]' ? '[ ]' : '[x]')); write(ls.join('\n')) },
                onDeleteLine: (line) => { const ls = text.split('\n'); ls.splice(line, 1); write(ls.join('\n')) }
              }}
            />
            </div>
          ) : (
            <>
              <Editor value={text} onChange={write} items={data?.allItems ?? []} noteTitles={notes.map((n) => n.title)} onReady={onEditorReady} />
              <NoteMenus host={bodyRef} />
            </>
          )}
        </div>
        {showSide && name && (
          <div data-spec-id="P5.3" style={{ width: 220, borderLeft: '1px solid var(--line)', padding: 14, display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12, flexShrink: 0, overflow: 'auto' }}>
            <strong>Backlinks · {backlinks.length}</strong>
            {backlinks.length === 0 && <span className="muted">No notes link here yet ([[{title}]]).</span>}
            {backlinks.map((b) => <span key={b.name} className="chip" style={{ color: 'var(--text)', whiteSpace: 'normal', cursor: 'pointer' }} onClick={() => set({ note: b.name })}>{b.title}</span>)}
            <strong style={{ marginTop: 8 }}>Cites · {cited.length}</strong>
            {cited.map((it) => <span key={it.id} className="chip" style={{ color: 'var(--accent)', whiteSpace: 'normal', cursor: 'pointer' }} onClick={() => openItem(it, { beside: true })}>{shortLabel(it)}</span>)}
          </div>
        )}
      </div>
    </>
  )
}

function Editor({ value, onChange, items, noteTitles, onReady }: { value: string; onChange: (v: string) => void; items: Item[]; noteTitles: string[]; onReady: (v: EditorView | null) => void }): ReactNode {
  // @ cites from the library, [[ links notes and items (P5.2).
  const complete: CompletionSource = (ctx) => {
    const slash = slashCompletions(ctx)
    if (slash) return slash
    const at = ctx.matchBefore(/@[\w-]*/)
    if (at && (at.from === 0 || /\s|\(/.test(ctx.state.sliceDoc(at.from - 1, at.from)))) {
      return { from: at.from, validFor: /^@[\w-]*$/, options: items.filter((i) => i.key).map((i) => ({ label: `@${i.key}`, detail: shortLabel(i).slice(0, 48), apply: `@${i.key} ` })) }
    }
    const wl = ctx.matchBefore(/\[\[[^\]\n]*/)
    if (wl) return { from: wl.from, options: [...new Set([...noteTitles, ...items.map((i) => shortLabel(i))])].map((t) => ({ label: `[[${t}`, apply: `[[${t}]]` })) }
    return null
  }
  return (
    <CodeEditor
      value={value}
      onChange={onChange}
      language={notesMarkdown}
      extensions={live}
      onReady={onReady}
      gutter={false}
      completions={complete}
      autoFocus
      placeholder={'# Title\n\nWrite in markdown: - bullets, ``` code blocks, $x^2$ and $$ maths. @ cites from your library, [[ links notes.'}
    />
  )
}

const live = notesLive()

// Formatting toolbar (P5.2): each button runs a registered command, so its key shows in the tooltip and cheat sheet.
const FORMATS: { id: string; label: string; icon: IconName }[] = [
  { id: 'notes.bullet', label: 'List', icon: 'list' },
  { id: 'notes.task', label: 'Tasks', icon: 'tasks' },
  { id: 'notes.codeBlock', label: 'Code', icon: 'code' },
  { id: 'notes.inlineMath', label: 'Inline', icon: 'sumin' },
  { id: 'notes.mathBlock', label: 'Block', icon: 'sumblk' },
  { id: 'notes.link', label: 'Link', icon: 'link' },
  { id: 'notes.table', label: 'Table', icon: 'table' },
  { id: 'notes.imgLatex', label: 'Image', icon: 'imgsum' }
]

/** P5.15.9 · the Table button: a table of a size you pick, one from a CSV, or a live table of tickets. */
function tableMenu(btn: HTMLElement): void {
  const r = btn.getBoundingClientRect()
  const item = (id: string, icon: IconName, label: string): CtxItem => ({ icon, label, hint: keysFor(id)[0], run: () => run(id, 'mouse') })
  openCtxMenu(r.left, r.bottom + 2, [item('notes.table', 'table', 'Table'), item('notes.csvTable', 'page', 'CSV'), item('notes.ticketTable', 'kanban', 'Tickets')], 'P5.15')
}

function FormatBar({ compact }: { compact: boolean }): ReactNode {
  return (
    <div className="row-flex" style={{ gap: 2 }} data-spec-id="P5.2">
      {FORMATS.map((f) => (
        <button
          key={f.id}
          className="btn ghost sm"
          title={tooltip(f.id)}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => (f.id === 'notes.table' ? tableMenu(e.currentTarget) : run(f.id, 'mouse'))}
        >
          <IconText icon={f.icon} label={f.label} size={15} words={compact ? false : undefined} />
        </button>
      ))}
    </div>
  )
}
