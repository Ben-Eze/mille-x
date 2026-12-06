// Small shell pieces: toasts, O7 learning hints, FM pill (FM.1) + bottom strip (FM.3), P10.3 presenter.
import { useEffect, useState, type ReactNode } from 'react'
import { useStore } from '@/state/store'
import { Keys } from '@/components/ui'

export function Toasts(): ReactNode {
  const toasts = useStore((s) => s.toasts)
  const dismiss = useStore((s) => s.dismissToast)
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`toast fadein ${t.tone ?? ''}`} onClick={() => dismiss(t.id)}>
          <span style={{ color: t.tone === 'warn' ? 'var(--accent)' : t.tone === 'info' ? 'var(--muted)' : 'var(--green)' }}>●</span>
          {t.text}
          {t.action && (
            <button className="toast-act" onClick={(e) => { e.stopPropagation(); dismiss(t.id); t.action!.run() }}>
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

export function HintBubble(): ReactNode {
  const hint = useStore((s) => s.hint)
  const hide = useStore((s) => s.hideHint)
  if (!hint) return null
  return (
    <div className="overlay hint fadein" data-spec-id="O7">
      <span>{hint.text}</span>
      <Keys k={hint.keys} />
      <button className="btn sm" onClick={() => hide(true)}>Hide for this</button>
      <button className="btn sm ghost" onClick={() => hide()}>×</button>
    </div>
  )
}

export function FocusPill(): ReactNode {
  const fmPill = useStore((s) => s.fmPill)
  const name = useStore((s) => s.lastLayoutName)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!fmPill) return setVisible(false)
    setVisible(true)
    const t = setTimeout(() => setVisible(false), 3000)
    return () => clearTimeout(t)
  }, [fmPill])
  if (!visible) return null
  return (
    <div className="fm-pill fadein" data-spec-id="FM.1">
      Focus mode · {name} <Keys k="F11" /> exit
    </div>
  )
}

export function FocusStrip(): ReactNode {
  const hidden = useStore((s) => s.layout.left.length + s.layout.right.length)
  return (
    <div className="fm-strip" data-spec-id="FM.3">
      {hidden} hidden panes <Keys k="Ctrl+Tab" /> · clipboard history <Keys k="Ctrl+Shift+V" />
    </div>
  )
}

export function Presenter(): ReactNode {
  const url = useStore((s) => s.presentUrl)
  const on = useStore((s) => s.presenting !== null)
  useEffect(() => {
    if (on) window.millex?.setFullScreen(true)
    return () => {
      if (on && !useStore.getState().focusMode) window.millex?.setFullScreen(false)
    }
  }, [on])
  useEffect(() => {
    const m = (e: MessageEvent): void => {
      if (e.data === 'millex:exit-present') useStore.setState({ presenting: null, presentUrl: null })
    }
    window.addEventListener('message', m)
    return () => window.removeEventListener('message', m)
  }, [])
  if (!on || !url) return null
  return (
    <div data-spec-id="P10.3" style={{ position: 'fixed', inset: 0, zIndex: 150, background: 'var(--bg-chrome-0)' }}>
      <iframe src={url} style={{ width: '100%', height: '100%', border: 0 }} onLoad={(e) => (e.currentTarget as HTMLIFrameElement).contentWindow?.focus()} />
      <button className="btn" style={{ position: 'fixed', top: 10, right: 10, opacity: 0.6 }} onClick={() => useStore.setState({ presenting: null, presentUrl: null })}>Esc · exit</button>
    </div>
  )
}
