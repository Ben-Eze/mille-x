// O1 · Command palette (Ctrl+K): items, notes, clips, code, map nodes and commands in one box.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { allCommands, primaryKey, run } from '@/commands/registry'
import { useStore } from '@/state/store'
import { CODE_FILES, LIB_ROWS, NOTES, type LibRow } from '@/mock/world'
import type { PaneType } from '@/panes/registry'
import { Keys, Seg } from '@/components/ui'

interface Row {
  group: string
  title: string
  sub?: string
  keys?: string
  go: (beside: boolean) => void
}

const fuzzy = (q: string, s: string): boolean => {
  if (!q) return true
  const t = s.toLowerCase()
  return q.toLowerCase().split(/\s+/).every((w) => t.includes(w))
}

export function Palette(): ReactNode {
  const s = useStore()
  const [q, setQ] = useState(String(s.overlay?.props?.q ?? ''))
  const [scope, setScope] = useState<'This project' | 'All projects'>('This project')
  const [sel, setSel] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])

  const open = (pane: PaneType, beside: boolean, after?: () => void): void => {
    s.closeOverlay()
    s.openPane(pane, beside ? 'beside' : 'focus')
    after?.()
  }

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = []
    const inScope = (r: LibRow): boolean => scope === 'All projects' || r.usedIn.includes('PhD thesis')
    for (const r of LIB_ROWS.filter(inScope).filter((r) => fuzzy(q, `${r.t} ${r.authors} ${r.y ?? ''} ${r.key ?? ''}`))) {
      out.push({
        group: 'Items', title: `${r.authors} ${r.y ?? ''} · ${r.t}`, sub: r.type + (r.home ? ` · from ${r.home}` : ''),
        go: (b) => open(r.type === 'Web' || r.type === 'Video' || r.type === 'Repo' ? 'browser' : 'reader', b, () => r.id === 'aa' && s.setPane('reader', { doc: 'aardvark' }))
      })
    }
    for (const n of NOTES.filter((n) => fuzzy(q, n.title))) out.push({ group: 'Notes', title: n.title, sub: `${n.kind} · ${n.updated}`, go: (b) => open('notes', b, () => s.setPane('notes', { note: n.id })) })
    for (const c of s.shelf.filter((c) => fuzzy(q, c.text + ' ' + c.src))) out.push({ group: 'Clips', title: c.text, sub: c.src, go: () => { s.closeOverlay(); useStore.setState({ shelfOpen: true }) } })
    for (const f of Object.keys(CODE_FILES).filter((f) => fuzzy(q, f))) out.push({ group: 'Code', title: f, sub: 'l96-sparse', go: (b) => open('code', b, () => s.setPane('code', { file: f })) })
    for (const c of allCommands().filter((c) => !c.hidden && !c.scope && fuzzy(q, `${c.title} ${c.group} ${c.id}`))) {
      out.push({ group: c.group === 'Scenes' ? 'Scenes (mock artboards)' : 'Commands', title: c.title, sub: c.group === 'Scenes' ? undefined : c.group, keys: primaryKey(c.id), go: () => { s.closeOverlay(); run(c.id, 'palette') } })
    }
    // With an empty query keep the list short and useful.
    if (!q) return [...out.filter((r) => r.group === 'Items').slice(0, 4), ...out.filter((r) => r.group === 'Notes').slice(0, 2), ...out.filter((r) => r.group === 'Commands').slice(0, 8), ...out.filter((r) => r.group.startsWith('Scenes')).slice(0, 3)]
    return out.slice(0, 60)
  }, [q, scope, s])

  useEffect(() => setSel(0), [q, scope])

  const onKey = (e: React.KeyboardEvent): void => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((i) => Math.min(rows.length - 1, i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((i) => Math.max(0, i - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); rows[sel]?.go(e.shiftKey) }
  }

  useEffect(() => {
    document.querySelector('.pal-row.sel')?.scrollIntoView({ block: 'nearest' })
  }, [sel])

  let lastGroup = ''
  return (
    <>
      <div className="scrim" onMouseDown={s.closeOverlay} />
      <div className="overlay fadein" data-spec-id="O1" style={{ position: 'fixed', left: '50%', top: '12vh', transform: 'translateX(-50%)', width: 'min(680px, 92vw)', overflow: 'hidden', display: 'flex', flexDirection: 'column', maxHeight: '72vh' }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '12px 16px', borderBottom: '1px solid var(--line)' }}>
          <span className="muted" style={{ fontSize: 16 }}>⌕</span>
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder="Search items, notes, clips, code, or run a command" style={{ flex: 1, background: 'transparent', border: 0, outline: 'none', color: 'var(--text)', font: '400 16px var(--font)' }} />
          <Seg options={['This project', 'All projects'] as const} value={scope} onChange={setScope} />
        </div>
        <div className="scroll" style={{ padding: 6 }}>
          {rows.length === 0 && <div className="muted" style={{ padding: 16 }}>Nothing matches “{q}”.</div>}
          {rows.map((r, i) => {
            const head = r.group !== lastGroup ? <div className="grp">{r.group}</div> : null
            lastGroup = r.group
            return (
              <div key={i}>
                {head}
                <div className={`list-row pal-row${i === sel ? ' sel' : ''}`} onMouseEnter={() => setSel(i)} onClick={(e) => r.go(e.shiftKey)}>
                  <span className="grow" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.title}</span>
                  {r.sub && <span className="muted" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>{r.sub}</span>}
                  <Keys k={r.keys} />
                </div>
              </div>
            )
          })}
        </div>
        <div className="row-flex muted" style={{ gap: 16, padding: '8px 16px', borderTop: '1px solid var(--line)', fontSize: 11 }}>
          <span>↵ open in focus</span>
          <span>⇧ ↵ open beside</span>
          <span>↑ ↓ move</span>
          <span style={{ marginLeft: 'auto' }}>Try “scene” to see every mock screen</span>
        </div>
      </div>
    </>
  )
}
