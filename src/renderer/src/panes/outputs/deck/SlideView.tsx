// P10.5 · one slide, drawn in a shadow root (the deck's own CSS, isolated from mille-X) at a scale. It's only redrawn
// when its HTML changes: moving things on the slide changes the drawn elements directly, not this.
import { memo, useLayoutEffect, useRef, type ReactNode } from 'react'
import { H, W } from './model'

export const SlideView = memo(function SlideView({ html, css, scale, onRoot, editable }: { html: string; css: string; scale: number; onRoot?: (r: ShadowRoot) => void; editable?: boolean }): ReactNode {
  const host = useRef<HTMLDivElement>(null)
  const root = useRef<ShadowRoot | null>(null)
  useLayoutEffect(() => {
    if (!host.current) return
    if (!root.current) {
      root.current = host.current.attachShadow({ mode: 'open' })
      // a link on a drawn slide (a card's, a jump link) is never followed by the window itself: mille-X goes there
      // (Ctrl+click, the ↗ button, presenting); the window would hand ticket: or cite: to Windows
      root.current.addEventListener('click', (e) => {
        if ((e.target as Element | null)?.closest?.('a[href]')) e.preventDefault()
      })
    }
    root.current.innerHTML = `<style>${css}
.mx-stage { transform-origin: 0 0; width: ${W}px; height: ${H}px; user-select: none; }
.mx-stage section.slide { margin: 0 !important; }
[contenteditable="true"] { outline: 2px solid #F2A541; outline-offset: 2px; cursor: text; }
${editable ? '[contenteditable="true"], [contenteditable="true"] * { user-select: text; }' : ''}
</style><div class="mx-stage" style="transform: scale(${scale})">${html}</div>`
    onRoot?.(root.current)
  }, [html, css, scale])
  return <div ref={host} className="deck-slide-host" style={{ width: W * scale, height: H * scale }} />
})
