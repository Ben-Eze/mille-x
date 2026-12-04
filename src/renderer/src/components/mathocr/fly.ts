// P5.7.1 · the panel shrinking into its chip in the note (and growing back out of it). A plain stand-in box flies
// between the two rectangles, so nothing gets squashed: the panel's picture fades out as it shrinks, the chip's
// "reading" shimmer fades in as it lands. The dimmed backdrop fades with it.
const reduced = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches

const box = (r: DOMRect): Keyframe => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` })

/** Fly from `from` to `to`. `into`: panel → chip (true) or chip → panel (false). Resolves when it has landed. */
export function fly(from: DOMRect, to: DOMRect, into: boolean, picture?: string): Promise<void> {
  const ms = reduced() ? 1 : into ? 480 : 380
  const ease = into ? 'cubic-bezier(.5,0,.15,1)' : 'cubic-bezier(.2,.75,.2,1)'

  const scrim = document.createElement('div')
  scrim.className = 'scrim ilx-ghost-scrim'
  const g = document.createElement('div')
  g.className = 'ilx-ghost'
  g.setAttribute('aria-hidden', 'true')
  if (picture) {
    const img = document.createElement('img')
    img.src = picture
    g.append(img)
    img.animate([{ opacity: into ? 1 : 0 }, { opacity: into ? 0 : 1 }], { duration: ms * (into ? 0.45 : 1), easing: 'ease-out', fill: 'both', delay: into ? 0 : 0 })
  }
  const bar = document.createElement('span')
  bar.className = 'ilx-ghost-bar'
  g.append(bar)
  document.body.append(scrim, g)

  scrim.animate([{ opacity: into ? 1 : 0 }, { opacity: into ? 0 : 1 }], { duration: ms * 0.8, easing: 'ease-out', fill: 'both' })
  bar.animate([{ opacity: into ? 0 : 1 }, { opacity: into ? 1 : 0 }], { duration: ms * 0.5, delay: into ? ms * 0.5 : 0, fill: 'both' })
  const a = g.animate(
    [
      { ...box(from), borderRadius: into ? '14px' : '7px', boxShadow: into ? '0 30px 80px rgba(0,0,0,.6)' : '0 2px 8px rgba(0,0,0,.3)' },
      { ...box(to), borderRadius: into ? '7px' : '14px', boxShadow: into ? '0 2px 8px rgba(0,0,0,.3)' : '0 30px 80px rgba(0,0,0,.6)' }
    ],
    { duration: ms, easing: ease, fill: 'both' }
  )
  return a.finished.then(
    () => {
      // A short cross-fade with what takes its place (chip or panel), rather than a hard cut.
      const out = g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reduced() ? 1 : 140, fill: 'both' })
      void out.finished.finally(() => g.remove())
      scrim.remove()
    },
    () => (g.remove(), scrim.remove())
  )
}

/** Where a chip goes when it has no note to sit in: the bottom-right corner (matches .ilx-float in base.css). */
export const cornerRect = (i = 0): DOMRect => new DOMRect(window.innerWidth - 16 - 260, window.innerHeight - 44 - 40 * i - 30, 260, 30)
