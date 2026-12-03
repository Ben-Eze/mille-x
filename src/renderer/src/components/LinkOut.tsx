// A web link in mille-X text (ticket bodies, note previews): click opens it in mille-X's Browser (north star: stay
// in mille-X); resting the pointer on it offers [Open in mille-X] [Open in default browser] [Copy link].
// The menu is not a .popover on purpose: that class hides the native web views, which would flicker on every hover.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { openUrl } from '@/state/open'
import { useStore } from '@/state/store'
import { Icon } from './icons'

const OPEN_DELAY = 350 // ms resting on the link before the menu shows
const CLOSE_DELAY = 250 // ms to move from the link onto the menu

export const isWebUrl = (u: string): boolean => /^https?:\/\//i.test(u)
export const openInDefault = (u: string): void => void window.millex?.invoke('shell:openExternal', u)

export function LinkOut({ href, children }: { href: string; children: ReactNode }): ReactNode {
  const a = useRef<HTMLAnchorElement>(null)
  const [at, setAt] = useState<{ left: number; top: number } | null>(null)
  const t = useRef(0)
  const later = (f: () => void, ms: number): void => {
    clearTimeout(t.current)
    t.current = window.setTimeout(f, ms)
  }
  const show = (): void => {
    const r = a.current?.getBoundingClientRect()
    if (r) setAt({ left: Math.min(r.left, window.innerWidth - 250), top: r.bottom + 2 })
  }
  useEffect(() => () => clearTimeout(t.current), [])
  useEffect(() => {
    if (!at) return
    const close = (): void => setAt(null)
    window.addEventListener('scroll', close, true)
    window.addEventListener('keydown', close, true)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('keydown', close, true)
    }
  }, [at])

  const go = (f: () => void): void => {
    clearTimeout(t.current)
    setAt(null)
    f()
  }
  return (
    <>
      <a
        ref={a}
        className="md-link"
        href={href}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          go(() => openUrl(href))
        }}
        onMouseEnter={() => later(show, at ? 0 : OPEN_DELAY)}
        onMouseLeave={() => later(() => setAt(null), CLOSE_DELAY)}
      >
        {children}
      </a>
      {at &&
        createPortal(
          <div className="link-pop fadein" style={at} onMouseEnter={() => clearTimeout(t.current)} onMouseLeave={() => later(() => setAt(null), CLOSE_DELAY)} onMouseDown={(e) => e.preventDefault()}>
            <div className="menu-item" onClick={() => go(() => openUrl(href))}>
              <Icon name="computer" size={14} /> Open in mille-X <span className="muted" style={{ marginLeft: 'auto', fontSize: 11 }}>click</span>
            </div>
            <div className="menu-item" onClick={() => go(() => openInDefault(href))}>
              <Icon name="export" size={14} /> Open in default browser
            </div>
            <div className="menu-item" onClick={() => go(() => { void window.millex?.invoke('clipboard:write', href); useStore.getState().toast('Link copied', 'ok') })}>
              <Icon name="copy" size={14} /> Copy link
            </div>
            <div className="link-pop-url muted">{href}</div>
          </div>,
          document.body
        )}
    </>
  )
}
