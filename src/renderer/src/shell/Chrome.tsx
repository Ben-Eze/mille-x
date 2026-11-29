// Small shell pieces: toasts, O7 learning hints, FM pill (FM.1) + bottom strip (FM.3), P10.3 presenter.
import { useEffect, useState, type ReactNode } from 'react'
import { useStore } from '@/state/store'
import { useData } from '@/state/data'
import { Keys } from '@/components/ui'
import { SLIDES } from '@/mock/world'
import { SlideView } from '@/panes/outputs/Outputs'

export function Toasts(): ReactNode {
  const toasts = useStore((s) => s.toasts)
  const dismiss = useStore((s) => s.dismissToast)
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`toast fadein ${t.tone ?? ''}`} onClick={() => dismiss(t.id)}>
          <span style={{ color: t.tone === 'warn' ? 'var(--accent)' : t.tone === 'info' ? 'var(--muted)' : 'var(--green)' }}>●</span>
          {t.text}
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
  const shelf = useData((s) => s.data?.shelf.length ?? 0)
  const hidden = useStore((s) => s.layout.left.length + s.layout.right.length)
  return (
    <div className="fm-strip" data-spec-id="FM.3">
      Shelf · {shelf} clips <Keys k="Ctrl+Shift+V" /> · {hidden} hidden panes <Keys k="Ctrl+Left" /> <Keys k="Ctrl+Right" />
    </div>
  )
}

export function Presenter(): ReactNode {
  const i = useStore((s) => s.presenting)
  useEffect(() => {
    if (i === null) return
    const onKey = (e: KeyboardEvent): void => {
      if (['ArrowRight', 'ArrowDown', ' ', 'PageDown'].includes(e.key)) useStore.setState({ presenting: Math.min(SLIDES.length - 1, (useStore.getState().presenting ?? 0) + 1) })
      if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) useStore.setState({ presenting: Math.max(0, (useStore.getState().presenting ?? 0) - 1) })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [i])
  if (i === null) return null
  const scale = Math.min(window.innerWidth / 1920, window.innerHeight / 1080) * 1.0
  return (
    <div data-spec-id="P10.3" style={{ position: 'fixed', inset: 0, zIndex: 150, background: '#0B0D10', display: 'flex', flexDirection: 'column', padding: '28px 48px', gap: 12 }}>
      <div className="row-flex muted" style={{ fontSize: 12, justifyContent: 'space-between' }}>
        <span>localhost:4321/ml-weather-sparse · Presenting</span>
        <span>{i + 1} / {SLIDES.length} · ← → to move · Esc to exit</span>
      </div>
      <div style={{ flex: 1, display: 'flex', minHeight: 0 }} onClick={() => useStore.setState({ presenting: Math.min(SLIDES.length - 1, i + 1) })}>
        <SlideView s={SLIDES[i]} scale={scale * 1.6} />
      </div>
    </div>
  )
}
