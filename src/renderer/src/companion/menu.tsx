// ⋯ on the phone and iPad: the rare things. Sync now, the shelf, pairing again, what's queued, which build.
import { useState, type ReactNode } from 'react'
import { nameHint, nameWorks, pageBuild, standalone, sync, useCmp } from './state'
import { ShelfSheet } from './capture'
import { PairCode, ScanQr } from './scan'
import { Sheet } from './ui'
import { WidgetSheet } from './widgetSetup'

export function DeviceMenu({ onClose }: { onClose: () => void }): ReactNode {
  const { online, outbox, captures, inkQueue, uploadsPending, remote } = useCmp()
  const [shelf, setShelf] = useState(false)
  const [widget, setWidget] = useState(false)
  const queued = outbox.length + captures.filter((c) => c.status === 'queued').length + inkQueue.length + uploadsPending
  if (widget) return <WidgetSheet onClose={() => { setWidget(false); onClose() }} />
  if (shelf) return <ShelfSheet onClose={() => { setShelf(false); onClose() }} />
  return (
    <Sheet title="mille-X" onClose={onClose}>
      <div className="row-flex" style={{ gap: 8 }}>
        <span className="dot" style={{ background: online ? 'var(--green)' : 'var(--faint)' }} />
        <span className="grow">{online ? `Connected · ${remote?.project ?? ''}` : 'Laptop away · working from the last sync'}</span>
        <button className="btn" onClick={() => void sync()}>Sync now</button>
      </div>
      {queued > 0 && <span className="muted" style={{ fontSize: 13 }}>{queued} change{queued > 1 ? 's' : ''} waiting for the laptop: they're sent on the next sync, once each.</span>}
      <button className="c-row" onClick={() => setShelf(true)}>
        <span className="grow">Shelf</span>
        <span className="muted" style={{ fontSize: 12 }}>{remote?.shelf.length ?? 0} clips from the laptop</span>
      </button>
      <button className="c-row" onClick={() => setWidget(true)}>
        <span className="grow">Home Screen widget</span>
        <span className="muted" style={{ fontSize: 12 }}>what's pressing, at a glance</span>
      </button>
      <div className="col-flex" style={{ gap: 6 }}>
        <span className="label">Pairing</span>
        <span className="muted" style={{ fontSize: 13, lineHeight: 1.5 }}>Laptop › Devices › Pair new device shows a QR code. Scan it here to pair again (another laptop, or after the pairing changed).</span>
        <ScanQr label="Scan QR code" />
        <PairCode />
      </div>
      {/^\d+\.\d+\.\d+\.\d+$/.test(location.hostname) && nameHint() && (
        // DS.3: tied to this Wi-Fi's address
        <span className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
          {nameWorks() === 'yes'
            ? `This app uses this Wi-Fi's address, which changes on other networks. For one app on any Wi-Fi: delete this icon, scan the QR code again and add it to the Home Screen (it opens as ${nameHint()}).`
            : "This Wi-Fi doesn't let devices find the laptop by name, so this app uses this Wi-Fi's address. On another network, scan the QR code again (or set up the secure address on the laptop)."}
        </span>
      )}
      <span className="muted" style={{ fontSize: 11 }}>
        {location.host} · build {pageBuild ?? 'dev'}{standalone() ? ' · Home Screen app' : ''}{window.isSecureContext ? ' · works offline' : ''}
      </span>
    </Sheet>
  )
}
