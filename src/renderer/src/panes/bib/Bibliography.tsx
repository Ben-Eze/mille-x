// P9 · Bibliography: entries (P9.1), style preview (P9.2), checks (P9.3), export/sync (P9.4), key rule (P9.5).
// Built from the items this project uses. BibTeX is generated in main (src/main/bib.ts); the other styles here.
import { useEffect, useState, type ReactNode } from 'react'
import type { Item } from '@shared/types'
import { PaneHeader, usePaneCtx } from '../PaneFrame'
import { useStore } from '@/state/store'
import { api, useData } from '@/state/data'
import { openItem } from '@/state/open'
import { Seg } from '@/components/ui'

function names(it: Item): { first: string; last: string }[] {
  return it.authors.map((a) => {
    if (a.includes(',')) {
      const [last, first] = a.split(',').map((s) => s.trim())
      return { first, last }
    }
    const p = a.trim().split(/\s+/)
    return { last: p.pop() ?? a, first: p.join(' ') }
  })
}
const initials = (first: string): string => first.split(/[\s-]+/).filter(Boolean).map((n) => n[0] + '.').join(' ')

export function format(it: Item, style: string, i: number): string {
  const n = names(it)
  const venue = it.venue && it.venue !== 'arXiv' ? it.venue : it.arxiv ? `arXiv:${it.arxiv}` : it.site ?? ''
  const tail = it.doi ? ` https://doi.org/${it.doi}` : it.url ? ` ${it.url}` : ''
  switch (style) {
    case 'APA': {
      const au = n.length > 20 ? n.slice(0, 19) : n
      const list = au.map((a) => `${a.last}, ${initials(a.first)}`.trim())
      const who = list.length > 1 ? `${list.slice(0, -1).join(', ')}, & ${list[list.length - 1]}` : list[0] ?? it.site ?? ''
      return `${who} (${it.year ?? 'n.d.'}). ${it.title}. ${venue ? `${venue}.` : ''}${tail}`
    }
    case 'IEEE': {
      const list = n.slice(0, 3).map((a) => `${initials(a.first)} ${a.last}`.trim())
      return `[${i + 1}] ${list.join(', ')}${n.length > 3 ? ' et al.' : ''}, “${it.title},” ${venue}${venue ? ', ' : ''}${it.year ?? 'n.d.'}.${tail}`
    }
    case 'Harvard': {
      const who = n.length > 3 ? `${n[0].last} et al.` : n.map((a) => a.last).join(', ').replace(/, ([^,]*)$/, ' and $1') || it.site || ''
      return `${who} (${it.year ?? 'n.d.'}) ‘${it.title}’, ${venue}.${it.type === 'web' || it.type === 'video' ? ` Available at: ${it.url} (Accessed: ${it.added.slice(0, 10)}).` : tail}`
    }
    default:
      return ''
  }
}

export function Bibliography(): ReactNode {
  const st = useStore((s) => s.panes.bib)
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('bib', patch)
  const data = useData((s) => s.data)
  const ctx = usePaneCtx()
  const toast = useStore.getState().toast
  const [bibtex, setBibtex] = useState('')
  const entries = (data?.items ?? []).filter((i) => i.key && i.type !== 'snippet').sort((a, b) => (a.key ?? '').localeCompare(b.key ?? ''))

  useEffect(() => {
    if (window.millex) api<string>('bib:text').then(setBibtex)
  }, [data])
  const blocks = Object.fromEntries(bibtex.split(/\n\n(?=@)/).map((b) => [b.match(/\{([^,]+),/)?.[1] ?? '', b]))

  // P9.3 checks: duplicates and missing fields
  const keyCount = new Map<string, number>()
  entries.forEach((e) => keyCount.set(e.key!, (keyCount.get(e.key!) ?? 0) + 1))
  const dupTitles = entries.filter((e, i) => entries.findIndex((x) => x.title.toLowerCase() === e.title.toLowerCase()) !== i)
  const missing = entries.filter((e) => !e.authors.length || !e.year)
  const checks = [
    dupTitles.length && `${dupTitles.length} possible duplicate${dupTitles.length > 1 ? 's' : ''}`,
    missing.length && `${missing.length} missing author or year`,
    [...keyCount.values()].some((n) => n > 1) && 'duplicate citation keys'
  ].filter(Boolean)

  return (
    <>
      <PaneHeader title="Bibliography" chip={`${entries.length} entries`} research={false} spec="P9" />
      <div className="toolbar">
        <Seg spec="P9.2" options={['BibTeX', 'APA', 'IEEE', 'Harvard'] as const} value={st.style} onChange={(v) => set({ style: v })} />
        <span className="grow" />
        {!ctx.narrow && <span className="muted" style={{ fontSize: 11 }} data-spec-id="P9.5" title="Key rule: authorYEARword, editable in the Library drawer">key: authorYEARword</span>}
      </div>
      {checks.length > 0 && (
        <div data-spec-id="P9.3" style={{ margin: '10px 12px 0', padding: 10, borderRadius: 8, background: 'var(--cite-bg)', border: '1px solid var(--warn-line)', fontSize: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <span>{checks.join(' · ')}</span>
          <button className="btn" onClick={() => { useStore.getState().setPane('library', { filter: 'All', sel: (missing[0] ?? dupTitles[0])?.id ?? null }); useStore.getState().openPane('library') }}>Fix</button>
        </div>
      )}
      <div className="pane-body scroll" data-spec-id="P9.1" style={{ display: 'block' }}>
        {entries.length === 0 && <div className="muted" style={{ padding: 20, lineHeight: 1.6 }}>No entries yet. Items you add to this project appear here with a citation key.</div>}
        {entries.map((e, i) => (
          <div key={e.id} style={{ padding: '9px 12px', borderBottom: '1px solid var(--line-soft)', display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <div className="row-flex">
              <span className="mono" style={{ fontSize: 11, color: 'var(--accent)', cursor: 'pointer' }} onClick={() => openItem(e)} title="Open">{e.key}</span>
              {(!e.authors.length || !e.year) && <span className="chip" style={{ color: 'var(--accent)', fontSize: 10 }}>missing {!e.authors.length ? 'author' : 'year'}</span>}
              <span className="grow" />
              <button className="btn sm ghost" onClick={() => { void api('clipboard:write', `\\cite{${e.key}}`); toast(`Copied \\cite{${e.key}}`, 'ok') }}>\cite</button>
            </div>
            <span className={st.style === 'BibTeX' ? 'mono' : undefined} style={{ whiteSpace: st.style === 'BibTeX' ? 'pre-wrap' : 'normal', fontSize: st.style === 'BibTeX' ? 11 : 12, color: 'var(--text-2)', lineHeight: 1.45, userSelect: 'text' }}>
              {st.style === 'BibTeX' ? blocks[e.key!] ?? '' : format(e, st.style, i)}
            </span>
          </div>
        ))}
      </div>
      <div data-spec-id="P9.4" className="row-flex" style={{ padding: '9px 12px', borderTop: '1px solid var(--line)', flexShrink: 0, flexWrap: 'wrap' }}>
        <button className="btn" onClick={async () => { const p = await api<string>('bib:export'); toast(`Wrote ${p.split(/[\\/]/).slice(-2).join('\\')}`, 'ok') }}>Export .bib</button>
        <button className="btn" onClick={() => { const style = st.style === 'BibTeX' ? 'APA' : st.style; void api('clipboard:write', st.style === 'BibTeX' ? bibtex : entries.map((e, i) => format(e, style, i)).join('\n')); toast(`Copied ${entries.length} entries (${st.style})`, 'ok') }}>Copy {st.style === 'BibTeX' ? '.bib' : 'formatted'}</button>
        <button className="btn pri" onClick={async () => { await api('bib:export'); void api('clipboard:write', bibtex); toast('references.bib written to outputs\\ and copied · paste or upload it in Overleaf', 'ok') }}>Sync to Overleaf</button>
      </div>
    </>
  )
}
