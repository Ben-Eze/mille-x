// DS.4 · Pair (again) from inside the app: take a photo of the QR code in mille-X › Devices and read it here, or
// type the 6-digit code shown under it. A live camera view needs HTTPS (getUserMedia); a photo works over HTTP too.
import { useRef, useState, type ReactNode } from 'react'
import jsQR from 'jsqr'
import { reportError, setToken, sync, useCmp } from './state'

/** The text in a QR code in a photo, or null. A photo of a laptop screen is big, often tilted, glary and has the
 *  code small in the middle: try the whole picture at a few sizes, then the middle, enlarged. */
export async function readQr(file: Blob): Promise<string | null> {
  const img = await createImageBitmap(file)
  const W = img.width
  const H = img.height
  // [crop fraction of the picture (centred), longest side to scale to]
  const tries: [number, number][] = [[1, 1400], [1, 2000], [0.6, 1400], [0.4, 1200], [1, 900], [0.6, 2200], [1, 2800]]
  const c = document.createElement('canvas')
  const g = c.getContext('2d', { willReadFrequently: true })!
  for (const [crop, max] of tries) {
    const sw = W * crop
    const sh = H * crop
    const k = Math.min(1, max / Math.max(sw, sh)) || 1
    c.width = Math.round(sw * k)
    c.height = Math.round(sh * k)
    g.drawImage(img, (W - sw) / 2, (H - sh) / 2, sw, sh, 0, 0, c.width, c.height)
    const hit = jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'attemptBoth' })
    if (hit?.data) return hit.data
  }
  return null
}

/** Use a scanned pairing link: same address → store the code and sync; another address → go there. */
export function pairWith(text: string): string {
  let u: URL
  try {
    u = new URL(text)
  } catch {
    return "That QR code isn't a mille-X pairing code"
  }
  const t = u.searchParams.get('t')
  if (!t || !/companion/.test(u.pathname)) return "That QR code isn't a mille-X pairing code"
  if (u.origin === location.origin) {
    setToken(t)
    void sync()
    return 'Paired'
  }
  // A different address (another laptop, or the laptop's other address): this app lives at one address, so open
  // that one; add it to the Home Screen from there.
  location.href = u.href
  return 'Opening the laptop…'
}

export function ScanQr({ label = 'Scan QR code', big }: { label?: string; big?: boolean }): ReactNode {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const say = useCmp((s) => s.say)
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          setBusy(true)
          try {
            const text = await readQr(f)
            if (!text) reportError('pairing: no QR code found', `photo ${f.type || '?'} ${Math.round(f.size / 1024)} KB`)
            say(text ? pairWith(text) : "Couldn't find a QR code in that photo. Get closer so it fills more of the picture, or type the 6-digit code instead.")
          } catch (err) {
            reportError('pairing: reading the photo', err)
            say("Couldn't read that photo. Type the 6-digit code instead.")
          } finally {
            setBusy(false)
          }
        }}
      />
      <button className={`btn${big ? ' pri big' : ''}`} disabled={busy} onClick={() => input.current?.click()}>
        {busy ? 'Reading…' : label}
      </button>
    </>
  )
}

/** The 6-digit code from Devices › Pair new device (valid 10 minutes): no camera needed. */
export function PairCode(): ReactNode {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const say = useCmp((s) => s.say)
  const go = async (): Promise<void> => {
    const c = code.replace(/\D/g, '')
    if (c.length !== 6) return say('The code has 6 digits')
    setBusy(true)
    try {
      const r = await fetch('/api/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: c }) })
      const j = (await r.json()) as { token?: string; error?: string }
      if (j.token) {
        setToken(j.token)
        void sync()
        say('Paired')
      } else say(j.error ?? "That code didn't work")
    } catch (e) {
      reportError('pairing: code', e)
      say("Couldn't reach the laptop")
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="row-flex" style={{ gap: 8, justifyContent: 'center' }}>
      <input
        className="c-fld mono"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={7}
        placeholder="000 000"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && void go()}
        style={{ width: 160, textAlign: 'center', fontSize: 20, letterSpacing: '.15em' }}
      />
      <button className="btn" disabled={busy} onClick={() => void go()}>{busy ? '…' : 'Pair'}</button>
    </div>
  )
}
