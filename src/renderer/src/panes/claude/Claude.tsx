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
import { Check, Menu, Seg } from '@/components/ui'
import { Terminal, ptyWrite } from '@/components/Terminal'
import { WebView } from '@/components/WebView'
import { Icon, IconText } from '@/components/icons'
import type { ViewState } from '@shared/types'
import { CLAUDE_HOME, webBack, webForward, webNewChat, webReload, webSignOut } from './web'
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
  const [web, setWeb] = useState<ViewState | null>(null)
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
          { label: 'claude.ai: new chat', run: () => webNewChat(WEB) },
          { label: 'claude.ai: sign out (switch account)', run: () => void webSignOut(WEB) },
          { label: 'claude.ai: sign out, and of the Microsoft / Google sign-in', run: () => void webSignOut(WEB, true) }
        ]}
      />
      <div className="pane-body">
        {st.tab === 'code' ? (
          <>
            <div className="toolbar" data-spec-id="P8.2" style={{ background: 'var(--bg-chrome-0)' }}>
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
          <>
            {/* P8.3: get out of any page (a failed sign-in, an error) and switch accounts. */}
            <div className="toolbar" data-spec-id="P8.3">
              <button className="btn icon" title={`Back · ${tooltip('claude.web.back')}`} disabled={!web?.canBack} onClick={() => webBack(WEB)}><Icon name="back" size={15} /></button>
              <button className="btn icon" title="Forward" disabled={!web?.canForward} onClick={() => webForward(WEB)}><Icon name="forward" size={15} /></button>
              <button className="btn icon" title={web?.loading ? 'Loading… click to reload' : `Reload · ${tooltip('claude.web.reload')}`} onClick={() => webReload(WEB)}><Icon name="reload" size={15} /></button>
              <button className="btn icon" title={`New chat · ${tooltip('claude.web.new')}`} onClick={() => webNewChat(WEB)}><IconText icon="chatplus" label="New chat" /></button>
              <span className="muted grow" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={web?.url}>{web?.url && !web.url.startsWith('https://claude.ai') ? new URL(web.url).host : ''}</span>
              <Menu align="right" width={300} trigger={(o) => <button className="btn icon" title="Sign out · switch account" onClick={o}><IconText icon="signout" label="Sign out" /> <span className="muted">▾</span></button>}>
                {(close) => (
                  <>
                    <div className="menu-item" title={tooltip('claude.web.signOut')} onClick={() => { close(); void webSignOut(WEB) }}>Sign out of claude.ai<div className="muted" style={{ fontSize: 11 }}>Other sign-ins (Browser, Overleaf) stay</div></div>
                    <div className="menu-item" title={tooltip('claude.web.signOutAll')} onClick={() => { close(); void webSignOut(WEB, true) }}>…and of the Microsoft / Google sign-in<div className="muted" style={{ fontSize: 11 }}>Use this if it keeps picking the wrong account; the Browser may ask you to sign in again</div></div>
                  </>
                )}
              </Menu>
            </div>
            <WebView id={WEB} url={CLAUDE_HOME} onState={setWeb} style={{ background: '#262624' }} />
          </>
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
            <button className="btn" title={tooltip('claude.catch')} onClick={() => run('claude.catch')}>Catch reply</button>
            {!ctx.narrow && <span className="muted" style={{ fontSize: 11, marginLeft: 'auto' }}>Copy a reply, then Catch · Ctrl+Shift+V pastes from your clipboard history</span>}
          </div>
        </div>
      </div>
    </>
  )
}
