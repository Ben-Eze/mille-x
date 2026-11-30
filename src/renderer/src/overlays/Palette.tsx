// O1 · Command palette (Ctrl+K): items, notes, clips, code, map nodes and commands in one box.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { allCommands, primaryKey, run } from '@/commands/registry'
import { useStore } from '@/state/store'
import { api, authorsShort, itemById, useData } from '@/state/data'
import { openItem } from '@/state/open'
import { TYPE_LABEL } from '@/components/colours'
import { Keys, Seg } from '@/components/ui'
import { STATUS_LABEL } from '@shared/tickets'

interface Row {
  group: string
  title: string
  snippet?: string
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
  const data = useData((d) => d.data)
  const [q, setQ] = useState(String(s.overlay?.props?.q ?? ''))
  const [scope, setScope] = useState<'This project' | 'All projects'>('This project')
  const [sel, setSel] = useState(0)
  const [hits, setHits] = useState<{ kind: string; ref: string; title: string; snippet: string; page?: number }[]>([])
  // Full-text search (items, notes, clips, highlights and PDF text) from the local index.
  useEffect(() => {
    if (q.trim().length < 2 || !window.millex) return setHits([])
    const t = setTimeout(() => api<typeof hits>('search:query', q, scope === 'All projects' ? 'all' : 'project').then(setHits).catch(() => setHits([])), 140)
    return () => clearTimeout(t)
  }, [q, scope])
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])


  const rows = useMemo<Row[]>(() => {
    const out: Row[] = []
    const pool = scope === 'All projects' ? data?.allItems ?? [] : data?.items ?? []
    for (const r of pool.filter((r) => fuzzy(q, `${r.title} ${r.authors.join(' ')} ${r.year ?? ''} ${r.key ?? ''} ${r.tags.join(' ')}`))) {
      out.push({ group: 'Items', title: `${authorsShort(r)} ${r.year ?? ''} · ${r.title}`, sub: TYPE_LABEL[r.type] + (r.home && r.home !== data?.project.slug ? ` · from ${r.home}` : ''), go: (b) => { s.closeOverlay(); openItem(r, { beside: b }) } })
    }
    for (const n of (data?.notes ?? []).filter((n) => fuzzy(q, n.title))) out.push({ group: 'Notes', title: n.title, sub: n.name, go: (b) => { s.closeOverlay(); s.setPane('notes', { note: n.name }); s.openPane('notes', b ? 'beside' : 'focus') } })
    for (const c of (data?.shelf ?? []).filter((c) => fuzzy(q, c.text + ' ' + c.src))) out.push({ group: 'Clips', title: c.text, sub: c.src, go: () => { s.closeOverlay(); useStore.setState({ shelfOpen: true, shelfQuery: c.text.slice(0, 20) }) } })
    for (const t of (data?.tickets ?? []).filter((t) => fuzzy(q, `${t.key} ${t.title} ${t.labels.join(' ')}`)).sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done')).slice(0, q ? 30 : 6)) {
      out.push({ group: 'Tickets', title: `${t.star ? '★ ' : ''}${t.key} · ${t.title}`, sub: STATUS_LABEL[t.status], go: (b) => { s.closeOverlay(); s.setPane('board', { sel: t.key, detail: t.key }); s.openPane('board', b ? 'beside' : 'focus') } })
    }
    for (const o of (data?.outputs ?? []).filter((o) => fuzzy(q, o.name))) out.push({ group: 'Outputs', title: o.name, sub: o.kind, go: (b) => { s.closeOverlay(); s.setPane('outputs', { sel: o.name }); s.openPane('outputs', b ? 'beside' : 'focus') } })
    for (const c of allCommands().filter((c) => !c.hidden && !c.scope && fuzzy(q, `${c.title} ${c.group} ${c.id}`))) {
      out.push({ group: c.group === 'Scenes' ? 'Scenes (mock artboards)' : 'Commands', title: c.title, sub: c.group === 'Scenes' ? undefined : c.group, keys: primaryKey(c.id), go: () => { s.closeOverlay(); run(c.id, 'palette') } })
    }
    // Full-text hits not already listed above (mainly PDF pages, highlights and note bodies).
    for (const h of hits) {
      if (h.kind === 'item' || (h.kind === 'note' && out.some((r) => r.group === 'Notes' && r.title === h.title))) continue
      const it = h.kind === 'pdf' || h.kind === 'annotation' ? itemById(h.ref) : undefined
      out.push({
        group: 'Full text',
        title: h.snippet.replace(/\[\[|\]\]/g, ''),
        snippet: h.snippet,
        sub: h.kind === 'pdf' ? `${it ? authorsShort(it) + ' ' + (it.year ?? '') : h.title} · p.${h.page}` : h.kind === 'annotation' ? `your highlight · ${h.title.slice(0, 30)}` : h.kind === 'clip' ? 'clip' : `note · ${h.title}`,
        go: (b) => {
          s.closeOverlay()
          if (it) {
            openItem(it, { beside: b })
            if (h.page) s.setPane('reader', { doc: it.id, gotoPage: h.page })
          } else if (h.kind === 'note') {
            s.setPane('notes', { note: h.ref.split('/').pop() ?? '' })
            s.openPane('notes', b ? 'beside' : 'focus')
          } else useStore.setState({ shelfOpen: true, shelfQuery: h.snippet.replace(/\[\[|\]\]/g, '').slice(0, 20) })
        }
      })
    }
    // With an empty query keep the list short and useful.
    if (!q) return [...out.filter((r) => r.group === 'Items').slice(0, 4), ...out.filter((r) => r.group === 'Notes').slice(0, 2), ...out.filter((r) => r.group === 'Commands').slice(0, 8), ...out.filter((r) => r.group.startsWith('Scenes')).slice(0, 3)]
    return out.slice(0, 60)
  }, [q, scope, s, data, hits])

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
                  <span className="grow" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {r.snippet ? r.snippet.split(/(\[\[[^\]]*\]\])/).map((p, j) => (p.startsWith('[[') ? <mark key={j} style={{ background: 'rgba(242,165,65,.3)', color: 'var(--text)', borderRadius: 3 }}>{p.slice(2, -2)}</mark> : p)) : r.title}
                  </span>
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
