// P6.6 · VS Code inside the Code pane: your own VS Code, run as a local web app by mille-X and shown in place
// (Explorer, editor, terminal, Jupyter notebooks). See src/main/vscode-web.ts.
import { useEffect, useState, type ReactNode } from 'react'
import { WebView, viewSend } from '@/components/WebView'
import { api, useData } from '@/state/data'
import { usePaneCtx, usePaneState } from '../PaneFrame'
import { copySuffix } from '../registry'

export interface VSCodeWebStatus {
  available: boolean
  accepted: boolean
  phase: 'idle' | 'starting' | 'downloading' | 'installing' | 'ready' | 'error'
  url?: string
  error?: string
}

// The embedded view lives in the main process and outlives this component: remember what it was given.
let lastLoaded: string | null = null

const VIEW_OPTS = { keys: 'editor', partition: 'persist:millex-vscode', background: '#1F1F1F' } as const

export function useVSCodeWeb(): VSCodeWebStatus | null {
  const [s, setS] = useState<VSCodeWebStatus | null>(null)
  useEffect(() => {
    if (!window.millex) return
    void api<VSCodeWebStatus>('vscodeWeb:status').then(setS)
    return window.millex.on<VSCodeWebStatus>('vscodeWeb:status', setS)
  }, [])
  return s
}

export function VSCodePane({ status, onSimple }: { status: VSCodeWebStatus | null; onSimple: () => void }): ReactNode {
  const viewId = `vscode${copySuffix(usePaneCtx().id)}` // ST.5: each Code copy has its own VS Code window
  const slug = useData((s) => s.data?.project.slug)
  const [{ file, sel }] = usePaneState('code') // this copy's file
  const [url, setUrl] = useState<string | null>(null)
  const shown = url ?? status?.url ?? null

  const start = (): void => void api<string>('vscodeWeb:start').then(setUrl).catch(() => undefined)

  // Start straight away once you've agreed to it the first time.
  useEffect(() => {
    if (status?.available && status.accepted && status.phase === 'idle') start()
  }, [status?.phase, status?.accepted])

  // Switching project opens that project's code folders (the view outlives this component, hence lastLoaded).
  useEffect(() => {
    if (status?.phase !== 'ready') return
    void api<string | null>('vscodeWeb:url').then((u) => {
      if (!u) return
      if (lastLoaded && u !== lastLoaded) viewSend('view:navigate', viewId, u)
      lastLoaded = u
      setUrl(u)
    })
  }, [slug, status?.phase])

  // A file:line from elsewhere in mille-X (shelf, "Show in mille-X") opens in this VS Code.
  useEffect(() => {
    if (file && status?.phase === 'ready') void api('vscodeWeb:open', file, sel?.[0])
  }, [file, sel?.[0], status?.phase])

  if (!window.millex) return <Note>VS Code runs in the desktop app.</Note>
  if (!status) return null
  if (!status.available)
    return (
      <Note>
        <strong>VS Code isn't installed</strong>
        <span>The Code pane runs your own VS Code (free, code.visualstudio.com) inside mille-X. Install it and reopen this pane, or use the simple editor.</span>
        <div className="row-flex">
          <button className="btn" onClick={() => window.millex?.invoke('shell:openExternal', 'https://code.visualstudio.com/download')}>Get VS Code</button>
          <button className="btn" onClick={onSimple}>Simple editor</button>
        </div>
      </Note>
    )
  if (!status.accepted && status.phase === 'idle')
    return (
      <Note>
        <strong>Run VS Code inside mille-X</strong>
        <span>
          The Code pane can show your own VS Code here (Explorer, editor, terminal and Jupyter notebooks) with its own simplified settings, separate from
          your normal VS Code. It runs on this computer only. The first start downloads VS Code's web server (about 60 MB) and the Python and Jupyter
          extensions.
        </span>
        <span className="muted" style={{ fontSize: 12 }}>
          Starting it accepts the{' '}
          <a className="md-link" href="#" onClick={(e) => { e.preventDefault(); void window.millex?.invoke('shell:openExternal', 'https://aka.ms/vscode-server-license') }}>
            VS Code Server licence
          </a>
          , the same terms as VS Code's remote features.
        </span>
        <div className="row-flex">
          <button className="btn pri" onClick={start}>Start VS Code</button>
          <button className="btn" onClick={onSimple}>Use the simple editor</button>
        </div>
      </Note>
    )
  if (status.phase === 'error')
    return (
      <Note>
        <strong>VS Code didn't start</strong>
        <span className="mono" style={{ fontSize: 12 }}>{status.error}</span>
        <div className="row-flex">
          <button className="btn pri" onClick={start}>Try again</button>
          <button className="btn" onClick={onSimple}>Simple editor</button>
        </div>
      </Note>
    )
  if (status.phase !== 'ready' || !shown)
    return (
      <Note>
        <strong>
          {status.phase === 'downloading' ? 'Downloading VS Code\'s web server (once, about 60 MB)…' : status.phase === 'installing' ? 'Installing the Python and Jupyter extensions (once)…' : 'Starting VS Code…'}
        </strong>
        <span className="muted">This only takes long the first time.</span>
      </Note>
    )
  return <WebView id={viewId} url={shown} opts={VIEW_OPTS} />
}

function Note({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className="col-flex" style={{ maxWidth: 560, gap: 12, padding: '28px 32px', fontSize: 13.5, lineHeight: 1.55 }}>
      {children}
    </div>
  )
}
