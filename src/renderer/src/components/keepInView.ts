// Floating things (bars, menus, popovers, pickers) stay inside what can be seen: the window, and any scrolling or
// clipping box that would cut them off (a note's scroller, a pane). Nothing changes while one fits; once it would draw
// (partly) outside, it's nudged back in with a CSS `translate` (its own layout and position untouched), and the nudge
// is dropped again as soon as it fits where it is. E.g. a table at the very top of a note: its bar would sit above the
// note's top edge, so it comes down into view. Rechecked when the page changes, on scrolling and on resizing.
// Mark anything else with data-keep-in-view.

const SEL = ['.popover', '.tb-bar', '.tb-menu', '.tb-picker', '.link-pop', '.hl-menu', '.tix-pop', '.r-menu', '.r-pagemenu', '[data-keep-in-view]'].join(',')
const GAP = 4
/** these stay over what they belong to (their parent), however they're nudged */
const STICK = '.tb-bar, [data-keep-in-view="owner"]'

interface Box {
  l: number
  t: number
  r: number
  b: number
}

/** What can be seen of `el`'s surroundings: the window, cut down by each box that clips it. An absolutely placed
 *  element escapes the overflow of the boxes between it and its containing block, so those don't count. */
function visibleBox(el: HTMLElement): Box {
  const box: Box = { l: 0, t: 0, r: window.innerWidth, b: window.innerHeight }
  let pos = getComputedStyle(el).position
  let cb: Element | null = pos === 'absolute' ? el.offsetParent : null
  for (let p = el.parentElement; p && pos !== 'fixed' && p !== document.documentElement; p = p.parentElement) {
    const s = getComputedStyle(p)
    const between = pos === 'absolute' && cb && p !== cb && cb.contains(p)
    if (!between && (s.overflowX !== 'visible' || s.overflowY !== 'visible')) {
      const r = p.getBoundingClientRect()
      const x = r.left + p.clientLeft
      const y = r.top + p.clientTop
      box.l = Math.max(box.l, x)
      box.t = Math.max(box.t, y)
      box.r = Math.min(box.r, x + p.clientWidth)
      box.b = Math.min(box.b, y + p.clientHeight)
    }
    if (p === cb) {
      pos = s.position
      cb = pos === 'absolute' ? p.offsetParent : null
    } else if (!between && s.position === 'fixed') break
  }
  return box
}

const shiftOf = (el: HTMLElement): [number, number] => {
  const m = /^(-?[\d.]+)px(?: (-?[\d.]+)px)?$/.exec(el.style.translate)
  return m ? [+m[1], +(m[2] ?? 0)] : [0, 0]
}

/** The nudge along one axis that brings [a, a + size] inside [lo, hi] (the start wins when it's too big). */
function nudge(a: number, size: number, lo: number, hi: number): number {
  if (a + size > hi - GAP) return Math.max(lo + GAP - a, hi - GAP - size - a)
  if (a < lo + GAP) return lo + GAP - a
  return 0
}

function fit(el: HTMLElement): void {
  const r = el.getBoundingClientRect()
  if (!r.width && !r.height) return // not shown
  const [sx, sy] = shiftOf(el)
  const x = r.left - sx // where it would be without the nudge
  const y = r.top - sy
  const box = visibleBox(el)
  let dx = 0
  let dy = 0
  // only while what it belongs to can be seen (a bar whose table is scrolled away goes with it)
  const owner = getComputedStyle(el).position === 'fixed' ? null : el.parentElement?.getBoundingClientRect()
  const ownerSeen = !owner || (owner.right > box.l && owner.left < box.r && owner.bottom > box.t && owner.top < box.b)
  if (box.r > box.l && box.b > box.t && ownerSeen) {
    dx = nudge(x, r.width, box.l, box.r)
    dy = nudge(y, r.height, box.t, box.b)
    // a bar over what it belongs to (a table's) never leaves it
    if (owner && el.matches(STICK)) {
      dx = Math.max(Math.min(dx, Math.max(0, owner.right - (x + r.width))), Math.min(0, owner.left - x))
      dy = Math.max(Math.min(dy, Math.max(0, owner.bottom - (y + r.height))), Math.min(0, owner.top - y))
    }
  }
  dx = Math.round(dx)
  dy = Math.round(dy)
  if (dx === Math.round(sx) && dy === Math.round(sy)) return
  el.style.translate = dx || dy ? `${dx}px ${dy}px` : ''
}

let queued = false
function check(): void {
  if (queued) return
  queued = true
  requestAnimationFrame(() => {
    queued = false
    for (const el of document.querySelectorAll<HTMLElement>(SEL)) fit(el)
  })
}

export function installKeepInView(): () => void {
  const mo = new MutationObserver(check)
  mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] })
  window.addEventListener('scroll', check, { capture: true, passive: true })
  window.addEventListener('resize', check)
  check()
  return () => {
    mo.disconnect()
    window.removeEventListener('scroll', check, true)
    window.removeEventListener('resize', check)
  }
}
