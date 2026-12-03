// DS.4 · Pair (again) from inside the app: take a photo of the QR code in mille-X › Devices and read it here.
// A live camera view needs HTTPS (getUserMedia); a photo works over plain HTTP too.
import { useRef, useState, type ReactNode } from 'react'
import jsQR from 'jsqr'
import { setToken, sync, useCmp } from './state'

/** The text in a QR code in a photo, or null. */
export async function readQr(file: Blob): Promise<string | null> {
  const img = await createImageBitmap(file)
  // Phone photos are large: a QR code that fills part of the frame reads fine at ~1600 px, and far faster.
  for (const max of [1600, 900, 2400]) {
    const k = Math.min(1, max / Math.max(img.width, img.height))
    const w = Math.round(img.width * k)
    const h = Math.round(img.height * k)
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const g = c.getContext('2d', { willReadFrequently: true })!
    g.drawImage(img, 0, 0, w, h)
    const hit = jsQR(g.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' })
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
            say(text ? pairWith(text) : "Couldn't find a QR code in that photo: fill more of the frame with it")
          } catch {
            say("Couldn't read that photo")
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
