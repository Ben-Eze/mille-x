// P8 · Claude: Claude Code (P8.2, the `claude` CLI in a real terminal in the project's code folder, on your plan)
// and claude.ai (P8.3, embedded and signed in). P8.4: hand over context (CONTEXT.md) and catch replies to the shelf.
// Subscription only: never add Anthropic API / Agent SDK calls here.
import { useEffect, useState, type ReactNode } from 'react'
import type { Clip } from '@shared/types'
import { PaneHeader, usePaneCtx, usePaneState } from '../PaneFrame'
import { copySuffix } from '../registry'
import { useStore } from '@/state/store'
import { api } from '@/state/data'
import { pretty } from '@/state/env'
import { run, tooltip } from '@/commands/registry'
import { Check, Seg } from '@/components/ui'
import { Terminal, ptyWrite } from '@/components/Terminal'
import { WebView } from '@/components/WebView'
import { IconText } from '@/components/icons'
import { buildContext, contextChoices, type ContextChoice } from './context'


export function Claude(): ReactNode {
  const [st, set] = usePaneState('claude') // ST.5: this copy's state
  const { id } = usePaneCtx()
  // Each copy has its own terminal and claude.ai view.
  const TERM = `claude-code${copySuffix(id)}`
  const WEB = `claude-web${copySuffix(id)}`
  const ctx = usePaneCtx()
  const toast = useStore.getState().toast
  const [cwd, setCwd] = useState('')
  const [restart, setRestart] = useState(0)
  const [choices, setChoices] = useState<ContextChoice[]>([])
  const [prompt, setPrompt] = useState('Read CONTEXT.md. ')

  useEffect(() => {
    if (st.ctxOpen) setChoices(contextChoices())
  }, [st.ctxOpen])

  // A shelf card dropped on this pane is pasted into the terminal (text) — SH.2 drag.
  useEffect(() => {
    const onDrop = (e: Event): void => {
      const { pane, clip } = (e as CustomEvent<{ pane: string; clip: Clip }>).detail
      if (pane !== id) return
      if (st.tab === 'code') {
        ptyWrite(TERM, clip.text.replace(/\r?\n/g, ' '))
        toast('Clip pasted into the terminal', 'ok')
      } else {
        void window.millex?.invoke('view:insertText', WEB, clip.text)
        toast('Clip pasted into claude.ai', 'ok')
      }
    }
    window.addEventListener('millex:clip-drop', onDrop)
    return () => window.removeEventListener('millex:clip-drop', onDrop)
  }, [st.tab, id])

  const write = async (alsoAsk: boolean): Promise<void> => {
    const md = await buildContext(new Set(choices.filter((c) => c.on && c.available).map((c) => c.id)))
    const p = await api<string>('claude:writeContext', md)
    set({ ctxOpen: false, tab: 'code' })
    toast(`Wrote ${pretty(p)}`, 'ok')
    if (alsoAsk && prompt.trim()) setTimeout(() => ptyWrite(TERM, prompt.trim()), 300)
  }

  return (
    <>
      <PaneHeader
        title="Claude"
        chip={st.tab === 'code' ? (cwd ? `cwd ${pretty(cwd)}` : 'terminal') : 'claude.ai'}
        research={false}
        spec="P8"
        actions={<Seg spec="P8.1" options={['code', 'web'] as const} value={st.tab} onChange={(v) => set({ tab: v })} labels={{ code: 'Claude Code', web: 'claude.ai' }} />}
        more={[
          { label: 'New terminal session', run: () => setRestart((r) => r + 1) },
          { label: 'claude.ai: new chat', run: () => window.millex?.send('view:navigate', WEB, 'https://claude.ai/new') }
        ]}
      />
      <div className="pane-body">
        {st.tab === 'code' ? (
          <>
            <div className="toolbar" data-spec-id="P8.2" style={{ background: '#0B0D10' }}>
              <button className="btn pri" onClick={() => ptyWrite(TERM, 'claude\r')} title="Runs the claude CLI here, logged in with your Claude plan">Start claude</button>
              <button className="btn" onClick={() => ptyWrite(TERM, 'claude --continue\r')}>Resume</button>
              <button className="btn icon" title="New session" onClick={() => setRestart((r) => r + 1)}><IconText icon="chatplus" label="New session" /></button>
              <span className="grow" />
              <span className="chip" data-spec-id="P8.6" title="Claude here may change your research and code freely, but never mille-X itself (app, dev repo, settings, index). Enforced with deny rules and a hook on every claude started in mille-X.">🛡 can’t edit mille-X</span>
              {!ctx.narrow && <span className="muted" style={{ fontSize: 11 }}>Not installed? npm i -g @anthropic-ai/claude-code</span>}
            </div>
            <Terminal key={restart} id={TERM} restartKey={restart} onCwd={setCwd} />
          </>
        ) : (
          <WebView id={WEB} url="https://claude.ai/new" style={{ background: '#262624' }} />
        )}
        <div data-spec-id="P8.4" style={{ borderTop: '1px solid var(--line)', padding: 10, display: 'flex', flexDirection: 'column', gap: 8, flexShrink: 0 }}>
          {st.ctxOpen && (
            <div className="fadein" style={{ background: 'var(--bg-raised)', border: '1px solid var(--line-strong)', borderRadius: 10, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 7 }}>
              <strong style={{ fontSize: 12 }}>Hand over context · CONTEXT.md will include</strong>
              {choices.map((c, i) => (
                <div key={c.id} style={{ opacity: c.available ? 1 : 0.45 }}>
                  <Check on={c.on && c.available} onChange={(v) => c.available && setChoices(choices.map((x, j) => (j === i ? { ...x, on: v } : x)))}>{c.label}</Check>
                </div>
              ))}
              <input className="fld mono" style={{ fontSize: 12, padding: '5px 8px' }} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Then type this into Claude Code (optional)" />
              <div className="row-flex">
                <button className="btn pri" onClick={() => write(true)}>Write CONTEXT.md{prompt.trim() ? ' & type prompt' : ''}</button>
                <button className="btn" onClick={() => write(false)}>Write only</button>
                <button className="btn ghost" onClick={() => set({ ctxOpen: false })}>Cancel</button>
              </div>
            </div>
          )}
          <div className="row-flex">
            <button className="btn pri" title={tooltip('claude.handover')} onClick={() => set({ ctxOpen: !st.ctxOpen })}>Hand over context ▾</button>
            <button className="btn" title={tooltip('claude.catch')} onClick={() => run('claude.catch')}>Catch reply → shelf</button>
            {!ctx.narrow && <span className="muted" style={{ fontSize: 11, marginLeft: 'auto' }}>Copy a reply, then Catch · drop shelf cards here to paste</span>}
          </div>
        </div>
      </div>
    </>
  )
}
