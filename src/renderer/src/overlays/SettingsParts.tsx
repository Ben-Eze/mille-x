// T.6 · Settings' building blocks: collapsible subsections (which are open is remembered on this computer) and the
// picture pickers (theme, button labels, side columns), so a choice shows what it does rather than describing it.
import { useState, type ReactNode } from 'react'
import { useStore, type SideMode } from '@/state/store'
import { useTheme, type Theme } from '@/state/theme'
import { Icon, type IconName } from '@/components/iconSet'
import { TIP_SPEEDS, useTipSpeed } from '@/components/Tip'
import './settings.css'

const OPEN_KEY = 'millex.settings.open'
const readOpen = (): Record<string, boolean> => {
  try {
    return JSON.parse(localStorage.getItem(OPEN_KEY) ?? '{}') as Record<string, boolean>
  } catch {
    return {}
  }
}

/** Open a subsection before Settings shows it (a deep link). */
export function openSub(id: string): void {
  try {
    localStorage.setItem(OPEN_KEY, JSON.stringify({ ...readOpen(), [id]: true }))
  } catch {
    /* private window */
  }
}

/** A subsection: its header folds it (remembered); `first` opens it until you've chosen otherwise. */
export function Sub({ id, icon, colour, title, sub, first, children }: { id: string; icon: IconName; colour?: string; title: string; sub?: ReactNode; first?: boolean; children: ReactNode }): ReactNode {
  const [open, setOpen] = useState<boolean>(() => readOpen()[id] ?? !!first)
  const toggle = (): void => {
    const all = readOpen()
    all[id] = !open
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify(all))
    } catch {
      /* private window */
    }
    setOpen(!open)
  }
  return (
    <section className={`set-sub${open ? ' open' : ''}`} data-sub={id}>
      <button className="set-sub-head" onClick={toggle} aria-expanded={open}>
        <span className="set-sub-ic" style={colour ? { color: colour } : undefined}><Icon name={icon} size={16} /></span>
        <span className="set-sub-t">{title}</span>
        {sub && <span className="set-sub-s">{sub}</span>}
        <span className="set-sub-chev"><Icon name="down" size={13} /></span>
      </button>
      {open && <div className="set-sub-body">{children}</div>}
    </section>
  )
}

/** One option of a picture picker. */
function Pick({ on, label, sub, onClick, children }: { on: boolean; label: string; sub?: string; onClick: () => void; children: ReactNode }): ReactNode {
  return (
    <button className={`set-pick${on ? ' on' : ''}`} onClick={onClick} aria-pressed={on} title={sub ? `${label} · ${sub}` : label}>
      <span className="set-pick-pic">{children}</span>
      <span className="set-pick-l">{label}</span>
      {sub && <span className="set-pick-s">{sub}</span>}
    </button>
  )
}

/** LK.2 · Dark or light: each drawn as a little window in its own colours. */
export function ThemePick(): ReactNode {
  const theme = useTheme((s) => s.theme)
  const setTheme = useTheme((s) => s.setTheme)
  const win = (t: Theme): ReactNode => (
    <span className={`pic-win th-${t}`}>
      <i className="pw-top" />
      <i className="pw-rail" />
      <i className="pw-side" />
      <i className="pw-focus">
        <i className="pw-line w1" />
        <i className="pw-line w2" />
        <i className="pw-line w3" />
        <i className="pw-acc" />
      </i>
      <i className="pw-side r" />
    </span>
  )
  return (
    <div className="set-picks">
      <Pick on={theme === 'dark'} label="Dark" onClick={() => setTheme('dark')}>{win('dark')}</Pick>
      <Pick on={theme === 'light'} label="Light" onClick={() => setTheme('light')}>{win('light')}</Pick>
    </div>
  )
}

/** IC · Button labels: a toolbar with icons only, and with icons and words. */
export function LabelsPick(): ReactNode {
  const v = useStore((s) => s.buttonLabels)
  const set = useStore((s) => s.setButtonLabels)
  const bar = (words: boolean): ReactNode => (
    <span className="pic-bar">
      {([['pencil', 'Edit'], ['copy', 'Copy'], ['bin', 'Delete']] as const).map(([ic, w]) => (
        <span key={ic} className="pb-btn">
          <Icon name={ic} size={12} />
          {words && <span>{w}</span>}
        </span>
      ))}
    </span>
  )
  return (
    <div className="set-picks">
      <Pick on={v === 'icons'} label="Icons" sub="names and keys on hover" onClick={() => set('icons')}>{bar(false)}</Pick>
      <Pick on={v === 'words'} label="Icons and words" onClick={() => set('words')}>{bar(true)}</Pick>
    </div>
  )
}

/** ST.2 / ST.3 · Side columns: each mode drawn as the screen it gives (rail, columns, focus area). */
export function SidePick(): ReactNode {
  const v = useStore((s) => s.sideMode)
  const set = useStore((s) => s.setSideMode)
  const col = (mode: Exclude<SideMode, 'auto'>, right = false): ReactNode =>
    mode === 'hidden' ? null : (
      <span className={`ps-col ${mode}${right ? ' r' : ''}`}>
        {mode === 'full' && (
          <>
            <i className="ps-card tall" />
            <i className="ps-card" />
            <i className="ps-chip" />
            <i className="ps-chip" />
          </>
        )}
        {mode === 'chips' && [0, 1, 2, 3, 4].map((i) => <i key={i} className="ps-chip" />)}
        {mode === 'strip' && [0, 1, 2, 3, 4].map((i) => <i key={i} className="ps-dot" />)}
      </span>
    )
  const screen = (mode: Exclude<SideMode, 'auto'>): ReactNode => (
    <span className="pic-screen">
      <i className="ps-rail" />
      {col(mode)}
      <i className="ps-focus" />
      {col(mode, true)}
    </span>
  )
  const OPTS: [SideMode, string, string][] = [
    ['auto', 'Auto', 'previews on wide screens (≥1600px), chips below'],
    ['full', 'Previews', 'live cards, then chips'],
    ['chips', 'Chips', 'one line each'],
    ['strip', 'Strip', 'a thin strip of dots'],
    ['hidden', 'Hidden', 'all width to the focus area']
  ]
  return (
    <div className="set-picks five">
      {OPTS.map(([m, label, sub]) => (
        <Pick key={m} on={v === m} label={label} sub={sub} onClick={() => set(m)}>
          {m === 'auto' ? (
            <span className="pic-auto">
              {screen('full')}
              {screen('chips')}
            </span>
          ) : (
            screen(m)
          )}
        </Pick>
      ))}
    </div>
  )
}

/** LK.4 · Tooltips: how soon the name (and key) of what you hover shows, from at once to never. */
export function TipSpeedPick(): ReactNode {
  const speed = useTipSpeed((s) => s.speed)
  const setSpeed = useTipSpeed((s) => s.setSpeed)
  const i = Math.max(0, TIP_SPEEDS.findIndex((t) => t.v === speed))
  return (
    <div className="set-slider" data-spec-id="LK.4">
      <input type="range" min={0} max={TIP_SPEEDS.length - 1} step={1} value={i} onChange={(e) => setSpeed(TIP_SPEEDS[Number(e.target.value)].v)} aria-label="Tooltip speed" aria-valuetext={TIP_SPEEDS[i].label} />
      <div className="set-slider-stops">
        {TIP_SPEEDS.map((t, j) => (
          <button key={t.v} className={j === i ? 'on' : ''} onClick={() => setSpeed(t.v)}>
            {t.label}
          </button>
        ))}
      </div>
    </div>
  )
}
