// ST · stage: left column (ST.2), focus area (ST.1), right column (ST.3) and the ST.4 layout machinery.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { META, copyNo, paneLabel, typeOf, type PaneId } from '@/panes/registry'
import { PANE_COMPONENTS } from '@/panes'
import { MiniBody, paneSubtitle } from '@/panes/minis'
import { PaneContext } from '@/panes/PaneFrame'
import { useStore, type SideMode } from '@/state/store'
import { PRESETS, cantPlace, focusPanes, placeIn, type DropSlot, type Focus, type Preset } from '@/state/layout'
import { useWindowSize } from '@/components/ui'
import { Icon } from '@/components/icons'
import { isTyping } from '@/commands/keyboard'
import { afterPaneDrag, isWorkspace, undock, useWindows } from '@/state/windows'
import { railPanes, useRail } from '@/state/rail'

export function resolveSideMode(mode: SideMode, w: number, split: boolean): Exclude<SideMode, 'auto'> {
  if (mode !== 'auto') return mode
  // Q2 default: live side columns at ≥1600px, chip stacks below; a split on a small screen gets a thin strip.
  if (w >= 1600) return 'full'
  if (w >= 1360 || !split) return 'chips'
  return 'strip'
}

export function Stage(): ReactNode {
  const layout = useStore((s) => s.layout)
  const sideMode = useStore((s) => s.sideMode)
  const focusMode = useStore((s) => s.focusMode)
  const { w } = useWindowSize()
  const split = layout.focus.slots.filter(Boolean).length > 1
  const mode = resolveSideMode(sideMode, w, split)
  const showCols = !focusMode && mode !== 'hidden'
  return (
    <div className="stage" data-spec-id="ST" style={focusMode ? { padding: 8 } : undefined}>
      {showCols && <SideColumn side="left" list={layout.left} mode={mode} />}
      <FocusArea focus={layout.focus} />
      {showCols && <SideColumn side="right" list={layout.right} mode={mode} />}
    </div>
  )
}

// ------------------------------------------------------------------------------------------------ side columns

function SideColumn({ side, list, mode }: { side: 'left' | 'right'; list: PaneId[]; mode: Exclude<SideMode, 'auto' | 'hidden'> }): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  const [colH, setH] = useState(600)
  const [over, setOver] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const pinned = useStore((s) => s.layout.pinned)
  const hoverClip = useStore((s) => s.hoverClip)
  const s = useStore.getState

  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setH(e.contentRect.height))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])

  // ST.6: the "In other windows" list at the bottom of the right column takes its share of the height.
  const awayN = useWindows((st) => (side === 'right' ? Object.keys(st.away).length : 0))
  const h = colH - (awayN ? 30 + awayN * 40 : 0)
  // Sizes shrink with age: tall live preview → short preview → one-line chips → "+N more" (D3).
  const sizes: ('tall' | 'short' | 'chip')[] = []
  let used = 0
  let shown = 0
  for (let i = 0; i < list.length; i++) {
    let size: 'tall' | 'short' | 'chip' = mode === 'full' ? (i === 0 ? 'tall' : i === 1 ? 'short' : 'chip') : 'chip'
    let px = size === 'tall' ? Math.min(340, Math.max(200, h * 0.46)) : size === 'short' ? Math.min(230, Math.max(150, h * 0.3)) : mode === 'strip' ? 32 : 32
    if (used + px + 8 > h - 30 && size !== 'chip') {
      size = 'chip'
      px = 32
    }
    if (used + px + 8 > h - 30 && i < list.length - 1) break
    sizes.push(size)
    used += px + 8
    shown++
  }
  const hidden = list.slice(shown)

  const onDrop = (e: React.DragEvent): void => {
    setOver(false)
    const t = e.dataTransfer.getData('text/millex-pane') as PaneId
    if (t) s().moveToColumn(t, side)
    useStore.setState({ dragging: null })
  }

  return (
    <div
      ref={ref}
      className={`side-col ${mode}${over ? ' dropping' : ''}`}
      data-spec-id={side === 'left' ? 'ST.2' : 'ST.3'}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('text/millex-pane')) {
          e.preventDefault()
          setOver(true)
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
    >
      {list.slice(0, shown).map((t, i) => (
        <SideItem key={t} type={t} size={sizes[i]} mode={mode} side={side} pinned={pinned.includes(t)} pulse={hoverClip?.srcPane === t} tallPx={Math.min(340, Math.max(200, h * 0.46))} shortPx={Math.min(230, Math.max(150, h * 0.3))} />
      ))}
      {side === 'right' && <AwayChips />}
      {hidden.length > 0 && (
        <div style={{ position: 'relative' }}>
          <div className="more" onClick={() => setMoreOpen((v) => !v)} title={hidden.map((t) => paneLabel(t)).join(', ')}>
            {mode === 'strip' ? `+${hidden.length}` : `+${hidden.length} more`}
          </div>
          {moreOpen && (
            <div className="popover" style={{ position: 'absolute', [side === 'left' ? 'left' : 'right']: 0, top: 26, width: 200 }} onMouseLeave={() => setMoreOpen(false)}>
              {hidden.map((t) => (
                <div key={t} className="menu-item" onClick={() => { s().openPane(t); setMoreOpen(false) }}>
                  <span className="dot" style={{ background: META[typeOf(t)].color }} />
                  {paneLabel(t)}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** ST.6 · panes that live in another window: one chip each; click to go to it. */
function AwayChips(): ReactNode {
  const away = useWindows((s) => s.away)
  const ids = Object.keys(away)
  if (!ids.length) return null
  return (
    <div className="away" data-spec-id="ST.6">
      <span className="label">In other windows</span>
      {ids.map((id) => (
        <div key={id} className="side-chip" title={`${paneLabel(id)} is in window ${away[id]} · click to go there`} onClick={() => window.millex?.send('win:focusPane', id)}>
          <span className="dot" style={{ background: META[typeOf(id)].color }} />
          <span className="t">{paneLabel(id)}</span>
          <span className="sub">⧉ {away[id]}</span>
        </div>
      ))}
    </div>
  )
}

function SideItem({ type: id, size, mode, side, pinned, pulse, tallPx, shortPx }: { type: PaneId; size: 'tall' | 'short' | 'chip'; mode: string; side: 'left' | 'right'; pinned: boolean; pulse: boolean; tallPx: number; shortPx: number }): ReactNode {
  const type = typeOf(id)
  const m = META[type]
  const s = useStore.getState
  const label = paneLabel(id)
  const sub = paneSubtitle(id)
  const common = {
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData('text/millex-pane', id)
      setTimeout(() => useStore.setState({ dragging: { kind: 'pane', pane: id } }))
    },
    onDragEnd: () => {
      useStore.setState({ dragging: null })
      void afterPaneDrag(id) // ST.6: dropped outside every mille-X window → its own window
    },
    onClick: (e: React.MouseEvent) => s().openPane(id, e.shiftKey ? 'beside' : 'focus'),
    title: `${label} (Alt+${m.key})${sub ? ' · ' + sub : ''} · click: swap into focus · shift+click: beside · drag: drop into a layout`
  }
  if (mode === 'strip') {
    return (
      <div className={`strip-dot${pulse ? ' pulse' : ''}`} {...common}>
        <span className="sq" style={{ background: m.color, width: 10, height: 10 }} />
        <span style={{ fontSize: 8.5, color: 'var(--muted)' }}>{m.key} {m.short.slice(0, 4)}</span>
      </div>
    )
  }
  if (size === 'chip') {
    return (
      <div className={`side-chip${pulse ? ' pulse' : ''}`} {...common} data-spec-id={`${side === 'left' ? 'ST.2' : 'ST.3'}`}>
        <span className="dot" style={{ background: m.color }} />
        <span className="pane-key">{m.key}</span>
        <span className="t">{label}</span>
        {sub && mode === 'full' && <span className="sub">{sub}</span>}
        {pinned && <span style={{ color: 'var(--accent)', fontSize: 10 }}>📌</span>}
      </div>
    )
  }
  return (
    <div className={`pane side-card${pulse ? ' pulse' : ''}`} style={{ height: size === 'tall' ? tallPx : shortPx }} {...common}>
      <div className="mph">
        <span className="sq" style={{ width: 8, height: 8, background: m.color }} />
        <span className="pane-key">{m.key}</span>
        {label}
        {sub && <span className="chip" style={{ fontSize: 10, padding: '1px 6px' }}>{sub}</span>}
        <span
          className={`pin${pinned ? ' on' : ''}`}
          title={pinned ? 'Unpin' : 'Pin to the top of this column'}
          onClick={(e) => {
            e.stopPropagation()
            s().pin(id)
          }}
        >
          {pinned ? '📌' : 'pin'}
        </span>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', position: 'relative' }}>
        <MiniBody id={id} />
      </div>
    </div>
  )
}

// ------------------------------------------------------------------------------------------------ focus area

function PaneSlot({ type: id, style, inCutout, reserve, multi }: { type: PaneId; style?: CSSProperties; inCutout?: boolean; reserve?: { w: number; h: number; corner: string } | null; multi: boolean }): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(900)
  const [clipOver, setClipOver] = useState(false)
  const type = typeOf(id)
  const active = useStore((s) => s.layout.focus.active === id)
  const pulse = useStore((s) => s.hoverClip?.srcPane === id)
  const Comp = PANE_COMPONENTS[type]
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  const strip = reserve?.corner === 'strip'
  // FM · in focus mode the pane's header (and the rows a pane marks .fm-top, the Browser's tabs) fold away; the thin
  // strip at its top brings them back while the mouse is up there
  const focusMode = useStore((s) => s.focusMode)
  const fold = focusMode && !inCutout
  const [topOpen, setTopOpen] = useState(false)
  const shut = useRef<number>(0)
  useEffect(() => void (!fold && setTopOpen(false)), [fold])
  const open = (): void => {
    clearTimeout(shut.current)
    setTopOpen(true)
  }
  const closeSoon = (): void => {
    clearTimeout(shut.current)
    shut.current = window.setTimeout(() => {
      // not while one of its menus is open, or while typing in it
      if (document.querySelector('.popover, .menu-pop') || ref.current?.querySelector('.ph:focus-within, .fm-top:focus-within')) return closeSoon()
      setTopOpen(false)
    }, 350)
  }
  const onMove = (e: React.MouseEvent): void => {
    if (!fold || !topOpen || !ref.current) return
    const tops = [...ref.current.querySelectorAll<HTMLElement>('.ph, .fm-top')]
    const bottom = Math.max(ref.current.getBoundingClientRect().top + 8, ...tops.map((t) => t.getBoundingClientRect().bottom))
    if (e.clientY > bottom + 24) closeSoon()
    else clearTimeout(shut.current)
  }
  return (
    <PaneContext.Provider value={{ id, type, width: w, narrow: w < 720, tiny: w < 480, tbNarrow: w - (reserve && reserve.corner !== 'strip' && reserve.corner.startsWith('t') ? reserve.w : 0) < 760, inCutout: !!inCutout, reserve: reserve ?? null }}>
      <div
        ref={ref}
        className={`pane in-focus${active ? ' active' : ''}${multi ? ' multi' : ''}${inCutout ? ' cutout-box' : ''}${pulse ? ' pulse' : ''}${clipOver ? ' drop-target' : ''}${fold ? ` fm-fold${topOpen ? ' top-open' : ''}` : ''}`}
        onMouseMove={onMove}
        onMouseLeave={() => fold && topOpen && closeSoon()}
        style={{ ...style, ...(reserve && !strip ? ({ '--rw': `${reserve.w}px` } as CSSProperties) : {}) }}
        data-spec-id={META[type].spec}
        data-pane-id={id}
        data-reserve={reserve ? reserve.corner : undefined}
        onMouseDownCapture={() => useStore.getState().setActive(id)}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('text/millex-clip')) {
            e.preventDefault()
            setClipOver(true)
          }
        }}
        onDragLeave={() => setClipOver(false)}
        onDrop={(e) => {
          const clipId = e.dataTransfer.getData('text/millex-clip')
          setClipOver(false)
          // (a pane that took it already, like a slide: not again)
          if (clipId && !e.defaultPrevented) {
            e.preventDefault()
            useStore.getState().dropClip(id, clipId)
            useStore.setState({ dragging: null })
          }
        }}
      >
        {fold && <div className="fm-hot" data-spec-id="FM.5" title="The pane's header" onMouseEnter={open} />}
        <div className="pane-col" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, marginRight: strip ? reserve!.w : 0 }}>
          <Comp />
        </div>
      </div>
    </PaneContext.Provider>
  )
}

function Divider({ onDrag, row, onReset }: { onDrag: (delta: number, size: number) => void; row?: boolean; onReset: () => void }): ReactNode {
  const [drag, setDrag] = useState(false)
  return (
    <div
      className={`divider${row ? ' row' : ''}${drag ? ' drag' : ''}`}
      data-spec-id="ST.4"
      title="Drag to resize · double-click for an even split"
      onDoubleClick={onReset}
      onPointerDown={(e) => {
        const el = e.currentTarget
        const parent = el.parentElement!
        const size = row ? parent.clientHeight : parent.clientWidth
        let last = row ? e.clientY : e.clientX
        el.setPointerCapture(e.pointerId)
        setDrag(true)
        const move = (ev: PointerEvent): void => {
          const pos = row ? ev.clientY : ev.clientX
          onDrag(pos - last, size)
          last = pos
        }
        const up = (): void => {
          setDrag(false)
          el.removeEventListener('pointermove', move)
          el.removeEventListener('pointerup', up)
          el.removeEventListener('lostpointercapture', up)
        }
        el.addEventListener('pointermove', move)
        el.addEventListener('pointerup', up)
        el.addEventListener('lostpointercapture', up)
      }}
    >
      <i />
    </div>
  )
}

function SlotOrFill({ t, index, style, multi, firstEmpty }: { t: PaneId | null; index: number | 'cutout'; style?: CSSProperties; multi: boolean; firstEmpty: boolean }): ReactNode {
  if (t) return <PaneSlot type={t} style={style} multi={multi} />
  return <FillRest slot={index} style={style} listen={firstEmpty} />
}

export function FocusArea({ focus }: { focus: Focus }): ReactNode {
  const dragging = useStore((s) => s.dragging)
  const setRatios = useStore((s) => s.setRatios)
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 1000, h: 700 })
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])

  const { preset, slots, ratios } = focus
  const multi = focusPanes(focus).length > 1
  const firstEmpty = slots.indexOf(null)
  const flex = (i: number): CSSProperties => ({ flex: `${ratios[i] ?? 1} 1 0`, minWidth: 0, minHeight: 0 })
  // ST.4: the divider's pointermove handler keeps the callback from the render where the drag started, so read the
  // current ratios from the store on every move (closed-over values would reset each step and the divider wouldn't move).
  const live = (): Focus => useStore.getState().layout.focus
  const resize = (i: number) => (d: number, total: number) => {
    const cur = live().ratios
    const sum = cur.reduce((a, b) => a + b, 0)
    const dr = (d / total) * sum
    const next = [...cur]
    next[i] = Math.max(0.25, next[i] + dr)
    next[i + 1] = Math.max(0.25, next[i + 1] - dr)
    setRatios(next)
  }
  const even = (): void => setRatios(live().ratios.map(() => 1), 1)
  const rowResize = (d: number, total: number): void => {
    const f = live()
    setRatios(f.ratios, Math.max(0.25, Math.min(4, f.rowRatio * (1 + (2 * d) / total))))
  }
  const slot = (i: number, style?: CSSProperties): ReactNode => <SlotOrFill key={i} t={slots[i]} index={i} style={style} multi={multi} firstEmpty={firstEmpty === i} />

  let body: ReactNode
  if (preset === 'grid' || preset === 'bigStack') {
    const stack = (a: number, b: number): ReactNode => (
      <div className="focus-colstack" style={{ flex: 1 }}>
        {slot(a, { flex: `${focus.rowRatio} 1 0`, minHeight: 0 })}
        <Divider row onDrag={rowResize} onReset={even} />
        {slot(b, { flex: '1 1 0', minHeight: 0 })}
      </div>
    )
    body =
      preset === 'grid' ? (
        <div className="focus-row">
          <div className="focus-colstack" style={flex(0)}>{stack(0, 2)}</div>
          <Divider onDrag={resize(0)} onReset={even} />
          <div className="focus-colstack" style={flex(1)}>{stack(1, 3)}</div>
        </div>
      ) : (
        <div className="focus-row">
          {slot(0, flex(0))}
          <Divider onDrag={resize(0)} onReset={even} />
          <div className="focus-colstack" style={flex(1)}>{stack(1, 2)}</div>
        </div>
      )
  } else if (focus.cutout) {
    const c = focus.cutout
    const cw = Math.round(Math.min(520, Math.max(300, size.w * 0.36)))
    const ch = Math.round(Math.min(420, Math.max(220, size.h * 0.45)))
    const pos: CSSProperties = { width: cw, height: ch, ...(c.corner.startsWith('t') ? { top: 46 } : { bottom: 8 }), ...(c.corner.endsWith('r') ? { right: 8 } : { left: 8 }) }
    body = (
      <div className="focus-row" style={{ position: 'relative' }}>
        {slots[0] ? (
          <PaneSlotWithReserve type={slots[0]} reserve={{ w: cw + 16, h: ch + 54, corner: c.corner }} />
        ) : (
          <FillRest slot={0} listen />
        )}
        {c.pane ? (
          <PaneSlot type={c.pane} inCutout multi style={{ position: 'absolute', ...pos }} />
        ) : (
          <div style={{ position: 'absolute', ...pos, zIndex: 5, display: 'flex' }}>
            <FillRest slot="cutout" listen={!!slots[0]} />
          </div>
        )}
      </div>
    )
  } else {
    body = (
      <div className="focus-row">
        {slots.map((_, i) => [i > 0 && <Divider key={`d${i}`} onDrag={resize(i - 1)} onReset={even} />, slot(i, flex(i))])}
      </div>
    )
  }

  return (
    <div
      className="focus-area"
      ref={ref}
      data-spec-id="ST.1"
      onDragEnter={(e) => {
        // ST.6: a pane dragged over from another mille-X window (no drag started here): show the picker for it.
        if (!dragging && e.dataTransfer.types.includes('text/millex-pane')) useStore.setState({ dragging: { kind: 'pane', pane: '' } })
      }}
    >
      {body}
      {dragging?.kind === 'pane' && <DropPicker pane={dragging.pane} />}
    </div>
  )
}

function PaneSlotWithReserve({ type, reserve }: { type: PaneId; reserve: { w: number; h: number; corner: string } }): ReactNode {
  // D5: only native panes host a cutout; the layout code already turns other cases into splits.
  return <PaneSlot type={type} reserve={META[typeOf(type)].native ? reserve : null} multi style={{ flex: 1 }} />
}

// ------------------------------------------------------------------------------------------------ snap zones + fill the rest

// ST.4 · Drag-and-drop picker. While a pane is dragged, the focus area shows the six layouts as tiles; each tile has
// its own rectangles to drop into. Hovering a rectangle previews where every pane ends up. A cutout spot that would
// sit over a web page / terminal shows a red "no" sign and can't be dropped on (D5).
const TILE_RECTS: Record<Preset, { slot: DropSlot; r: [number, number, number, number] }[]> = {
  single: [{ slot: 0, r: [0, 0, 1, 1] }],
  halves: [{ slot: 0, r: [0, 0, 0.5, 1] }, { slot: 1, r: [0.5, 0, 0.5, 1] }],
  thirds: [0, 1, 2].map((i) => ({ slot: i, r: [i / 3, 0, 1 / 3, 1] as [number, number, number, number] })),
  grid: [{ slot: 0, r: [0, 0, 0.5, 0.5] }, { slot: 1, r: [0.5, 0, 0.5, 0.5] }, { slot: 2, r: [0, 0.5, 0.5, 0.5] }, { slot: 3, r: [0.5, 0.5, 0.5, 0.5] }],
  bigStack: [{ slot: 0, r: [0, 0, 0.62, 1] }, { slot: 1, r: [0.62, 0, 0.38, 0.5] }, { slot: 2, r: [0.62, 0.5, 0.38, 0.5] }],
  cutoutCorner: [{ slot: 0, r: [0, 0, 1, 1] }, { slot: 'cutout', r: [0.58, 0.07, 0.38, 0.46] }]
}

function DropPicker({ pane }: { pane: PaneId }): ReactNode {
  const layout = useStore((s) => s.layout)
  const [over, setOver] = useState<{ p: Preset; slot: DropSlot } | null>(null)
  const [newWin, setNewWin] = useState(false)
  // Where everything would land if dropped on the hovered rectangle (labels for that tile).
  const preview = over && pane ? placeIn(layout, pane, over.p, over.slot).layout.focus : null
  const occupant = (p: Preset, slot: DropSlot): PaneId | null => {
    if (!preview || over?.p !== p) return null
    return slot === 'cutout' ? preview.cutout?.pane ?? null : preview.slots[slot] ?? null
  }
  const drop = (p: Preset, slot: DropSlot, e: React.DragEvent): void => {
    useStore.setState({ dragging: null })
    // A pane from another window is only known by its id once dropped (ST.6).
    const id = pane || (e.dataTransfer.getData('text/millex-pane') as PaneId)
    if (id) useStore.getState().placeIn(id, p, slot)
  }
  return (
    <div
      className="snap-layer drop-picker"
      data-spec-id="ST.4"
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return
        setOver(null)
        if (!pane && !e.relatedTarget) useStore.setState({ dragging: null }) // a pane from another window left again
      }}
    >
      <div className="drop-hint">
        Drop {pane ? <b style={{ color: META[typeOf(pane)].color }}>{paneLabel(pane)}</b> : 'the pane'} into a layout · Esc to cancel{isWorkspace ? '' : ' · side columns to park it'}
      </div>
      <div className="drop-tiles">
        {PRESETS.map((info) => (
          <div key={info.id} className={`drop-tile${layout.focus.preset === info.id ? ' current' : ''}${over?.p === info.id ? ' hot' : ''}`}>
            <span className="drop-name">{info.name}</span>
            <div className="drop-mini">
              {TILE_RECTS[info.id].map(({ slot, r }) => {
                const banned = pane ? cantPlace(layout, pane, info.id, slot) : null
                const hot = over?.p === info.id && over.slot === slot
                const who = occupant(info.id, slot)
                return (
                  <div
                    key={String(slot)}
                    className={`drop-rect${slot === 'cutout' ? ' cut' : info.cutout ? ' under-cut' : ''}${hot ? ' hot' : ''}${banned ? ' banned' : ''}`}
                    style={{ left: `${r[0] * 100}%`, top: `${r[1] * 100}%`, width: `${r[2] * 100}%`, height: `${r[3] * 100}%` }}
                    title={banned ?? `${pane ? paneLabel(pane) : 'Pane'} → ${info.name}`}
                    onDragOver={(e) => {
                      e.stopPropagation()
                      if (banned) {
                        e.dataTransfer.dropEffect = 'none'
                        return setOver(null)
                      }
                      e.preventDefault()
                      if (!hot) setOver({ p: info.id, slot })
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      if (!banned) drop(info.id, slot, e)
                    }}
                  >
                    {banned ? (
                      <svg className="no-sign" viewBox="0 0 24 24" aria-label="Can't drop here">
                        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2.4" />
                        <line x1="5.6" y1="18.4" x2="18.4" y2="5.6" stroke="currentColor" strokeWidth="2.4" />
                      </svg>
                    ) : who ? (
                      <span className="drop-who" style={{ color: META[typeOf(who)].color }}>{paneLabel(who)}</span>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>
      {pane && (
        <div
          className={`drop-window${newWin ? ' hot' : ''}`}
          data-spec-id="ST.6"
          onDragOver={(e) => {
            e.preventDefault()
            e.stopPropagation()
            setNewWin(true)
            setOver(null)
          }}
          onDragLeave={() => setNewWin(false)}
          onDrop={(e) => {
            e.preventDefault()
            useStore.setState({ dragging: null })
            void undock(pane)
          }}
        >
          ⧉ New window: drop here to open {paneLabel(pane)} in its own window (on your other screen if you have one) · or drag it right out of mille-X
        </div>
      )}
    </div>
  )
}

function FillRest({ slot, style, listen }: { slot: number | 'cutout'; style?: CSSProperties; listen?: boolean }): ReactNode {
  const layout = useStore((s) => s.layout)
  const fill = useStore((s) => s.fillSlot)
  const inFocus = focusPanes(layout.focus)
  // Every pane not in focus, in launcher order, numbered by its own key (as in the rail and the side columns); extra
  // copies in the side columns follow their pane, without a key.
  const rail = useRail()
  const shown = railPanes(rail)
  const order = (id: PaneId): number => shown.findIndex((p) => p.type === typeOf(id)) * 100 + copyNo(id)
  const options: PaneId[] = [...layout.right, ...layout.left, ...shown.map((p) => p.type)].filter((t, i, a) => !inFocus.includes(t) && a.indexOf(t) === i && !rail.hidden.includes(typeOf(t))).sort((a, b) => order(a) - order(b))
  const keyOf = (id: PaneId): string | undefined => (copyNo(id) === 1 ? META[typeOf(id)].key : undefined)
  useEffect(() => {
    if (!listen) return
    const onKey = (e: KeyboardEvent): void => {
      if (useStore.getState().overlay || isTyping(e.target) || e.ctrlKey || e.altKey) return
      const hit = options.find((t) => keyOf(t) === e.key)
      if (hit) {
        e.preventDefault()
        e.stopPropagation()
        fill(slot, hit)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [listen, options, slot, fill])
  return (
    <div className="fill-rest fadein" style={style} data-spec-id="ST.4">
      <span className="label" style={{ marginBottom: 6 }}>Fill the rest{slot === 'cutout' ? ' · cutout' : ''}</span>
      {/* The panes as tiles with their detailed icons (there's room here); names stay while you learn the icons. */}
      <div className="fill-grid">
        {options.map((t) => (
          <div key={t} className="fill-tile" title={`${paneLabel(t)}${keyOf(t) ? ` · ${keyOf(t)}` : ''}`} onClick={() => fill(slot, t)}>
            {keyOf(t) && <span className="k">{keyOf(t)}</span>}
            <span style={{ color: META[typeOf(t)].color }}><Icon name={META[typeOf(t)].icon} size={44} large /></span>
            <span className="nm">{paneLabel(t)}</span>
            <span className="sub">{paneSubtitle(t)}</span>
          </div>
        ))}
      </div>
      <div className="list-row muted" onClick={() => useStore.getState().open('palette')}>
        <span className="k">N</span>New pane or item…
      </div>
    </div>
  )
}
