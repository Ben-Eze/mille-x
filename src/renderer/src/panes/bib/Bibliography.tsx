// P9 · Bibliography: entries (P9.1), style preview (P9.2), checks (P9.3), export/sync (P9.4), key rule (P9.5).
// Phase 4 uses citeproc-js for real CSL styles; these formatters are simple stand-ins.
import type { ReactNode } from 'react'
import { PaneHeader, usePaneCtx } from '../PaneFrame'
import { useStore } from '@/state/store'
import { Seg } from '@/components/ui'
import { BIB, type BibEntry } from '@/mock/world'

const short = (a: string): string[] => a.split(' and ').map((x) => x.trim())

function format(e: BibEntry, style: string, i: number): string {
  const names = short(e.authors)
  const first = names[0].split(',')[0]
  switch (style) {
    case 'APA':
      return `${names.slice(0, 3).join(', ').replace(', others', '')}${names.length > 3 || e.authors.includes('others') ? ', et al.' : ''} (${e.year}). ${e.title}. ${e.venue}.`
    case 'IEEE':
      return `[${i + 1}] ${names[0].split(', ').reverse().join(' ')} et al., “${e.title},” ${e.venue}, ${e.year}.`
    case 'Harvard':
      return `${first} et al. (${e.year}) ‘${e.title}’, ${e.venue}.`
    default:
      return `@${e.type}{${e.key},\n  author = {${e.authors}},\n  title  = {${e.title}},\n  ${e.type === 'online' ? 'url    ' : 'journal'} = {${e.type === 'online' ? e.url : e.venue}},\n  year   = {${e.year}}\n}`
  }
}

export function Bibliography(): ReactNode {
  const st = useStore((s) => s.panes.bib)
  const cited = useStore((s) => s.panes.write.cited)
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('bib', patch)
  const ctx = usePaneCtx()
  const toast = useStore.getState().toast
  const missing = BIB.filter((b) => b.missing && !st.fixed)

  return (
    <>
      <PaneHeader title="Bibliography" chip={`${BIB.length} entries · references.bib`} research={false} spec="P9" />
      <div className="toolbar">
        <Seg spec="P9.2" options={['BibTeX', 'APA', 'IEEE', 'Harvard'] as const} value={st.style} onChange={(v) => set({ style: v })} />
        <span className="grow" />
        {!ctx.narrow && <span className="muted" style={{ fontSize: 11 }} data-spec-id="P9.5" title="Key rule: authorYEARword, editable, never changes once cited">key: authorYEARword</span>}
      </div>
      {missing.length > 0 && (
        <div data-spec-id="P9.3" style={{ margin: '10px 12px 0', padding: 10, borderRadius: 8, background: '#2A2116', border: '1px solid #5A4520', fontSize: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <span>1 web item has no access date · 0 duplicates</span>
          <button className="btn" onClick={() => { set({ fixed: true }); toast('Added urldate = 2026-11-29', 'ok') }}>Fix</button>
        </div>
      )}
      <div className="pane-body scroll" data-spec-id="P9.1" style={{ display: 'block' }}>
        {BIB.map((e, i) => {
          const isCited = cited.includes(e.key)
          return (
            <div key={e.key} style={{ padding: '9px 12px', borderBottom: '1px solid var(--line-soft)', display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <div className="row-flex">
                <span className="mono" style={{ fontSize: 11, color: 'var(--accent)' }}>{e.key}</span>
                {e.missing && !st.fixed && <span className="chip" style={{ color: 'var(--accent)', fontSize: 10 }}>missing {e.missing}</span>}
                <span className="grow" />
                <button className="btn sm ghost" onClick={() => { navigator.clipboard?.writeText(`\\cite{${e.key}}`); toast(`Copied \\cite{${e.key}}`, 'ok') }}>\cite</button>
              </div>
              <span className={st.style === 'BibTeX' ? 'mono' : undefined} style={{ whiteSpace: st.style === 'BibTeX' ? 'pre-wrap' : 'normal', fontSize: st.style === 'BibTeX' ? 11 : 12, color: 'var(--text-2)', lineHeight: 1.45, userSelect: 'text' }}>
                {format(e, st.style, i)}
              </span>
              <span className="muted" style={{ fontSize: 11 }}>{e.used ? `Used in: ${e.used}${isCited ? ', lab-report.tex' : ''}` : isCited ? 'Used in: lab-report.tex' : 'Not cited yet'}</span>
            </div>
          )
        })}
      </div>
      <div data-spec-id="P9.4" className="row-flex" style={{ padding: '9px 12px', borderTop: '1px solid var(--line)', flexShrink: 0, flexWrap: 'wrap' }}>
        <button className="btn" onClick={() => toast('Wrote outputs\\references.bib', 'ok')}>Export .bib</button>
        <button className="btn" onClick={() => { navigator.clipboard?.writeText(BIB.map((e, i) => format(e, st.style === 'BibTeX' ? 'APA' : st.style, i)).join('\n')); toast(`Copied ${BIB.length} entries (${st.style === 'BibTeX' ? 'APA' : st.style})`, 'ok') }}>Copy formatted</button>
        <button className="btn pri" onClick={() => toast('references.bib synced to Overleaf (mock)', 'ok')}>Sync to Overleaf</button>
      </div>
    </>
  )
}
