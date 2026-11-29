// P8 · Claude: tabs (P8.1), Claude Code terminal (P8.2), claude.ai web view (P8.3), context bar (P8.4).
// Subscription only (D9): Phase 8 runs the real `claude` CLI in node-pty + xterm.js and embeds claude.ai.
// Never add Anthropic API / Agent SDK calls here.
import { useState, type ReactNode } from 'react'
import { PaneHeader, usePaneCtx } from '../PaneFrame'
import { useStore } from '@/state/store'
import { run, tooltip } from '@/commands/registry'
import { Check, Seg } from '@/components/ui'
import { CLAUDE_A, CLAUDE_Q, CODE_DIR, CONTEXT_ITEMS } from '@/mock/world'

export function Claude(): ReactNode {
  const st = useStore((s) => s.panes.claude)
  const set = (patch: Partial<typeof st>): void => useStore.getState().setPane('claude', patch)
  const ctx = usePaneCtx()
  const [items, setItems] = useState(CONTEXT_ITEMS)
  const [lines, setLines] = useState<string[]>([])
  const [input, setInput] = useState('')
  const [chat, setChat] = useState<{ role: 'user' | 'assistant'; text: string }[]>([
    { role: 'user', text: CLAUDE_Q },
    { role: 'assistant', text: CLAUDE_A }
  ])

  const write = (): void => {
    set({ ctxOpen: false, term: 1 })
    useStore.getState().toast(`Wrote CONTEXT.md in ${CODE_DIR}`, 'ok')
  }

  return (
    <>
      <PaneHeader
        title="Claude"
        chip={st.tab === 'code' ? `cwd ${CODE_DIR} · subscription` : 'claude.ai'}
        research={false}
        spec="P8"
        actions={<Seg spec="P8.1" options={['code', 'web'] as const} value={st.tab} onChange={(v) => set({ tab: v })} labels={{ code: 'Claude Code', web: 'claude.ai' }} />}
        more={[{ label: 'New Claude Code session', run: () => setLines([]) }, { label: 'Resume last session', run: () => useStore.getState().toast('claude --resume · placeholder', 'info') }]}
      />
      <div className="pane-body">
        {st.tab === 'code' ? (
          <div
            data-spec-id="P8.2"
            className="mono scroll"
            style={{ flex: 1, background: '#0B0D10', padding: '14px 16px', fontSize: 13, lineHeight: '21px', color: '#C9CED4', whiteSpace: 'pre-wrap' }}
            onDragOver={(e) => e.preventDefault()}
          >
            {`${CODE_DIR}> claude\n\n`}
            <span className="muted">Claude Code · logged in with your Claude plan (no API key)</span>
            {'\n\n'}
            {st.term === 1 && (
              <>
                {'> Read CONTEXT.md. Add a plot of the hidden-variable reconstruction to plot.py.\n\n'}
                <span style={{ color: '#F2A541' }}>●</span> {'Read CONTEXT.md (trail, 1 paper, 1 clip, 1 note)\n'}
                <span style={{ color: '#F2A541' }}>●</span> {'Read l96_sparse.py, results.json\n'}
                <span style={{ color: '#F2A541' }}>●</span> {'Edit plot.py\n\n'}
              </>
            )}
            {lines.map((l, i) => (
              <span key={i}>
                {'> ' + l + '\n'}
                <span className="muted">{'  (mock terminal · the real CLI runs here in Phase 8)\n\n'}</span>
              </span>
            ))}
            {'> '}
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && input.trim()) {
                  setLines([...lines, input])
                  setInput('')
                }
              }}
              style={{ background: 'transparent', border: 0, outline: 'none', color: '#C9CED4', font: 'inherit', width: '80%', caretColor: '#C9CED4' }}
              placeholder=""
            />
          </div>
        ) : (
          <div data-spec-id="P8.3" style={{ flex: 1, background: '#1F1E1D', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div style={{ padding: '10px 16px', font: '500 13px var(--font)', color: '#C2C0B6', borderBottom: '1px solid #33312E' }}>Toy test for sparse sensors</div>
            <div className="scroll" style={{ flex: 1, padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              {chat.map((m, i) =>
                m.role === 'user' ? (
                  <div key={i} style={{ alignSelf: 'flex-end', background: '#393937', color: '#F5F4EE', borderRadius: 12, padding: '10px 14px', fontSize: 14, lineHeight: 1.5, maxWidth: '85%' }}>{m.text}</div>
                ) : (
                  <div key={i} style={{ color: '#E8E6DC', fontSize: 14, lineHeight: 1.6, maxWidth: '96%', userSelect: 'text' }}>{m.text}</div>
                )
              )}
            </div>
            <div style={{ margin: '0 18px 14px', background: '#30302E', border: '1px solid #45443F', borderRadius: 14, padding: '10px 14px' }}>
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && input.trim()) {
                    setChat([...chat, { role: 'user', text: input }, { role: 'assistant', text: 'Mock reply: the real claude.ai page is embedded here in Phase 8, signed in with your account.' }])
                    setInput('')
                  }
                }}
                placeholder="Reply to Claude…"
                style={{ width: '100%', background: 'transparent', border: 0, outline: 'none', color: '#F5F4EE', font: '14px var(--font)' }}
              />
            </div>
          </div>
        )}
        <div data-spec-id="P8.4" style={{ borderTop: '1px solid var(--line)', padding: 10, display: 'flex', flexDirection: 'column', gap: 8, flexShrink: 0 }}>
          {st.ctxOpen && (
            <div className="fadein" style={{ background: 'var(--bg-raised)', border: '1px solid var(--line-strong)', borderRadius: 10, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 7 }}>
              <strong style={{ fontSize: 12 }}>Hand over context · CONTEXT.md will include</strong>
              {items.map((c, i) => (
                <Check key={c.label} on={c.on} onChange={(v) => setItems(items.map((x, j) => (j === i ? { ...x, on: v } : x)))}>
                  {c.label}
                </Check>
              ))}
              <div className="row-flex">
                <button className="btn pri" onClick={write}>Write CONTEXT.md</button>
                <button className="btn" onClick={() => set({ ctxOpen: false })}>Cancel</button>
                {!ctx.narrow && <span className="muted" style={{ fontSize: 11 }}>→ {CODE_DIR}\CONTEXT.md (gitignored)</span>}
              </div>
            </div>
          )}
          <div className="row-flex">
            <button className="btn pri" title={tooltip('claude.handover')} onClick={() => set({ ctxOpen: !st.ctxOpen })}>Hand over context ▾</button>
            <button className="btn" title={tooltip('claude.catch')} onClick={() => run('claude.catch')}>Catch reply → shelf</button>
            {!ctx.narrow && <span className="muted" style={{ fontSize: 11, marginLeft: 'auto' }}>Drop a shelf card here to paste it</span>}
          </div>
        </div>
      </div>
    </>
  )
}
