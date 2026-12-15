// D1.3 · The iPad reader's own icons (fewer words on screen): SVG markup on a 24 × 24 grid (wider where `w` says),
// stroked in the current colour. Plain data so the same set can be drawn in a mockup page.
export interface ReaderIcon {
  /** what it does (the button's label and tooltip) */
  label: string
  /** the viewBox width (24 unless wider) */
  w?: number
  svg: string
}

export const READER_ICONS = {
  maths: {
    label: 'Maths modes',
    w: 46,
    // a calculator, a pair of compasses (handle, hinge, a needle leg and a pencil leg) and π
    svg:
      '<rect x="2" y="3" width="11" height="18" rx="2"/><rect x="4.5" y="5.5" width="6" height="3.5" rx=".6"/>' +
      '<path d="M5 13h.01M7.5 13h.01M10 13h.01M5 16.5h.01M7.5 16.5h.01M10 16.5h.01" stroke-width="2.2"/>' +
      '<path d="M22 1.5v1.8"/><circle cx="22" cy="5" r="1.7"/><path d="M21.1 6.5L16.5 19.5M16.5 19.5l-.4 2.2M22.9 6.5l4.2 11.6"/>' +
      '<path d="M26.3 17.3l1.6-.6 1 3.4-1.6.6z" fill="currentColor" stroke-width="1"/>' +
      '<path d="M32.5 8.5h11M35.5 8.5v11.5M40.5 8.5v9.5q0 2 2 2"/>'
  },
  graph: { label: 'Graph', svg: '<circle cx="5" cy="18" r="2.2"/><circle cx="12" cy="5.5" r="2.2"/><circle cx="19" cy="16" r="2.2"/><path d="M6.1 16.1l4.8-8.6M13.2 7.4l4.7 6.8M7.2 17.7l9.6-1.4"/>' },
  lassoFree: { label: 'Freeform', svg: '<path d="M12 4c5 0 8 2.5 8 5.5S16.5 15 12 15 4 12.5 4 9.5 7 4 12 4zM8 14.5c-1 2-1 4 1 5.5" stroke-dasharray="3 2.5"/>' },
  lassoRect: { label: 'Rectangle', svg: '<rect x="4" y="5" width="16" height="13" rx="1.5" stroke-dasharray="3 2.5"/>' },
  // a chisel-tip highlighter, aslant: an outline like the other tools with its tip in the highlighter's colour (--hl);
  // in hand, its body too (--hl-body) and a grey window and neck (--hl-grey)
  highlighter: {
    label: 'Highlighter',
    svg:
      '<g transform="rotate(45 12 12)" stroke-width="1.5">' +
      '<rect x="7.6" y="0.8" width="8.8" height="12" rx="1.8" style="fill:var(--hl-body, none)"/>' +
      '<rect x="10.7" y="3.2" width="2.6" height="6.4" rx="1.1" style="fill:var(--hl-grey, none)"/>' +
      '<path d="M7.6 12.8l1.9 4.4h5l1.9-4.4z" style="fill:var(--hl-grey, none)"/>' +
      '<path d="M9.8 17.2v4l4.4-1.6v-2.4z" style="fill:var(--hl, none)"/>' +
      '</g>'
  },
  image: { label: 'Picture', svg: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M3.5 17.5l5-5 3.5 3.5 2.5-2.5 6 5.5"/>' },
  paste: { label: 'Paste', svg: '<rect x="5" y="4.5" width="14" height="16.5" rx="2"/><path d="M9 3h6v3.2H9zM9 11h6M9 14.5h6M9 18h3.5"/>' },
  cut: { label: 'Cut', svg: '<circle cx="6" cy="6.5" r="2.6"/><circle cx="6" cy="17.5" r="2.6"/><path d="M8.2 8L20 18.5M8.2 16L20 5.5"/>' },
  copy: { label: 'Copy', svg: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2"/><path d="M15.5 8.5V5.5a1.5 1.5 0 0 0-1.5-1.5H5.5A1.5 1.5 0 0 0 4 5.5V14a1.5 1.5 0 0 0 1.5 1.5h3"/>' },
  duplicate: { label: 'Duplicate', svg: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2"/><path d="M15.5 8.5V5.5a1.5 1.5 0 0 0-1.5-1.5H5.5A1.5 1.5 0 0 0 4 5.5V14a1.5 1.5 0 0 0 1.5 1.5h3M14.25 11.5v5.5M11.5 14.25h5.5"/>' },
  transform: { label: 'Transform', svg: '<path d="M7 5h10M7 19h10M5 7v10M19 7v10" stroke-dasharray="2.4 2"/><rect x="3" y="3" width="4" height="4" rx=".8"/><rect x="17" y="3" width="4" height="4" rx=".8"/><rect x="3" y="17" width="4" height="4" rx=".8"/><rect x="17" y="17" width="4" height="4" rx=".8"/>' },
  delete: { label: 'Delete', svg: '<path d="M4 7h16M9.5 3.5h5M6.2 7l.9 13h9.8l.9-13M10 11v5.5M14 11v5.5"/>' },
  tidy: { label: 'Tidy', svg: '<path d="M4 20L14.5 9.5M12.5 7.5l4 4"/><path d="M18 2.5v3.5M16.25 4.25h3.5M20.5 9v2.6M19.2 10.3h2.6M9.5 2.8v2.4M8.3 4h2.4" stroke-width="1.5"/>' },
  mirrorH: { label: 'Mirror left–right', svg: '<path d="M12 2.5v2.5M12 8v2.5M12 13.5V16M12 19v2.5" stroke-width="1.5"/><path d="M9 6.5L3 18h6zM15 6.5L21 18h-6z"/>' },
  mirrorV: { label: 'Mirror top–bottom', svg: '<path d="M2.5 12h2.5M8 12h2.5M13.5 12H16M19 12h2.5" stroke-width="1.5"/><path d="M6.5 9L18 3v6zM6.5 15L18 21v-6z"/>' },
  thick: { label: 'Scale line thickness too', svg: '<path d="M3 5.5h9" stroke-width="1.1"/><path d="M3 11h9" stroke-width="2.2"/><path d="M3 17.5h9" stroke-width="3.6"/><path d="M15 19l6-6M17 13h4v4"/>' },
  point: { label: 'Point', svg: '<circle cx="12" cy="12" r="4.2" fill="currentColor"/>' },
  edge: { label: 'Edge', svg: '<circle cx="6" cy="17.5" r="2.6" fill="currentColor"/><circle cx="18" cy="6.5" r="2.6" fill="currentColor"/><path d="M8 15.7l8-7.4"/>' },
  move: { label: 'Move', svg: '<path d="M12 3v18M3 12h18M9.5 5.5L12 3l2.5 2.5M9.5 18.5L12 21l2.5-2.5M5.5 9.5L3 12l2.5 2.5M18.5 9.5L21 12l-2.5 2.5"/>' },
  label: { label: 'Label', svg: '<path d="M3.5 4.5v7.3L13 21.3l7.8-7.8-9.5-9z"/><circle cx="8" cy="9" r="1.4"/>' },
  paint: { label: 'Paint', svg: '<path d="M12 3c3.6 4.6 6 7.8 6 11a6 6 0 0 1-12 0c0-3.2 2.4-6.4 6-11z"/>' },
  arrow: { label: 'Arrowheads on new edges', svg: '<path d="M4 12h15.5M14.5 7l5 5-5 5"/>' },
  reset: { label: 'Back to the default', svg: '<path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5M4.5 4v4.5H9"/>' },
  addPage: { label: 'Pages', svg: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M12 11v6M9 14h6"/>' },
  pageBefore: { label: 'Page before this one', svg: '<rect x="5" y="2.5" width="14" height="8" rx="1.2" stroke-dasharray="2.4 2"/><path d="M12 4.6v3.8M10.1 6.5h3.8"/><rect x="5" y="13.5" width="14" height="8" rx="1.2"/>' },
  pageAfter: { label: 'Page after this one', svg: '<rect x="5" y="2.5" width="14" height="8" rx="1.2"/><rect x="5" y="13.5" width="14" height="8" rx="1.2" stroke-dasharray="2.4 2"/><path d="M12 15.6v3.8M10.1 17.5h3.8"/>' },
  pageSplit: { label: 'Split this page: a strip of paper where you tap', svg: '<path d="M4 7V3h16v4M4 17v4h16v-4"/><path d="M12 7.5v9M9 10.5l3-3 3 3M9 13.5l3 3 3-3"/>' },
  paperBlank: { label: 'Blank', svg: '<rect x="5" y="3" width="14" height="18" rx="1.5"/>' },
  paperGrid: { label: 'Squared', svg: '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M5 8.5h14M5 13h14M5 17.5h14M9.7 3v18M14.3 3v18" stroke-width="1.1"/>' },
  paperLined: { label: 'Lined', svg: '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M8 8h8M8 11.5h8M8 15h8" stroke-width="1.3"/>' },
  resize: { label: 'Height', svg: '<path d="M12 4v16M8.5 7.5L12 4l3.5 3.5M8.5 16.5L12 20l3.5-3.5"/>' },
  selWhole: { label: 'Whole items only', svg: '<circle cx="12" cy="12" r="8.5" stroke-dasharray="3 2.5"/><path d="M8.5 13c1.5-3 2.5-3 3.5-1s2 2 3.5-1" stroke-width="2"/>' },
  selTouch: { label: 'Anything touched', svg: '<circle cx="10" cy="12" r="6.5" stroke-dasharray="3 2.5"/><path d="M7 13c2-3 4-3 6-1s4 2 8.5-2" stroke-width="2"/>' },
  laser: { label: 'Laser', svg: '<path d="M4.5 19.5l7-7"/><rect x="10.2" y="6.8" width="8" height="4.4" rx="1.2" transform="rotate(-45 14.2 9)"/><circle cx="20" cy="4" r="1.6" fill="currentColor"/><path d="M17.3 3.2l-1 -1M21.8 6.7l1 1" stroke-width="1.3"/>' },
  laserDot: { label: 'Laser dot', svg: '<circle cx="12" cy="12" r="6.5" stroke-opacity=".35"/><circle cx="12" cy="12" r="3" fill="currentColor"/>' },
  laserLine: { label: 'Laser line (fades)', svg: '<path d="M3.5 17c3-6 6 2 9-4s4.5-5 6-5" stroke-opacity=".45"/><circle cx="19.5" cy="8" r="2.6" fill="currentColor"/>' },
  rotate: { label: 'Turn', svg: '<path d="M19 12a7 7 0 1 1-2.2-5.1M19 4.5v4h-4"/>' }
} satisfies Record<string, ReaderIcon>

export type ReaderIconName = keyof typeof READER_ICONS
