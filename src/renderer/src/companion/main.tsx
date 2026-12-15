// Companion web app entry (D1, D2). Open companion.html on a phone or iPad; ?device=phone|ipad forces one,
// ?frame=both shows both inside device frames (the desktop app's preview window).
import { watchViewport } from './fine' // D1.3 Fine Pencil (experiment): the Reader turns it on and off (enterFine / leaveFine)
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/jetbrains-mono/400.css'
import '../styles/base.css'
import './companion.css'
import { useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Phone } from './Phone'
import { startPenTrace } from './penTrace'
import { startTrackSync } from './track'

startPenTrace() // D1.3: records why a Pencil stroke didn't start (sent to the laptop)
import { IPad } from './IPad'
import { isIPad, startSync, useCmp } from './state'
import { projectColour } from '@shared/projectColours'

// PR.7 · the project's colour on the chrome (the phone's tabs, the iPad's sidebar), as on the laptop
const tint = (slug?: string, colour?: string): void => {
  if (!slug) return
  const c = projectColour({ slug, colour })
  document.documentElement.style.setProperty('--bg-chrome', c.frame)
  document.documentElement.style.setProperty('--project', c.accent)
}
tint(useCmp.getState().remote?.slug, useCmp.getState().remote?.colour)
useCmp.subscribe((s, p) => (s.remote?.slug !== p.remote?.slug || s.remote?.colour !== p.remote?.colour) && tint(s.remote?.slug, s.remote?.colour))

const params = new URLSearchParams(location.search)
// an iPad or iPhone only (a desktop window's outer width counts its frame)
if (/iPad|iPhone/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) watchViewport()

function useSize(): { w: number; h: number } {
  const [s, set] = useState({ w: innerWidth, h: innerHeight })
  useEffect(() => {
    const f = (): void => set({ w: innerWidth, h: innerHeight })
    addEventListener('resize', f)
    return () => removeEventListener('resize', f)
  }, [])
  return s
}

function Framed({ w, h, radius, children, label, scale }: { w: number; h: number; radius: number; children: ReactNode; label: string; scale: number }): ReactNode {
  return (
    <div style={{ width: w * scale + 28 * scale, flexShrink: 0 }}>
      <div className="frame" style={{ width: (w + 28) * scale, height: (h + 28) * scale, borderRadius: radius * scale, padding: 14 * scale }}>
        <div className="screen" style={{ borderRadius: (radius - 12) * scale }}>
          <div style={{ width: w, height: h, transform: `scale(${scale})`, transformOrigin: '0 0' }}>{children}</div>
        </div>
      </div>
      <div className="frame-label">{label}</div>
    </div>
  )
}

function App(): ReactNode {
  const { w, h } = useSize()
  const frame = params.get('frame')
  const device = params.get('device') ?? (w < 700 ? 'phone' : 'ipad')
  if (frame) {
    // iPhone 15-ish (390×844) and iPad Air landscape (1180×820), scaled to fit the window.
    const scale = Math.min(1, (w - 140) / (390 + 1180 + 56), (h - 90) / 872)
    return (
      <div className="frames">
        {frame !== 'ipad' && (
          <Framed w={390} h={844} radius={56} scale={scale} label="iPhone · D2 capture + shared shelf">
            <Phone />
          </Framed>
        )}
        {frame !== 'phone' && (
          <Framed w={1180} h={820} radius={40} scale={scale} label="iPad · D1 read + annotate (draw on the page)">
            <IPad />
          </Framed>
        )}
      </div>
    )
  }
  return device === 'phone' ? <Phone /> : <IPad />
}

startSync()
if (isIPad()) startTrackSync() // D1.8 live follow (the iPad only)
// DS.1 offline: the service worker only runs over HTTPS (Tailscale secure address) or localhost.
if ('serviceWorker' in navigator && window.isSecureContext && location.protocol !== 'file:') void navigator.serviceWorker.register('sw.js').catch(() => undefined)
createRoot(document.getElementById('root')!).render(<App />)
