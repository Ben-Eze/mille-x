// D2 · the phone app. What it's for, in order (docs/05-companion.md): the board, bringing Claude chats into the
// project, quick notes, looking things up in the library, capturing. Tabs: Board · Calendar · ＋ · Notes · Claude ·
// Library.
import { useState, type ReactNode } from 'react'
import { standalone, useCmp } from './state'
import { PairCode, ScanQr } from './scan'
import { Board } from './board'
import { Notes } from './notes'
import { Claude } from './claude'
import { Library } from './library'
import { Calendar } from './calendar'
import { CaptureSheet } from './capture'
import { DeviceMenu } from './menu'
import { I, paneMeta, type CIcon } from './ui'

type Tab = 'board' | 'calendar' | 'notes' | 'claude' | 'library'
const TABS: [Tab | 'add', string, CIcon][] = [
  ['board', 'Board', 'board'],
  ['calendar', 'Calendar', 'calendar'],
  ['add', '', 'plus'],
  ['notes', 'Notes', 'notes'],
  ['claude', 'Claude', 'claude'],
  ['library', 'Library', 'library']
]

export function Phone(): ReactNode {
  const [tab, setTab] = useState<Tab>(() => (['board', 'calendar'].includes(new URLSearchParams(location.search).get('section') ?? '') ? (new URLSearchParams(location.search).get('section') as Tab) : (localStorage.getItem('millex.tab') as Tab | null)) ?? 'board')
  const [adding, setAdding] = useState(false)
  const [menu, setMenu] = useState(false)
  const toast = useCmp((s) => s.toast)
  const paired = useCmp((s) => s.paired)
  const go = (t: Tab): void => {
    setTab(t)
    localStorage.setItem('millex.tab', t)
  }
  if (!paired) return <div className="cmp" style={{ position: 'relative' }}><Unpaired />{toast && <div className="m-toast fadein">{toast}</div>}</div>
  return (
    <div className="cmp phone" data-spec-id="D2" style={{ position: 'relative' }}>
      <div className="c-main">
        {tab === 'board' ? <Board /> : tab === 'calendar' ? <Calendar /> : tab === 'notes' ? <Notes /> : tab === 'claude' ? <Claude /> : <Library />}
        <button className="c-icon c-more" onClick={() => setMenu(true)} aria-label="More"><I n="more" /></button>
      </div>
      {toast && <div className="m-toast fadein">{toast}</div>}
      <nav className="c-tabs safe-bottom">
        {TABS.map(([t, label, icon]) =>
          t === 'add' ? (
            <button key={t} className="c-fab" onClick={() => setAdding(true)} aria-label="Capture"><I n="plus" s={26} /></button>
          ) : (
            <button key={t} className={t === tab ? 'on' : ''} onClick={() => go(t)}>
              {/* the laptop's pane icon, in its colour when it's the open one (as the laptop's rail) */}
              <span style={{ color: t === tab ? paneMeta(t).color : undefined, display: 'grid' }}><I n={icon} s={24} /></span>
              {label}
            </button>
          )
        )}
      </nav>
      {adding && <CaptureSheet onClose={() => setAdding(false)} />}
      {menu && <DeviceMenu onClose={() => setMenu(false)} />}
    </div>
  )
}

export function Unpaired(): ReactNode {
  return (
    <div className="ph-body safe-top" style={{ justifyContent: 'center', textAlign: 'center', gap: 14, maxWidth: 560, margin: '0 auto' }}>
      <strong style={{ fontSize: 22 }}>Pair with your laptop</strong>
      {standalone() ? (
        // DS.4: a Home Screen app has its own storage, so Safari's pairing doesn't reach it
        <span className="muted" style={{ lineHeight: 1.5 }}>
          Not paired yet. In mille-X on the laptop open Devices (top bar) › Pair new device, then scan its QR code here.
        </span>
      ) : (
        <span className="muted" style={{ lineHeight: 1.5 }}>In mille-X on the laptop open Devices (top bar) › Pair new device, then scan the QR code with this device's camera or the button below. Both must be on the same Wi-Fi, or both on Tailscale.</span>
      )}
      <div style={{ alignSelf: 'center' }}><ScanQr big /></div>
      <span className="muted" style={{ fontSize: 13 }}>or type the 6-digit code shown under the QR code</span>
      <PairCode />
    </div>
  )
}
