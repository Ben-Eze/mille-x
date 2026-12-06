import { themed } from './colours'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { keyCaps } from '@/commands/keys'
import { primaryKey, run, tooltip } from '@/commands/registry'

export function Keys({ k, style }: { k?: string; style?: CSSProperties }): ReactNode {
  if (!k) return null
  return (
    <span className="keys" style={style}>
      {keyCaps(k).map((p, i) => (
        <span key={i} className="k">{p}</span>
      ))}
    </span>
  )
}

/** A button bound to a registered command: tooltip shows its key, clicking counts as "mouse" (O7 hints). */
export function Cmd({ id, children, className = 'btn', showKey, style, spec }: { id: string; children: ReactNode; className?: string; showKey?: boolean; style?: CSSProperties; spec?: string }): ReactNode {
  return (
    <button className={className} title={tooltip(id)} onClick={() => run(id, 'mouse')} style={style} data-spec-id={spec}>
      {children}
      {showKey && <Keys k={primaryKey(id)} style={{ opacity: 0.75 }} />}
    </button>
  )
}

export function Seg<T extends string>({ options, value, onChange, spec, labels, titles }: { options: readonly T[]; value: T; onChange: (v: T) => void; spec?: string; labels?: Partial<Record<T, ReactNode>>; titles?: Partial<Record<T, string>> }): ReactNode {
  return (
    <div className="seg" data-spec-id={spec}>
      {options.map((o) => (
        <button key={o} className={o === value ? 'on' : ''} title={titles?.[o]} onClick={() => onChange(o)}>
          {labels?.[o] ?? o}
        </button>
      ))}
    </div>
  )
}

export const Lines = ({ n, w, paper, gap = 9 }: { n: number; w?: number[]; paper?: boolean; gap?: number }): ReactNode => (
  <div style={{ display: 'flex', flexDirection: 'column', gap }}>
    {Array.from({ length: n }, (_, i) => (
      <div key={i} className={paper ? 'pl' : 'ln'} style={{ width: `${(w && w[i % w.length]) || 100}%` }} />
    ))}
  </div>
)

export const Dot = ({ c, size = 8 }: { c: string; size?: number }): ReactNode => (
  <span className="dot" style={{ background: c, width: size, height: size }} />
)

export const STATUS_COLOUR: Record<string, string> = themed({ unread: '#7D8794', reading: '#7FB8FF', read: '#5FD39A', key: '#F2A541' })

/** Simple dropdown menu anchored under its trigger. */
export function Menu({ trigger, children, align = 'left', width = 220 }: { trigger: (open: () => void) => ReactNode; children: (close: () => void) => ReactNode; align?: 'left' | 'right'; width?: number }): ReactNode {
  const [rect, setRect] = useState<DOMRect | null>(null)
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!rect) return
    const close = (e: MouseEvent): void => {
      if (!(e.target as HTMLElement).closest('.popover')) setRect(null)
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setRect(null)
      }
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', esc, true)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', esc, true)
    }
  }, [rect])
  const left = rect ? Math.max(8, Math.min(window.innerWidth - width - 8, align === 'right' ? rect.right - width : rect.left)) : 0
  const top = rect ? (rect.bottom + 300 > window.innerHeight ? Math.max(8, rect.top - 6) : rect.bottom + 4) : 0
  const above = rect ? rect.bottom + 300 > window.innerHeight : false
  return (
    <span ref={ref} style={{ display: 'inline-flex' }}>
      {trigger(() => setRect(ref.current!.getBoundingClientRect()))}
      {rect && (
        <div className="popover fadein" style={{ left, top, width, transform: above ? 'translateY(-100%)' : undefined }}>
          {children(() => setRect(null))}
        </div>
      )}
    </span>
  )
}

export function Check({ on, onChange, children }: { on: boolean; onChange?: (v: boolean) => void; children: ReactNode }): ReactNode {
  return (
    <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, color: 'var(--text-2)', cursor: 'pointer' }} onClick={() => onChange?.(!on)}>
      <span style={{ width: 14, height: 14, borderRadius: 3, border: `1.5px solid ${on ? 'var(--accent)' : 'var(--muted)'}`, background: on ? 'var(--accent)' : 'transparent', color: 'var(--accent-ink)', fontSize: 10, lineHeight: '11px', textAlign: 'center', flexShrink: 0 }}>{on ? '✓' : ''}</span>
      {children}
    </label>
  )
}

export function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }): ReactNode {
  return (
    <span onClick={() => onChange(!on)} style={{ width: 36, height: 20, borderRadius: 10, background: on ? 'var(--accent)' : 'var(--line-strong)', position: 'relative', cursor: 'pointer', flexShrink: 0, display: 'inline-block' }}>
      <span style={{ position: 'absolute', top: 2, left: on ? 18 : 2, width: 16, height: 16, borderRadius: '50%', background: '#fff', transition: 'left .12s' }} />
    </span>
  )
}

export function useElementWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null)
  const [w, setW] = useState(0)
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

export function useWindowSize(): { w: number; h: number } {
  const [s, setS] = useState({ w: window.innerWidth, h: window.innerHeight })
  useEffect(() => {
    const f = (): void => setS({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', f)
    return () => window.removeEventListener('resize', f)
  }, [])
  return s
}
