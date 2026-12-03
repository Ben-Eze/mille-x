// How Markdown renders a web link. The desktop app plugs in LinkOut (opens in mille-X, hover menu: LK); the phone and
// iPad apps (which don't load the desktop store) get a plain link that opens in the browser.
import type { ReactNode } from 'react'

export const isWebUrl = (u: string): boolean => /^https?:\/\//i.test(u)

type Render = (href: string, children: ReactNode, key: string | number) => ReactNode
let render: Render | null = null

export const setWebLink = (f: Render): void => void (render = f)

export const webLink: Render = (href, children, key) =>
  render ? (
    render(href, children, key)
  ) : (
    <a key={key} className="md-link" href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  )
