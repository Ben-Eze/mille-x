// P10.5.14 · History: a deck's versions compared, as git / VS Code compare files and Office compares documents, but for
// slides. The versions list (autosaves, commits with their message, the version changed outside, the state before a
// restore) is on the left: pick an old (A) and a new (B) one; B is the deck as it is now unless you pick another.
//
//   Deck view: one row per slide, old | new side by side, outlined by status: deleted (red), added (green), modified
//   (yellow), moved in the deck (blue, with "3 → 5"), updated (purple: a live image refreshed from its file), same
//   (grey). Animate plays the deck changing from A to B (slides sliding to their new places, deleted fading out,
//   added fading in).
//   Slide view: the two versions of one slide large, each object outlined by its status, a moved one with its old
//   place dashed and an arrow; changed text shows its word diff inside the box (red struck out on the old side, green
//   on the new). Click an object (on the slide or in the list) to see it change; Animate plays the whole slide.
//
// Changes can be taken back one by one while B is now: Revert a slide or an object (to A's), or Restore all of A.
// Every one is a normal edit of the deck (Ctrl+Z undoes it).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import { api } from '@/state/data'
import { Icon, type IconName } from '@/components/iconSet'
import { SlideView } from '../SlideView'
import { deckCss, displayHtml, serialize, slidesOf } from '../dom'
import { H, W, cx, cy } from '../model'
import type { DeckAction } from '../control'
import { STATUSES, describe, diffDeck, type DeckDiff, type ElDiff, type SlideDiff, type SlideInfo, type St } from './diff'
import { DIFF_CSS, revertEl, revertSlide, sideSlide, slideInfos } from './extract'
import './history.css'

interface VersionInfo {
  ts: number
  size: number
  kind: 'auto' | 'commit' | 'outside' | 'restore'
  message?: string
}
interface Ver {
  doc: Document
  html: string
  infos: SlideInfo[]
  css: string
}

export const ST_LABEL: Record<St, string> = { deleted: 'Deleted', added: 'Added', modified: 'Modified', moved: 'Moved', updated: 'Updated', same: 'Same' }
const KIND_LABEL = { auto: 'Autosave', commit: 'Commit', outside: 'Changed outside', restore: 'Before restore' }
const when = (ts: number): string => new Date(ts).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const ANIM = { duration: 900, easing: 'cubic-bezier(.4,0,.2,1)' }

export function DeckHistory({
  name, base, origin, nowHtml, nowVer, onApply, onClose, ctl, commitFirst
}: {
  name: string
  base: string
  origin: string
  /** the deck as it is now (the editor's document) */
  nowHtml: () => string
  /** changes when the deck changes (a revert, an edit by Claude): now is read again */
  nowVer: number
  /** `whole`: the whole deck replaced (Restore A: what it was is kept as a version first) */
  onApply: (html: string, said: string, whole?: boolean) => void
  onClose: () => void
  /** the history's own commands (keys), called by the editor */
  ctl: MutableRefObject<((a: DeckAction) => void) | null>
  /** opened to commit: the message field has focus */
  commitFirst?: boolean
}): ReactNode {
  const [list, setList] = useState<VersionInfo[] | null>(null)
  const [aTs, setATs] = useState<number | null>(null)
  const [bTs, setBTs] = useState(0)
  const vers = useRef(new Map<number, Ver>())
  const [tick, setTick] = useState(0)
  const [view, setView] = useState<'deck' | 'slide'>('deck')
  const [row, setRow] = useState(0)
  const [textDiff, setTextDiff] = useState(true)
  const [only, setOnly] = useState(false)
  const [sel, setSel] = useState<string | null>(null)
  const [grid, setGrid] = useState(false)
  const [play, setPlay] = useState(0)
  const [animating, setAnimating] = useState(false)
  const [msg, setMsg] = useState('')
  const [mainW, setMainW] = useState(800)
  const root = useRef<HTMLDivElement>(null)
  const main = useRef<HTMLDivElement>(null)
  const msgEl = useRef<HTMLInputElement>(null)
  const rightRoot = useRef<ShadowRoot | null>(null)
  const gridEl = useRef<HTMLDivElement>(null)

  const liveUrl = useCallback((img: Element): string | null => {
    const good = img.getAttribute('data-good')
    return good ? base + good : origin + (img.getAttribute('src') ?? '').split('?')[0]
  }, [base, origin])

  const read = async (ts: number): Promise<Ver> => {
    const cached = vers.current.get(ts)
    if (cached && ts !== 0) return cached
    const html = ts === 0 ? nowHtml() : await api<string>('deck:historyRead', name, ts)
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const v = { doc, html, infos: slideInfos(doc), css: `${deckCss(doc, base)}\n${DIFF_CSS}` }
    vers.current.set(ts, v)
    return v
  }

  // the versions; A: the newest one that differs from now
  // autosaves (and the state before a restore) hidden unless asked for: commits are the versions that matter
  const [showAuto, setShowAuto] = useState(() => localStorage.getItem('millex.deck.histAuto') === 'on')
  const toggleAuto = (): void =>
    setShowAuto((v) => {
      localStorage.setItem('millex.deck.histAuto', v ? 'off' : 'on')
      return !v
    })
  const autos = (list ?? []).filter((v) => v.kind === 'auto' || v.kind === 'restore').length
  const loadList = useCallback(async (pickA: boolean): Promise<void> => {
    const l = await api<VersionInfo[]>('deck:history', name)
    setList(l)
    if (!pickA) return
    const now = nowHtml()
    let pick = l[0]?.ts ?? null
    // the newest commit that differs from now; else the newest version that does
    const order = [...l.filter((v) => v.kind === 'commit'), ...l.filter((v) => v.kind !== 'commit')]
    for (const v of order.slice(0, 10)) {
      if ((await read(v.ts)).html !== now) {
        pick = v.ts
        break
      }
    }
    setATs(pick)
  }, [name])
  useEffect(() => {
    void loadList(true)
    if (commitFirst) setTimeout(() => msgEl.current?.focus(), 50)
    else root.current?.focus()
  }, [name])
  // the deck changed (a revert here, Claude, …): now read again
  useEffect(() => {
    vers.current.delete(0)
    setTick((t) => t + 1)
  }, [nowVer])

  const [A, setA] = useState<Ver | null>(null)
  const [B, setB] = useState<Ver | null>(null)
  useEffect(() => {
    let live = true
    if (aTs === null) return
    void Promise.all([read(aTs), read(bTs)]).then(([a, b]) => {
      if (!live) return
      setA(a)
      setB(b)
    })
    return () => {
      live = false
    }
  }, [aTs, bTs, tick])
  const diff: DeckDiff | null = useMemo(() => (A && B ? diffDeck(A.infos, B.infos) : null), [A, B])
  const rows = diff ? (only ? diff.rows.filter((r) => r.st !== 'same') : diff.rows) : []
  const r = rows[Math.min(row, rows.length - 1)] as SlideDiff | undefined

  useLayoutEffect(() => {
    if (!main.current) return
    const ro = new ResizeObserver(() => main.current && setMainW(main.current.clientWidth))
    ro.observe(main.current)
    return () => ro.disconnect()
  }, [])

  // ---------------------------------------------------------------- what's shown
  // by place, not id (a copied slide can carry its original's id)
  const slideOf = (v: Ver | null, i: number | null): HTMLElement | null => (v && i !== null ? slidesOf(v.doc)[i] ?? null : null)
  const html = (d: SlideDiff, side: 'a' | 'b', withText: boolean): string => {
    const s = side === 'a' ? slideOf(A, d.ai) : slideOf(B, d.bi)
    if (!s) return ''
    return displayHtml(sideSlide(s, d, side, withText, side === 'b' ? slideOf(A, d.ai) : null), base, origin, liveUrl)
  }

  // ---------------------------------------------------------------- actions
  const canRevert = bTs === 0
  const revertRow = (d: SlideDiff | undefined): void => {
    if (!d || !A || !canRevert || d.st === 'same') return
    const now = new DOMParser().parseFromString(nowHtml(), 'text/html')
    revertSlide(now, A.doc, d)
    onApply(serialize(now), d.st === 'added' ? 'Slide removed (as in the old version)' : d.st === 'deleted' ? 'Slide brought back' : 'Slide reverted')
  }
  const revertObj = (d: SlideDiff | undefined, e: ElDiff | undefined): void => {
    if (!d || !e || !A || !canRevert || e.st === 'same') return
    const now = new DOMParser().parseFromString(nowHtml(), 'text/html')
    revertEl(now, A.doc, d, e.id)
    onApply(serialize(now), e.st === 'added' ? 'Removed (as in the old version)' : e.st === 'deleted' ? 'Brought back' : 'Reverted')
  }
  const restoreA = (): void => {
    if (!A || aTs === null) return
    onApply(A.html, `Restored the version of ${when(aTs)}`, true)
  }
  const commit = async (): Promise<void> => {
    await api('deck:commit', name, msg)
    setMsg('')
    await loadList(false)
    root.current?.focus()
  }
  const go = (dir: 1 | -1, changedOnly: boolean): void => {
    if (!rows.length) return
    let i = Math.min(row, rows.length - 1)
    for (let k = 0; k < rows.length; k++) {
      i = (i + dir + rows.length) % rows.length
      if (!changedOnly || rows[i].st !== 'same') break
    }
    setRow(i)
    setSel(null)
    setView('slide')
  }

  // ---------------------------------------------------------------- animation
  /** Objects of the slide shown changing from A to B on the new side. */
  const animateEls = (ids: string[] | null): void => {
    const rt = rightRoot.current
    if (!rt || !r) return
    const els = r.els.filter((e) => e.st !== 'same' && (!ids || ids.includes(e.id)))
    if (!els.length) return
    setAnimating(true)
    let longest = 0
    els.forEach((e, k) => {
      const n = rt.querySelector<HTMLElement>(`[data-id="${CSS.escape(e.id)}"]`)
      if (!n) return
      const delay = ids ? 0 : k * 70
      longest = Math.max(longest, delay + 1100)
      const rot = (x?: { rot: number }): string => `rotate(${x?.rot ?? 0}deg)`
      if (e.st === 'deleted') n.animate([{ opacity: 1, transform: rot(e.a) }, { opacity: 1, transform: rot(e.a), offset: 0.3 }, { opacity: 0, transform: `${rot(e.a)} scale(0.85)` }], { ...ANIM, delay, fill: 'both' })
      else if (e.st === 'added') n.animate([{ opacity: 0, transform: `${rot(e.b)} scale(0.85)` }, { opacity: 0, transform: `${rot(e.b)} scale(0.85)`, offset: 0.3 }, { opacity: 1, transform: rot(e.b) }], { ...ANIM, delay, fill: 'both' })
      else if (e.moved && e.a && e.b) {
        const dx = cx(e.a.r) - cx(e.b.r)
        const dy = cy(e.a.r) - cy(e.b.r)
        const sx = e.b.r.w ? e.a.r.w / e.b.r.w : 1
        const sy = e.b.r.h ? e.a.r.h / e.b.r.h : 1
        n.animate([{ transform: `translate(${dx}px, ${dy}px) ${rot(e.a)} scale(${sx}, ${sy})` }, { transform: `translate(0px, 0px) ${rot(e.b)} scale(1, 1)` }], { ...ANIM, delay, fill: 'backwards' })
      }
      if (e.st === 'modified' || e.st === 'updated') {
        const c = e.st === 'updated' ? '#9333ea' : '#eab308'
        n.animate([{ filter: 'drop-shadow(0 0 0 transparent)' }, { filter: `drop-shadow(0 0 22px ${c})` }, { filter: 'drop-shadow(0 0 0 transparent)' }], { duration: 1100, delay })
        // the new words come in after the old ones went
        n.querySelectorAll<HTMLElement>('ins.mx-w').forEach((x, i) => x.animate([{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1 }], { duration: 1100, delay: delay + i * 40, fill: 'backwards' }))
      }
    })
    setTimeout(() => setAnimating(false), longest)
  }
  /** The deck changing from A to B: tiles slide from their old places to their new ones. */
  const animateDeck = (): void => {
    const g = gridEl.current
    if (!g || !diff) return
    setAnimating(true)
    for (const t of g.querySelectorAll<HTMLElement>('[data-tile]')) {
      const st = t.dataset.st as St
      const dx = Number(t.dataset.dx)
      const dy = Number(t.dataset.dy)
      if (st === 'deleted') t.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(0.6)' }], { duration: 600, easing: ANIM.easing, fill: 'both' })
      else if (st === 'added') t.animate([{ opacity: 0, transform: 'scale(0.6)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 600, delay: 1100, easing: ANIM.easing, fill: 'both' })
      else if (dx || dy) t.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], { duration: 900, delay: 400, easing: ANIM.easing, fill: 'backwards' })
      if (st === 'modified' || st === 'updated') t.animate([{ boxShadow: '0 0 0 0 transparent' }, { boxShadow: `0 0 0 6px ${st === 'updated' ? '#9333ea55' : '#eab30866'}` }, { boxShadow: '0 0 0 0 transparent' }], { duration: 900, delay: 1300 })
    }
    setTimeout(() => setAnimating(false), 1900)
  }
  useEffect(() => {
    if (play && grid) animateDeck()
  }, [play])
  const animate = (): void => {
    if (view === 'slide') return animateEls(sel ? [sel] : null)
    if (!grid) setGrid(true)
    setPlay((p) => p + 1)
  }

  // the editor passes the history's keys here
  ctl.current = (a: DeckAction): void => {
    switch (a) {
      case 'histNext': return go(1, true)
      case 'histPrev': return go(-1, true)
      case 'histView': return setView((v) => (v === 'deck' ? 'slide' : 'deck'))
      case 'histAnimate': return animate()
      case 'histText': return setTextDiff((t) => !t)
      case 'histOnly': return setOnly((o) => !o)
      case 'histAuto': return toggleAuto()
      case 'histRevert': {
        if (view !== 'slide') return
        const e = sel ? r?.els.find((x) => x.id === sel) : undefined
        return e ? revertObj(r, e) : revertRow(r)
      }
      case 'histRestore': return restoreA()
      case 'commit': return msgEl.current?.focus()
    }
  }

  // ---------------------------------------------------------------- render pieces
  const chip = (st: St, n?: number): ReactNode => (
    <span key={st} className={`dh-chip st-${st}`}>
      {ST_LABEL[st]}
      {n !== undefined && <b>{n}</b>}
    </span>
  )
  const vLabel = (ts: number | null): string => {
    if (ts === 0) return 'Now'
    const v = list?.find((x) => x.ts === ts)
    return v ? `${v.message ?? KIND_LABEL[v.kind]} · ${when(v.ts)}` : ''
  }
  const tb = (icon: IconName, title: string, run: () => void, on = false, disabled = false, label?: string): ReactNode => (
    <button className={`btn sm ghost dh-ib${on ? ' on' : ''}`} title={title} aria-label={title} onClick={() => { run(); root.current?.focus() }} disabled={disabled}>
      <Icon name={icon} size={15} />
      {label && <span>{label}</span>}
    </button>
  )

  /** A slide's objects outlined by status, over one side (slide px × scale). */
  const marks = (d: SlideDiff, side: 'a' | 'b', scale: number): ReactNode => (
    <div className="dh-marks" style={{ width: W * scale, height: H * scale }}>
      {d.els.map((e) => {
        const it = side === 'a' ? e.a : e.b
        if (!it || e.st === 'same') return null
        const box = (rr: typeof it.r, extra = ''): React.CSSProperties & { className?: string } => ({ left: rr.l * scale, top: rr.t * scale, width: rr.w * scale, height: rr.h * scale, transform: it.rot ? `rotate(${it.rot}deg)` : undefined, ...(extra ? {} : {}) })
        const ghost = side === 'b' && e.moved && e.a ? e.a : null
        return (
          <div key={e.id}>
            {ghost && !animating && <div className="dh-ghost" style={box(ghost.r)} />}
            {ghost && !animating && (
              <svg className="dh-arrow" width={W * scale} height={H * scale}>
                <defs>
                  <marker id={`ah-${e.id}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                    <path d="M0 0L10 5L0 10z" fill="#2563eb" />
                  </marker>
                </defs>
                <line x1={cx(ghost.r) * scale} y1={cy(ghost.r) * scale} x2={cx(it.r) * scale} y2={cy(it.r) * scale} stroke="#2563eb" strokeWidth={2} markerEnd={`url(#ah-${e.id})`} />
              </svg>
            )}
            <div
              className={`dh-mark st-${e.st}${e.moved && e.st === 'modified' ? ' also-moved' : ''}${sel === e.id ? ' on' : ''}${animating ? ' quiet' : ''}`}
              style={box(it.r)}
              title={`${it.label} · ${describe(e)}`}
              onClick={() => {
                setSel(e.id)
                animateEls([e.id])
              }}
            />
          </div>
        )
      })}
    </div>
  )

  // ---------------------------------------------------------------- render
  // side by side when each can be 400 px wide, else A above B (the laptop's pane)
  const stacked = (mainW - 42) / 2 < 400
  const colW = stacked ? Math.min(mainW - 28, 760) : Math.floor((mainW - 42) / 2)
  const bigScale = Math.min(colW / W, 0.45)
  const thumbW = Math.min(300, Math.max(120, Math.floor((mainW - 150) / 2)))
  const thumbScale = thumbW / W
  const slideCounts = r ? Object.fromEntries(STATUSES.map((s) => [s, r.els.filter((e) => e.st === s).length])) as Record<St, number> : null

  return (
    <div
      className="dh"
      data-spec-id="P10.5.14"
      tabIndex={-1}
      ref={root}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.stopPropagation()
        if (view === 'slide') setView('deck')
        else if (grid) setGrid(false)
        else onClose()
      }}
    >
      <div className="dh-side">
        <div className="dh-head">
          <button className="btn sm ghost" onClick={onClose} title="Back to the slides (Esc)">
            <Icon name="back" size={14} />
          </button>
          <strong className="grow">History</strong>
        </div>
        <div className="dh-commit">
          <input
            ref={msgEl}
            className="fld"
            value={msg}
            aria-label="Commit message"
            onChange={(e) => setMsg(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Enter') void commit()
              if (e.key === 'Escape') root.current?.focus()
            }}
          />
          <button className="btn sm pri" onClick={() => void commit()} title="Keep the deck as it is now as a named version (Ctrl+Shift+S)">
            <Icon name="commit" size={14} /> Commit
          </button>
        </div>
        <div className="dh-cols">
          {autos > 0 && (
            <button className={`btn sm ghost dh-autos${showAuto ? ' on' : ''}`} onClick={() => { toggleAuto(); root.current?.focus() }} title={`${showAuto ? 'Hide' : 'Show'} the autosaves (S): kept when the deck is closed, and once a day while it's edited`} aria-label="Show autosaves">
              <Icon name="clock" size={12} /> {autos}
            </button>
          )}
          <span className="grow" />
          <span title="Old (A)">A</span>
          <span title="New (B)">B</span>
        </div>
        <div className="dh-list">
          {[{ ts: 0, kind: 'now' as const, size: 0 }, ...(list ?? []).filter((v) => showAuto || v.kind === 'commit' || v.kind === 'outside' || v.ts === aTs || v.ts === bTs)].map((v) => (
            <div key={v.ts} className={`dh-ver k-${v.kind}${aTs === v.ts ? ' a' : ''}${bTs === v.ts ? ' b' : ''}`} onClick={() => v.ts !== bTs && setATs(v.ts)} title={v.ts ? 'Click: compare from this version (A)' : 'The deck as it is now'}>
              <span className="dh-dot" />
              <span className="dh-ver-text">
                <span className="dh-ver-msg">{v.ts === 0 ? 'Now' : 'message' in v && v.message ? v.message : KIND_LABEL[v.kind as keyof typeof KIND_LABEL]}</span>
                {v.ts !== 0 && <span className="dh-ver-time">{when(v.ts)}</span>}
              </span>
              <input type="radio" name="dh-a" checked={aTs === v.ts} disabled={v.ts === bTs} onChange={() => setATs(v.ts)} onClick={(e) => e.stopPropagation()} aria-label="Old (A)" />
              <input type="radio" name="dh-b" checked={bTs === v.ts} disabled={v.ts === aTs} onChange={() => setBTs(v.ts)} onClick={(e) => e.stopPropagation()} aria-label="New (B)" />
            </div>
          ))}
          {list && !list.some((v) => v.kind === 'commit') && <div className="muted dh-none">No commits yet</div>}
        </div>
        <div className="dh-foot">
          <button className="btn sm" disabled={aTs === null} onClick={restoreA} title="Make the deck what A was (Ctrl+Alt+Shift+Z; Ctrl+Z undoes it)">
            <Icon name="undo" size={13} /> Restore A
          </button>
        </div>
      </div>

      <div className="dh-main">
        <div className="dh-bar">
          <span className="dh-seg">
            <button className={`btn sm ghost${view === 'deck' ? ' on' : ''}`} onClick={() => setView('deck')} title="Whole presentation (V)">
              <Icon name="slides" size={14} /> Deck
            </button>
            <button className={`btn sm ghost${view === 'slide' ? ' on' : ''}`} onClick={() => setView('slide')} title="One slide (V)">
              <Icon name="slide" size={14} /> Slide
            </button>
          </span>
          <span className="dh-chips">
            {view === 'deck' && diff && STATUSES.filter((s) => diff.counts[s] || s === 'same').map((s) => chip(s, diff.counts[s]))}
            {view === 'slide' && slideCounts && (r?.st === 'same' && !r.els.some((e) => e.st !== 'same') ? chip('same') : STATUSES.filter((s) => slideCounts[s] && s !== 'same').map((s) => chip(s, slideCounts[s])))}
          </span>
          <span className="grow" />
          {view === 'deck' && tb('funnel', 'Only slides that changed (C)', () => setOnly((o) => !o), only)}
          {view === 'slide' && tb('textdiff', 'Word diff inside text boxes (T)', () => setTextDiff((t) => !t), textDiff)}
          {tb('play', view === 'slide' ? (sel ? 'Play this change (A)' : 'Play the slide changing (A)') : 'Play the deck changing (A)', animate, false, !diff, 'Animate')}
        </div>
        <div className="dh-sub">
          <span className="dh-from" title="A">{vLabel(aTs)}</span>
          <Icon name="forward" size={12} />
          <span className="dh-to" title="B">{vLabel(bTs)}</span>
        </div>

        <div className="dh-body" ref={main}>
          {!diff && <div className="muted dh-none">{list?.length === 0 ? '' : 'Reading the versions…'}</div>}

          {diff && view === 'deck' && !grid && (
            <div className="dh-rows">
              {rows.map((d, i) => (
                <div key={d.id} className={`dh-row st-${d.st}`} onClick={() => { setRow(i); setSel(null); setView('slide') }} title={`${ST_LABEL[d.st]}${d.moved ? ' · moved' : ''}${d.what.length ? ` · ${d.what.join(', ')}` : ''}`}>
                  <div className="dh-cell" style={{ width: thumbW, height: thumbW * (H / W) }}>
                    {d.a && <div className={`dh-thumb st-${d.st === 'added' ? 'same' : d.st}`}><SlideView html={html(d, 'a', false)} css={A!.css} scale={thumbScale} /></div>}
                  </div>
                  <div className="dh-mid">
                    {chip(d.st)}
                    {d.moved && (
                      <span className="dh-move">
                        {(d.ai ?? 0) + 1} → {(d.bi ?? 0) + 1}
                      </span>
                    )}
                    <span className="dh-title">{(d.b ?? d.a)?.title}</span>
                  </div>
                  <div className="dh-cell" style={{ width: thumbW, height: thumbW * (H / W) }}>
                    {d.b && <div className={`dh-thumb st-${d.st === 'deleted' ? 'same' : d.st}${d.moved ? ' moved' : ''}`}><SlideView html={html(d, 'b', false)} css={B!.css} scale={thumbScale} /></div>}
                  </div>
                </div>
              ))}
              {!rows.length && <div className="muted dh-none">No changes between these two versions.</div>}
            </div>
          )}

          {diff && view === 'deck' && grid && (() => {
            const tw = Math.min(220, Math.max(120, Math.floor((mainW - 40) / 4)))
            const th = tw * (H / W)
            const gap = 16
            const cols = Math.max(1, Math.floor((mainW - 24 + gap) / (tw + gap)))
            const at = (i: number): { x: number; y: number } => ({ x: (i % cols) * (tw + gap), y: Math.floor(i / cols) * (th + gap + 18) })
            const n = Math.max(diff.rows.reduce((m, d) => Math.max(m, (d.bi ?? -1) + 1, (d.ai ?? -1) + 1), 0), 1)
            return (
              <div className="dh-grid" ref={gridEl} style={{ height: at(n - 1).y + th + 30 }}>
                {diff.rows.map((d) => {
                  const to = at(d.bi ?? d.ai ?? 0)
                  const from = at(d.ai ?? d.bi ?? 0)
                  return (
                    <div key={d.id} data-tile data-st={d.st} data-dx={from.x - to.x} data-dy={from.y - to.y} className={`dh-tile st-${d.st}`} style={{ left: to.x, top: to.y, width: tw }} onClick={() => { setRow(rows.indexOf(d)); setGrid(false); setView('slide') }}>
                      <div className="dh-thumb" style={{ height: th }}>
                        <SlideView html={html(d, d.b ? 'b' : 'a', false)} css={(d.b ? B : A)!.css} scale={tw / W} />
                      </div>
                      <div className="dh-tile-cap">
                        <span className={`dh-dotst st-${d.st}`} /> {d.bi !== null ? d.bi + 1 : '–'} {(d.b ?? d.a)?.title}
                      </div>
                    </div>
                  )
                })}
              </div>
            )
          })()}

          {diff && view === 'slide' && r && (
            <div className="dh-slide">
              <div className="dh-nav">
                {tb('back', 'Previous slide', () => { setRow((i) => Math.max(0, i - 1)); setSel(null) })}
                <span className="muted">{Math.min(row, rows.length - 1) + 1} / {rows.length}</span>
                {tb('forward', 'Next slide', () => { setRow((i) => Math.min(rows.length - 1, i + 1)); setSel(null) })}
                {tb('down', 'Next change (F7; Shift+F7 previous)', () => go(1, true))}
                {chip(r.st)}
                {r.moved && <span className="dh-move">{(r.ai ?? 0) + 1} → {(r.bi ?? 0) + 1}</span>}
                <strong className="dh-title">{(r.b ?? r.a)?.title}</strong>
                <span className="grow" />
                {r.st !== 'same' && (
                  <button className="btn sm" disabled={!canRevert} onClick={() => revertRow(r)} title={canRevert ? 'Put this slide back as it was in A (R; Ctrl+Z undoes it)' : 'Reverting needs B to be Now'}>
                    <Icon name="undo" size={13} /> {r.st === 'deleted' ? 'Bring back' : r.st === 'added' ? 'Remove' : 'Revert slide'}
                  </button>
                )}
              </div>
              <div className={`dh-pair${stacked ? ' stacked' : ''}`}>
                <div className="dh-side-col">
                  <div className="dh-col-h">A · {vLabel(aTs)}</div>
                  <div className={`dh-big${r.a ? '' : ' empty'}`} style={{ width: W * bigScale, height: H * bigScale }}>
                    {r.a && <SlideView key={`a-${r.id}-${textDiff}`} html={html(r, 'a', textDiff)} css={A!.css} scale={bigScale} />}
                    {r.a && marks(r, 'a', bigScale)}
                  </div>
                </div>
                <div className="dh-side-col">
                  <div className="dh-col-h">B · {vLabel(bTs)}</div>
                  <div className={`dh-big${r.b ? '' : ' empty'}`} style={{ width: W * bigScale, height: H * bigScale }}>
                    {r.b && <SlideView key={`b-${r.id}-${textDiff}`} html={html(r, 'b', textDiff)} css={B!.css} scale={bigScale} onRoot={(x) => (rightRoot.current = x)} />}
                    {r.b && marks(r, 'b', bigScale)}
                  </div>
                </div>
              </div>
              {r.what.length > 0 && <div className="dh-slide-what">Slide: {r.what.join(', ')} changed</div>}
              <div className="dh-changes">
                {r.els.filter((e) => e.st !== 'same').map((e) => (
                  <div key={e.id} className={`dh-change${sel === e.id ? ' on' : ''}`} onClick={() => { setSel(e.id); animateEls([e.id]) }}>
                    <span className={`dh-dotst st-${e.st}`} />
                    <span className="dh-change-label">{(e.b ?? e.a)?.label}</span>
                    <span className="muted dh-change-what">{describe(e)}</span>
                    <span className="grow" />
                    {tb('play', 'Play this change', () => { setSel(e.id); animateEls([e.id]) })}
                    {tb('undo', canRevert ? 'Revert this (as in A; Ctrl+Z undoes it)' : 'Reverting needs B to be Now', () => revertObj(r, e), false, !canRevert)}
                  </div>
                ))}
                {!r.els.some((e) => e.st !== 'same') && !r.what.length && <div className="muted dh-none">{r.st === 'moved' ? 'Only moved in the deck.' : 'No changes on this slide.'}</div>}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
