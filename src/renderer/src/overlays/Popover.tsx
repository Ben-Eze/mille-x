// Popovers anchored to a spec-ID element (e.g. the devices panel under T.5) and centred modal dialogs.
import { useLayoutEffect, useState, type CSSProperties, type ReactNode, type Ref } from 'react'
import { useStore } from '@/state/store'

export function Anchored({ anchor, width, align = 'left', children, spec, style }: { anchor: string; width: number; align?: 'left' | 'right'; children: ReactNode; spec?: string; style?: CSSProperties }): ReactNode {
  const close = useStore((s) => s.closeOverlay)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const el = document.querySelector(`[data-spec-id="${anchor}"]`)
    const r = el?.getBoundingClientRect()
    if (!r || r.width === 0) return setPos({ left: (window.innerWidth - width) / 2, top: 60 })
    const left = align === 'right' ? r.right - width : r.left
    setPos({ left: Math.max(8, Math.min(window.innerWidth - width - 8, left)), top: r.bottom + 6 })
  }, [anchor, width, align])
  if (!pos) return null
  return (
    <>
      <div style={{ position: 'fixed', inset: 0, zIndex: 85 }} onMouseDown={close} />
      <div className="popover fadein" data-spec-id={spec} style={{ ...pos, width, padding: 14, maxHeight: `calc(100vh - ${pos.top + 16}px)`, overflow: 'auto', ...style }}>
        {children}
      </div>
    </>
  )
}

export function Modal({ width = 640, children, spec, style, top = '12vh', onClickAway, boxRef, scrimRef }: { width?: number | string; children: ReactNode; spec?: string; style?: CSSProperties; top?: string; onClickAway?: () => void; boxRef?: Ref<HTMLDivElement>; scrimRef?: Ref<HTMLDivElement> }): ReactNode {
  const close = useStore((s) => s.closeOverlay)
  return (
    <>
      <div ref={scrimRef} className="scrim" onMouseDown={onClickAway ?? close} />
      <div ref={boxRef} className="overlay fadein" data-spec-id={spec} style={{ position: 'fixed', left: '50%', top, transform: 'translateX(-50%)', width: typeof width === 'number' ? `min(${width}px, 94vw)` : width, maxHeight: `calc(100vh - ${top} - 24px)`, overflow: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 12, ...style }}>
        {children}
      </div>
    </>
  )
}

export function Title({ children, sub, actions }: { children: ReactNode; sub?: ReactNode; actions?: ReactNode }): ReactNode {
  const close = useStore((s) => s.closeOverlay)
  return (
    <div className="row-flex" style={{ alignItems: 'flex-start' }}>
      <div className="col-flex grow" style={{ gap: 4 }}>
        <strong style={{ fontSize: 16 }}>{children}</strong>
        {sub && <span className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>{sub}</span>}
      </div>
      {actions}
      <button className="btn icon ghost" onClick={close} title="Close (Esc)">×</button>
    </div>
  )
}
