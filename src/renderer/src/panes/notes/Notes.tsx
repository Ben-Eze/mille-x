// P5 · Notes: plain .md files in the project's notes\ folder (readable in VS Code/Obsidian). List (P5.1), editor with
// preview, maths, @cite and [[link]] autocomplete, clip embeds (P5.2), backlinks (P5.3), export (P5.5). Autosaves.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Clip, Item } from '@shared/types'
import { PaneHeader, usePaneCtx } from '../PaneFrame'
import { useStore } from '@/state/store'
import { api, shortLabel, useData } from '@/state/data'
import { openItem } from '@/state/open'
import { Menu } from '@/components/ui'
import { Markdown } from '@/components/Markdown'

interface NoteFull {
  name: string
  title: string
  text: string
}

export function Notes(): ReactNode {
  const st = useStore((s) => s.panes.notes)
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('notes', patch)
  const data = useData((s) => s.data)
  const ctx = usePaneCtx()
  const toast = useStore.getState().toast
  const notes = data?.notes ?? []
  const name = notes.some((n) => n.name === st.note) ? st.note : notes[0]?.name ?? ''
  const [text, setText] = useState('')
  const [loadedFor, setLoadedFor] = useState('')
  const [all, setAll] = useState<NoteFull[]>([])
  const [q, setQ] = useState('')
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!name || !window.millex) return
    api<string>('notes:read', name).then((t) => {
      setText(t)
      setLoadedFor(name)
    })
    if (name !== st.note) set({ note: name })
  }, [name])

  useEffect(() => {
    if (window.millex) api<NoteFull[]>('notes:all').then(setAll)
  }, [data?.notes.length, loadedFor])

  const write = (t: string): void => {
    setText(t)
    if (saveTimer.current) clearTimeout(saveTimer.current)
    const target = name
    saveTimer.current = setTimeout(() => void api('notes:write', target, t), 600)
  }

  // Shelf card dropped on Notes → embedded as a clip block with its source (SH.2).
  useEffect(() => {
    const onDrop = (e: Event): void => {
      const { pane, clip } = (e as CustomEvent<{ pane: string; clip: Clip }>).detail
      if (pane !== 'notes' || !name) return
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

  const title = text.split('\n').find((l) => l.trim())?.replace(/^#+\s*/, '') ?? name
  const backlinks = all.filter((n) => n.name !== name && n.text.includes(`[[${title}]]`))
  const cited = [...new Set([...text.matchAll(/@([a-z][\w-]*\d{2,4}[\w-]*)/gi)].map((m) => m[1]))].map((k) => data?.allItems.find((i) => i.key === k)).filter(Boolean) as Item[]
  const shown = notes.filter((n) => !q || n.title.toLowerCase().includes(q.toLowerCase()))
  const showList = ctx.width > 620 && !ctx.inCutout
  const showSide = ctx.width > 980 && !ctx.reserve

  const create = async (t: string, body = ''): Promise<void> => {
    const n = await api<string>('notes:create', t, body)
    set({ note: n, preview: false })
  }

  return (
    <>
      <PaneHeader
        title="Notes"
        chip={name ? title : undefined}
        research={false}
        spec="P5"
        actions={
          <>
            {name && <button className={`btn${st.preview ? '' : ' on'}`} onClick={() => set({ preview: !st.preview })} title="Toggle edit / preview">{st.preview ? 'Edit' : 'Preview'}</button>}
            {!ctx.tiny && name && (
              <Menu align="right" width={240} trigger={(o) => <button className="btn" data-spec-id="P5.5" onClick={o}>Export ▾</button>}>
                {(close) => (
                  <>
                    <div className="menu-item" onClick={() => { void api('clipboard:write', text); toast('Markdown copied', 'ok'); close() }}>Copy as markdown</div>
                    <div className="menu-item" onClick={async () => { await api('outputs:fromNote', name); toast('Web page written to outputs\\', 'ok'); close() }}>Web page → Outputs</div>
                    <div className="menu-item" onClick={async () => { await api('outputs:notePdf', name); toast('PDF written to outputs\\', 'ok'); close() }}>PDF → Outputs</div>
                    <div className="menu-item" style={{ color: '#FF8A8A' }} onClick={async () => { if (confirm(`Delete ${name}?`)) { await api('notes:delete', name); set({ note: '' }) } close() }}>Delete note</div>
                  </>
                )}
              </Menu>
            )}
          </>
        }
      />
      <div className="pane-body" style={{ flexDirection: 'row' }}>
        {showList && (
          <div data-spec-id="P5.1" style={{ width: 210, borderRight: '1px solid var(--line)', padding: '10px 8px', display: 'flex', flexDirection: 'column', gap: 2, fontSize: 13, flexShrink: 0, overflow: 'auto' }}>
            <input className="fld" placeholder="Filter notes" value={q} onChange={(e) => setQ(e.target.value)} style={{ padding: '4px 8px', marginBottom: 6 }} />
            {shown.map((n) => (
              <div key={n.name} className={`list-row${n.name === name ? ' sel' : ''}`} style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2, padding: '6px 9px' }} onClick={() => set({ note: n.name })}>
                <span style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>{n.title}</span>
                <span className="muted" style={{ fontSize: 10 }}>{new Date(n.updated).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
              </div>
            ))}
            <div className="row-flex" style={{ marginTop: 6, flexWrap: 'wrap' }}>
              <button className="btn sm" onClick={() => create('Untitled note')}>+ Note</button>
              <button className="btn sm" onClick={() => { const d = new Date().toISOString().slice(0, 10); const ex = notes.find((n) => n.title === `Daily · ${d}`); if (ex) set({ note: ex.name }); else void create(`Daily · ${d}`) }}>Daily</button>
            </div>
          </div>
        )}
        <div className="grow scroll" data-spec-id="P5.2" style={{ padding: ctx.inCutout ? '12px 14px' : '22px 32px', position: 'relative' }}>
          {ctx.reserve && ctx.reserve.corner !== 'strip' && st.preview && <div className="reserve-float" style={{ width: Math.max(0, ctx.reserve.w - (showList ? 220 : 20)), height: ctx.reserve.h - 70 }} />}
          {!name ? (
            <div className="col-flex" style={{ maxWidth: 480, gap: 12 }}>
              <strong style={{ fontSize: 16 }}>No notes yet</strong>
              <span className="muted">Notes are markdown files in this project's notes\ folder. Use @ to cite from your library and [[ to link notes.</span>
              <button className="btn pri" style={{ alignSelf: 'flex-start' }} onClick={() => create('Untitled note')}>New note</button>
            </div>
          ) : st.preview ? (
            <Markdown
              src={text}
              h={{
                citeExists: (k) => !!data?.allItems.some((i) => i.key === k),
                resolveImg: (p) => `millex-file://local/${encodeURIComponent(`${data?.researchRoot}\\${p.replace(/\//g, '\\')}`)}`,
                onCite: (k) => { const it = data?.allItems.find((i) => i.key === k); if (it) openItem(it, { beside: true }) },
                onLink: (t) => { const n = notes.find((x) => x.title === t); if (n) set({ note: n.name }); else void create(t) },
                onToggleTask: (line) => { const ls = text.split('\n'); ls[line] = ls[line].replace(/\[( |x)\]/i, (m) => (m.toLowerCase() === '[x]' ? '[ ]' : '[x]')); write(ls.join('\n')) }
              }}
            />
          ) : (
            <Editor value={text} onChange={write} items={data?.allItems ?? []} noteTitles={notes.map((n) => n.title)} />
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

function Editor({ value, onChange, items, noteTitles }: { value: string; onChange: (v: string) => void; items: Item[]; noteTitles: string[] }): ReactNode {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [pop, setPop] = useState<{ kind: '@' | '[['; q: string } | null>(null)
  const [sel, setSel] = useState(0)
  const options = useMemo(() => {
    if (!pop) return []
    const q = pop.q.toLowerCase()
    return pop.kind === '@'
      ? items.filter((i) => i.key && `${i.key} ${i.title} ${i.authors.join(' ')}`.toLowerCase().includes(q)).slice(0, 8).map((i) => ({ label: shortLabel(i), insert: `@${i.key} `, hint: i.key! }))
      : [...noteTitles, ...items.map((i) => shortLabel(i))].filter((t) => t.toLowerCase().includes(q)).slice(0, 8).map((t) => ({ label: t, insert: `[[${t}]]`, hint: '' }))
  }, [pop, items, noteTitles])

  useEffect(() => ref.current?.focus(), [])

  const detect = (v: string, caret: number): void => {
    const before = v.slice(0, caret)
    const at = before.match(/(?:^|\s)@([\w-]*)$/)
    const wl = before.match(/\[\[([^\]\n]*)$/)
    setPop(at ? { kind: '@', q: at[1] } : wl ? { kind: '[[', q: wl[1] } : null)
    setSel(0)
  }

  const apply = (insert: string): void => {
    const el = ref.current!
    const caret = el.selectionStart
    const before = value.slice(0, caret).replace(pop?.kind === '@' ? /@[\w-]*$/ : /\[\[[^\]\n]*$/, '')
    const next = before + insert + value.slice(caret)
    onChange(next)
    setPop(null)
    requestAnimationFrame(() => {
      el.focus()
      el.selectionStart = el.selectionEnd = before.length + insert.length
    })
  }

  return (
    <div style={{ position: 'relative', height: '100%' }}>
      <textarea
        ref={ref}
        className="mono"
        value={value}
        spellCheck={false}
        onChange={(e) => {
          onChange(e.target.value)
          detect(e.target.value, e.target.selectionStart)
        }}
        onKeyDown={(e) => {
          if (pop && options.length) {
            if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(options.length - 1, s + 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)) }
            else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); apply(options[sel].insert) }
            else if (e.key === 'Escape') setPop(null)
          }
        }}
        style={{ width: '100%', height: '100%', minHeight: 400, background: 'transparent', border: 0, outline: 'none', color: 'var(--text-2)', font: '13.5px/1.7 var(--mono)', resize: 'none' }}
        placeholder={'# Title\n\nWrite in markdown. @ cites from your library, [[ links notes, $x^2$ for maths.'}
      />
      {pop && options.length > 0 && (
        <div className="popover" style={{ position: 'absolute', left: 20, top: 40, width: 420 }}>
          <div className="grp">{pop.kind === '@' ? '@ cite from your library' : '[[ link a note or item'}</div>
          {options.map((o, i) => (
            <div key={o.insert} className={`menu-item${i === sel ? ' sel' : ''}`} onMouseDown={(e) => { e.preventDefault(); apply(o.insert) }}>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{o.label}</span>
              {o.hint && <span className="mono" style={{ fontSize: 11, color: 'var(--accent)', marginLeft: 'auto' }}>{o.hint}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
