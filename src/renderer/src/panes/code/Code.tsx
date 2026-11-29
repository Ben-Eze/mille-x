// P6 · Code: sidebar (P6.1), editor (P6.2), Open in VS Code (P6.3), snippet/clone/run (P6.4), linked items (P6.5).
// Phase 8 swaps the read-only view for Monaco; Open in VS Code runs `code -g path:line`.
import { useMemo, useState, type ReactNode } from 'react'
import { PaneHeader, usePaneCtx } from '../PaneFrame'
import { useStore } from '@/state/store'
import { CODE_DIR, CODE_FILES, REPOS, SNIPPETS } from '@/mock/world'
import { Seg } from '@/components/ui'

const KW = /\b(import|from|as|def|class|return|for|in|if|else|elif|range|with|lambda|None|True|False|while|not|and|or|self)\b/g

function highlight(line: string): ReactNode {
  if (/^\s*#/.test(line) || /^\s*"""/.test(line) || /^\s*[A-Z][\w ,.()-]*\.$/.test(line)) return <span className="cc">{line}</span>
  const out: ReactNode[] = []
  const re = /("[^"]*"|'[^']*'|#.*$|\b\d+\.?\d*(?:e-?\d+)?\b|\b(?:import|from|as|def|class|return|for|in|if|else|elif|range|with|lambda|None|True|False|while|not|and|or|self)\b|\bnp\.\w+|\b(?:rk4|l96|simulate|valid_time|patches|quad|LocalESN)\b)/g
  let last = 0
  let m: RegExpExecArray | null
  let k = 0
  while ((m = re.exec(line))) {
    if (m.index > last) out.push(line.slice(last, m.index))
    const t = m[0]
    const cls = t.startsWith('#') ? 'cc' : /^["']/.test(t) ? 'cs' : /^\d/.test(t) ? 'cn' : KW.test(t) ? 'ck' : 'cf'
    KW.lastIndex = 0
    out.push(<span key={k++} className={cls}>{t}</span>)
    last = m.index + t.length
  }
  out.push(line.slice(last))
  return out
}

export function Code(): ReactNode {
  const st = useStore((s) => s.panes.code)
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('code', patch)
  const ctx = usePaneCtx()
  const toast = useStore.getState().toast
  const [drag, setDrag] = useState<number | null>(null)
  const src = CODE_FILES[st.file] ?? ''
  const lines = useMemo(() => src.split('\n'), [src])
  const sel = st.sel
  const showSide = ctx.width > 560

  return (
    <>
      <PaneHeader
        title="Code"
        chip={CODE_DIR}
        research={false}
        spec="P6"
        actions={
          <>
            {!ctx.narrow && <button className="btn" data-spec-id="P6.4" onClick={() => toast('New snippet in D:\\mille-x\\snippets · placeholder', 'info')}>+ Snippet</button>}
            {!ctx.narrow && <button className="btn" onClick={() => toast('Clone repo into the code folder · placeholder', 'info')}>Clone repo</button>}
            <button className="btn" onClick={() => set({ out: !st.out })}>Run ▸</button>
            <button className="btn pri" data-spec-id="P6.3" onClick={() => toast(`code -g ${CODE_DIR}\\${st.file}:${sel?.[0] ?? 1} · opens real VS Code (Phase 8)`, 'info')}>
              {ctx.tiny ? 'VS Code' : 'Open in VS Code'}
            </button>
          </>
        }
      />
      <div className="pane-body" style={{ flexDirection: 'row' }}>
        {showSide && (
          <div data-spec-id="P6.1" style={{ width: 190, borderRight: '1px solid var(--line)', padding: '8px 6px', display: 'flex', flexDirection: 'column', gap: 2, fontSize: 12, flexShrink: 0, overflow: 'auto' }}>
            <Seg options={['Projects', 'Repos', 'Snippets'] as const} value={st.side} onChange={(v) => set({ side: v })} />
            <div style={{ height: 6 }} />
            {st.side === 'Projects' && (
              <>
                <span className="mono" style={{ padding: '4px 8px', color: 'var(--text-2)' }}>▾ l96-sparse</span>
                {Object.keys(CODE_FILES).map((f) => (
                  <span key={f} className={`list-row mono${f === st.file ? ' sel' : ''}`} style={{ fontSize: 12, padding: '4px 8px 4px 20px' }} onClick={() => set({ file: f, sel: null })}>
                    {f}
                  </span>
                ))}
                <span className="mono muted" style={{ padding: '4px 8px' }}>▸ mille-x</span>
              </>
            )}
            {st.side === 'Repos' && REPOS.map((r) => <span key={r} className="list-row mono" style={{ fontSize: 11, padding: '5px 8px' }}>{r}</span>)}
            {st.side === 'Snippets' && SNIPPETS.map((r) => <span key={r} className="list-row mono" style={{ fontSize: 11, padding: '5px 8px' }}>{r}</span>)}
          </div>
        )}
        <div className="grow" data-spec-id="P6.2" style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          <div style={{ display: 'flex', gap: 2, padding: '6px 8px 0', background: 'var(--bg-canvas)', flexShrink: 0 }}>
            <span className="mono" style={{ fontSize: 12, padding: '6px 12px', background: 'var(--bg-pane)', borderRadius: '7px 7px 0 0' }}>{st.file}</span>
          </div>
          <div className="scroll" style={{ flex: 1, position: 'relative', padding: '10px 0', userSelect: 'none' }} onMouseUp={() => setDrag(null)}>
            {lines.map((l, i) => {
              const n = i + 1
              const inSel = sel && n >= sel[0] && n <= sel[1]
              return (
                <div
                  key={i}
                  style={{ display: 'flex', font: '13px/22px var(--mono)', whiteSpace: 'pre', background: inSel ? 'rgba(242,165,65,.13)' : undefined, borderLeft: `3px solid ${inSel ? '#F2A541' : 'transparent'}`, cursor: 'text' }}
                  onMouseDown={() => { setDrag(n); set({ sel: [n, n] }) }}
                  onMouseEnter={() => drag !== null && set({ sel: [Math.min(drag, n), Math.max(drag, n)] })}
                >
                  <span style={{ width: 46, textAlign: 'right', paddingRight: 14, color: 'var(--faint)', flexShrink: 0 }}>{n}</span>
                  <span style={{ color: '#D4D8DD' }}>{highlight(l)}</span>
                </div>
              )
            })}
            {sel && drag === null && (
              <div style={{ position: 'absolute', left: 70, top: sel[1] * 22 + 14, display: 'flex', gap: 6, background: 'var(--bg-pane)', border: '1px solid var(--line-strong)', borderRadius: 8, padding: 5, boxShadow: '0 8px 24px rgba(0,0,0,.4)', zIndex: 3 }}>
                <button className="btn" onClick={() => { useStore.getState().addClip({ tag: 'CODE', text: lines[sel[0] - 1].trim() + (sel[1] > sel[0] ? ' …' : ''), src: `${st.file}:${sel[0]}${sel[1] > sel[0] ? '-' + sel[1] : ''}`, srcPane: 'code' }); set({ sel: null }) }}>Clip → shelf</button>
                <button className="btn">Annotate</button>
                <button className="btn" onClick={() => toast('Linked to Pathak 2018 · “implements”', 'ok')}>Link to paper</button>
              </div>
            )}
          </div>
          {st.out && (
            <div className="mono" style={{ height: 150, borderTop: '1px solid var(--line)', background: '#0B0D10', padding: '10px 14px', fontSize: 12, lineHeight: '19px', color: 'var(--text-2)', whiteSpace: 'pre-wrap', overflow: 'auto', flexShrink: 0 }}>
              {`> python l96_sparse.py   (runs in a Claude/terminal pane in Phase 8)\nvalid time (Lyapunov):  persistence 0.23 ± 0.05 · linear 0.19 ± 0.05 · quadratic 1.13 ± 0.33 · ESN 2.30 ± 0.51\nhidden-variable RMSE:   neighbour average 1.09 · ESN observer 0.53\nwrote results.json, l96_results.png`}
            </div>
          )}
          <div data-spec-id="P6.5" className="row-flex muted" style={{ borderTop: '1px solid var(--line)', padding: '6px 12px', fontSize: 12, flexShrink: 0 }}>
            Implements <span className="chip" style={{ color: 'var(--text)' }}>Pathak 2018 · Lu 2017</span>
            <span className="grow" />
            {!ctx.narrow && 'VS Code extension: connected'} <span className="dot" style={{ background: 'var(--green)' }} />
          </div>
        </div>
      </div>
    </>
  )
}
