// Icons for the default interface, for the desktop app and the phone/iPad apps alike (no app state here; the
// Button labels setting lives in icons.tsx).
// (fewer words; Settings › Look › Button labels puts the words back). One drawing per
// name on a 24-unit grid, and for the panes a more detailed 48-unit one where there's room (adding a window, empty
// panes). Line icons in currentColor; the Claude and Overleaf marks keep their own colours.
// Design and review sheet: design/icons/review.html (https://claude.ai/artifact/LRMj8jRaHVFsARm9JKxK1p).
import type { CSSProperties, ReactNode } from 'react'

// Brand marks, as their makers draw them: Claude (from the Claude Code extension) and Overleaf (Simple Icons, CC0).
const CLAUDE = 'M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z'
const OVERLEAF = 'M22.3515.7484C19.1109-.5101 7.365-.982 7.3452 6.0266c-3.4272 2.194-5.6967 5.768-5.6967 9.598a8.373 8.373 0 0 0 13.1225 6.898 8.373 8.373 0 0 0-1.7668-14.7194c-.6062-.2339-1.9234-.6481-2.9753-.559-1.5007.9544-3.3308 2.9155-4.1949 4.8693 2.5894-3.082 7.5046-2.425 9.1937 1.2287 1.6892 3.6538-.9944 7.8237-5.0198 7.7998a5.4995 5.4995 0 0 1-4.1949-1.9328c-1.485-1.7483-1.8678-3.6444-1.5615-5.4975 1.057-6.4947 8.759-10.1894 14.486-11.6094-1.8677.989-5.2373 2.6134-7.5948 4.3837C18.015 9.1382 19.1308 3.345 22.3515.7484z'
const mark = (d: string, colour: string, x = 0, y = 0, k = 1): string => `<path d="${d}" fill="${colour}" stroke="none" transform="translate(${x} ${y}) scale(${k})"/>`

const P = (a: number, r: number): [number, number] => [Math.cos(a) * r, Math.sin(a) * r]
const f1 = (n: number): string => n.toFixed(1)
const gear = (c: number, n: number, ro: number, ri: number): string => {
  const st = (Math.PI * 2) / n
  let d = ''
  for (let i = 0; i < n; i++) {
    for (const [r, o] of [[ri, -0.27], [ro, -0.14], [ro, 0.14], [ri, 0.27]]) {
      const [x, y] = P(i * st + o * st * 2, r)
      d += (d ? 'L' : 'M') + f1(c + x) + ' ' + f1(c + y)
    }
  }
  return `<path d="${d}Z"/><circle cx="${c}" cy="${c}" r="${f1(ri * 0.42)}"/>`
}
/** Nodes [x, y, r] and edges; the edges stop at the circles, so nothing needs a background behind them. */
const graphSvg = (nodes: number[][], edges: number[][], filled = -1): string => {
  let d = ''
  for (const [a, b] of edges) {
    const [x1, y1, r1] = nodes[a]
    const [x2, y2, r2] = nodes[b]
    const len = Math.hypot(x2 - x1, y2 - y1)
    const ux = (x2 - x1) / len
    const uy = (y2 - y1) / len
    d += `M${f1(x1 + ux * (r1 + 0.5))} ${f1(y1 + uy * (r1 + 0.5))}L${f1(x2 - ux * (r2 + 0.5))} ${f1(y2 - uy * (r2 + 0.5))}`
  }
  return `<path d="${d}"/>` + nodes.map(([x, y, r], i) => `<circle cx="${x}" cy="${y}" r="${r}"${i === filled ? ' class="f"' : ''}/>`).join('')
}

const SMALL = {
  addmap: graphSvg([[7, 16, 2.4], [14.5, 7.5, 2.4]], [[0, 1]]) + '<path d="M18.5 14v7M15 17.5h7"/>',
  back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  book: '<path d="M12 7c-2.5-1.5-5.5-2-8.5-1.5v12.5c3-.5 6 0 8.5 1.5 2.5-1.5 5.5-2 8.5-1.5V5.5C17.5 5 14.5 5.5 12 7zM12 7v12.5"/>',
  bug: '<rect x="7" y="8" width="10" height="12.5" rx="5"/><path d="M12 9v11M9.5 5.5L10.6 8M14.5 5.5L13.4 8M7 13H3.5M20.5 13H17M7.3 17l-3 1.5M16.7 17l3 1.5M7.6 10L5 8.5M16.4 10L19 8.5"/>',
  captions: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 11h4M13 11h4M7 15h8"/>',
  capture: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M12 8.5v7M8.5 12h7"/>',
  chatplus: '<path d="M20 15a2 2 0 0 1-2 2H8l-4 3.5V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2z"/><path d="M12 7.5v6M9 10.5h6"/>',
  claude: mark(CLAUDE, '#D97757', 1.5, 1.5, 0.875),
  clip: '<path d="M20 11.5l-7.8 7.8a5 5 0 0 1-7.1-7.1l8.2-8.2a3.3 3.3 0 0 1 4.7 4.7l-8.1 8.1a1.7 1.7 0 0 1-2.4-2.4l7.4-7.4"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  code: '<path d="M8.5 7L3.5 12l5 5M15.5 7l5 5-5 5M13.5 5l-3 14"/>',
  computer: '<rect x="3" y="4" width="18" height="12.5" rx="2"/><path d="M9 20.5h6M12 16.5v4"/>',
  keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M8 14.2h8" stroke-width="2"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="1.5"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>',
  // SH.3 · copy and pin to the clipboard history: the copy sheets with a pushpin stuck in the front one's corner
  copypin: '<path d="M13 7V5.5A1.5 1.5 0 0 0 11.5 4h-6A1.5 1.5 0 0 0 4 5.5v8A1.5 1.5 0 0 0 5.5 15H7"/><path d="M13.6 7H8.5A1.5 1.5 0 0 0 7 8.5v10A1.5 1.5 0 0 0 8.5 20h8a1.5 1.5 0 0 0 1.5-1.5v-7.3"/><g transform="translate(15.2 10.8) rotate(45) scale(1.15)"><path d="M-1.6 -8.6h3.2M-1 -8.6v3l-1.6 1.85h5.2l-1.6 -1.85v-3M0 -3.75v3.75"/></g>',
  devices: '<rect x="2.5" y="4" width="12" height="16" rx="1.8"/><rect x="16" y="9" width="6" height="11" rx="1.4"/><path d="M7.5 17h2M18.3 17.4h1.4"/>',
  dot: '<circle class="f" cx="12" cy="12" r="6.5"/>',
  down: '<path d="M6 9.5l6 6 6-6"/>',
  easel: '<rect x="3" y="3.5" width="18" height="12" rx="1.5"/><path d="M8 21l2.5-5.5M16 21l-2.5-5.5M7 12l3-3 2.5 2 4-4"/>',
  eraser: '<path d="M8.5 20.5h12M4.8 15.2l9-9a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8l-8.7 8.8H8.6zM9.3 10.8l4.9 4.9"/>',
  export: '<path d="M12 15V3.5M7.5 8L12 3.5 16.5 8M5 13v5.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V13"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  /** hidden (Settings › Layout) */
  eyeOff: '<path d="M9.9 5.8A9.6 9.6 0 0 1 12 5.5C18 5.5 21.5 12 21.5 12a17 17 0 0 1-2.6 3.4M6.6 7.2C3.9 9 2.5 12 2.5 12S6 18.5 12 18.5c1.7 0 3.2-.5 4.5-1.2M9.9 9.9a3 3 0 0 0 4.2 4.2M3.5 3.5l17 17"/>',
  /** drag handle */
  grip: '<circle class="f" cx="9" cy="6.5" r="1.3"/><circle class="f" cx="15" cy="6.5" r="1.3"/><circle class="f" cx="9" cy="12" r="1.3"/><circle class="f" cx="15" cy="12" r="1.3"/><circle class="f" cx="9" cy="17.5" r="1.3"/><circle class="f" cx="15" cy="17.5" r="1.3"/>',
  feet: '<g class="f"><ellipse cx="7.6" cy="8.6" rx="2.4" ry="3.7" transform="rotate(-12 7.6 8.6)"/><ellipse cx="7" cy="15.6" rx="1.8" ry="2" /><ellipse cx="16.6" cy="5.6" rx="2.4" ry="3.7" transform="rotate(12 16.6 5.6)"/><ellipse cx="17.2" cy="12.6" rx="1.8" ry="2"/><ellipse cx="9" cy="21" rx="0" ry="0"/></g>',
  fold: '<path d="M7 3.5l5 5 5-5M7 20.5l5-5 5 5M4 12h16"/>',
  forward: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  // P5.1 · the notes list: a new folder, and Sort by (arrows up and down beside lines of falling length)
  newfolder: '<path d="M3.5 18.5V6A1.5 1.5 0 0 1 5 4.5h4l2 2.5h7.5A1.5 1.5 0 0 1 20 8.5v10a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z"/><path d="M12 10.5v6M9 13.5h6"/>',
  // P5.16 · add a file to Notes (a page with a plus), and a picture
  addfile: '<path d="M11.5 20.5H6.5A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5H13l5 5V12"/><path d="M13 3.5v5h5M17.5 15v6M14.5 18h6"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="9.5" r="1.6"/><path d="M3.5 17l5-4.5 4 3.5 3-2.5 5 4"/>',
  // P5.8 · a caption: a picture with a line of text under it
  caption: '<rect x="4" y="3.5" width="16" height="11" rx="1.5"/><path d="M4 12l4-3.5 3.5 3 2.5-2 6 4.5"/><path d="M7 18h10M9 21h6"/>',
  sort: '<path d="M7 4.5v15M4 16.5l3 3 3-3M13 6.5h7.5M13 11h5.5M13 15.5h3.5"/>',
  folder: '<path d="M3.5 18.5V6A1.5 1.5 0 0 1 5 4.5h4l2 2.5h7.5A1.5 1.5 0 0 1 20 8.5V10"/><path d="M3.5 18.5L6.5 11h15l-3 7.5z"/>',
  follow: '<path d="M10 6h10M10 12h10M10 18h10"/><path class="f" d="M3.5 8.5l4.5 3.5-4.5 3.5z"/>',
  funnel: '<path d="M4 5h16l-6 7.5V19l-4 1.5v-8z"/>',
  gear: gear(12, 8, 9, 6.6),
  graph: graphSvg([[6, 7, 2.2], [17.5, 5.5, 2.2], [12, 17.5, 2.2], [19, 16, 1.6]], [[0, 1], [0, 2], [1, 2], [1, 3], [2, 3]]),
  imgsum: '<rect x="2.5" y="5" width="11" height="10" rx="1.5"/><path d="M2.5 13.5l3.5-3 3 2.5 4.5-4"/><path d="M21.5 9.5H16l3 3.5-3 3.5h5.5"/>',
  /** O9: to a ticket (a board with an arrow going into it) */
  toTicket: '<rect x="10" y="4.5" width="11" height="15" rx="1.8"/><path d="M15.5 4.5v15"/><path d="M12.3 8.5h1.2M17.6 8.5h1.2M17.6 11.5h1.2" stroke-width="2.2"/><path d="M2.5 12h9M8.5 8.8l3.2 3.2-3.2 3.2"/>',
  kanban: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M15 4v16"/><path d="M5.2 8h1.6M5.2 11h1.6M11.2 8h1.6M17.2 8h1.6M17.2 11h1.6M17.2 14h1.6" stroke-width="2.4"/>',
  layout: '<rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/><path d="M11 4.5v15M11 12h9.5"/>',
  list: '<path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle class="f" cx="4.8" cy="6.5" r="1.3"/><circle class="f" cx="4.8" cy="12" r="1.3"/><circle class="f" cx="4.8" cy="17.5" r="1.3"/>',
  marker: '<path d="M14.5 4.5l5 5-8 8H6.5v-5zM4 20.5h9"/>',
  more: '<circle class="f" cx="5.5" cy="12" r="1.6"/><circle class="f" cx="12" cy="12" r="1.6"/><circle class="f" cx="18.5" cy="12" r="1.6"/>',
  newnote: '<path d="M13 3.5H6.5A1.5 1.5 0 0 0 5 5v14a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-9M8.5 13h6M8.5 16.5h4"/><path d="M18 2.5v6M15 5.5h6"/>',
  notepad: '<path d="M14.5 4H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-7M8 10h4M8 14h4M8 17.5h7"/><path d="M18.5 3.5l2 2L13 13l-2.6.6.6-2.6z"/>',
  outline: '<path d="M4 6h16M8 10.5h12M8 15h12M4 19.5h16"/>',
  overleaf: mark(OVERLEAF, '#47A141', 1.5, 1.5, 0.875),
  page: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 15h6M9 18h3.5"/>',
  pencil: '<path d="M15.5 4.5l4 4L9 19H5v-4zM13 7l4 4"/>',
  pin: '<path d="M9 3.5h6M10 3.5v6l-3 3.5h10l-3-3.5v-6M12 13v7.5"/>',
  play: '<path class="f" d="M7 4.5v15l12.5-7.5z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  quote: '<path class="f" d="M4 11.5C4 8 6 6 9 5.5v2C7.3 8 6.5 9 6.4 10.5H9V17H4zM13 11.5C13 8 15 6 18 5.5v2c-1.7.5-2.5 1.5-2.6 3H18V17h-5z"/>',
  reload: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v4.5H15"/>',
  review: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5.5 5.5M8 10.6l2 2 3.4-4"/>',
  save: '<path d="M5 3.5h11l3.5 3.5v12a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5z"/><path d="M8 3.5V8h7V3.5M7.5 20.5v-6h9v6"/>',
  scissors: '<circle cx="6" cy="6.5" r="2.5"/><circle cx="6" cy="17.5" r="2.5"/><path d="M8.2 7.8L20 17M8.2 16.2L20 7"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5.5 5.5"/>',
  send: '<path d="M14 4h6v6M20 4l-9 9M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
  shelf: '<path d="M2.5 20.5h19"/><rect x="4.5" y="6" width="3.2" height="14.5" rx=".6"/><rect x="8.7" y="4" width="3.2" height="16.5" rx=".6"/><path d="M13.6 8.3l3-.8 3.3 12.5-3 .8z"/>',
  signout: '<path d="M10 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H10"/><path d="M15 8l4 4-4 4M19 12H9.5"/>',
  spring: '<path d="M12 2.5v3l-4.5 1.6 9 2.1-9 2.1 9 2.1-9 2.1 9 2.1L12 18.5v3"/><path d="M8.5 21.5h7" opacity=".7"/>',
  // D1.7 · show the same place on the other device: desktop top left, iPad bottom right, the arrow says which way
  toipad: '<rect x="2.5" y="3" width="11" height="7.5" rx="1.2"/><path d="M8 10.5V13M6 13h4"/><rect x="13.5" y="11" width="8" height="10.5" rx="1.4"/><path d="M16.8 19.2h1.4"/><path d="M4.5 15.5V17a2.5 2.5 0 0 0 2.5 2.5h4"/><path d="M9.5 17.5l2 2-2 2"/>',
  tolaptop: '<rect x="2.5" y="3" width="11" height="7.5" rx="1.2"/><path d="M8 10.5V13M6 13h4"/><rect x="13.5" y="11" width="8" height="10.5" rx="1.4"/><path d="M16.8 19.2h1.4"/><path d="M17.5 9V7.5A2.5 2.5 0 0 0 15 5h-.5"/><path d="M16.5 3l-2 2 2 2"/>',
  sidepanel: '<rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/><path d="M14.5 4.5v15M16.8 8.5h1.6M16.8 11.5h1.6"/>',
  status: '<circle cx="12" cy="12" r="8"/><path class="f" d="M12 4a8 8 0 0 1 0 16z"/>',
  sumblk: '<rect x="3" y="3.5" width="18" height="17" rx="2"/><path d="M15.5 7.5h-7l4 4.5-4 4.5h7"/>',
  sumin: '<path d="M2.5 12h3M18.5 12h3"/><path d="M15.5 6.5h-7l4 5.5-4 5.5h7"/>',
  sync: '<path d="M19.5 10.5a7.8 7.8 0 0 0-14.2-3.3M4 4v4h4M4.5 13.5a7.8 7.8 0 0 0 14.2 3.3M20 20v-4h-4"/>',
  tasks: '<rect x="3.5" y="4.5" width="5.5" height="5.5" rx="1.2"/><path d="M4.9 7.3l1.2 1.2 2-2.3M12 7.2h8.5M12 17h8.5"/><rect x="3.5" y="14.2" width="5.5" height="5.5" rx="1.2"/>',
  toclaude: '<path d="M2 12h8M7 8.5l3.5 3.5L7 15.5"/>' + mark(CLAUDE, '#D97757', 12.5, 6.5, 0.46),
  up: '<path d="M6 14.5l6-6 6 6"/>',
  tray: '<path d="M3 13.5l2.5-8h13l2.5 8v5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/><path d="M3 13.5h5l1.5 2.5h5l1.5-2.5h5"/>',
  tree: '<path d="M6 3.5v14A1.5 1.5 0 0 0 7.5 19H11M6 9.5h5"/><rect x="11" y="7" width="9" height="5" rx="1.2"/><rect x="11" y="16.5" width="9" height="5" rx="1.2"/>',
  // P12 · the calendar, its history ribbon, and the event types (shared/calendar.ts EVENT_TYPES)
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path class="f" d="M7 13h3v2.6H7z"/>',
  ribbon: '<rect x="3" y="5" width="4" height="4" rx="1"/><rect x="10" y="5" width="4" height="4" rx="1" class="f"/><rect x="17" y="5" width="4" height="4" rx="1"/><rect x="3" y="11" width="4" height="4" rx="1" class="f"/><rect x="10" y="11" width="4" height="4" rx="1"/><rect x="17" y="11" width="4" height="4" rx="1" class="f"/><rect x="3" y="17" width="4" height="4" rx="1"/><rect x="10" y="17" width="4" height="4" rx="1" class="f"/>',
  people: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19.5c.5-3.4 3-5.3 6-5.3s5.5 1.9 6 5.3"/><circle cx="16.8" cy="9.3" r="2.5"/><path d="M16.5 14.3c2.4.2 4 1.8 4.5 4.6"/>',
  phone: '<path d="M6.5 3.5h3l1.5 4.5-2.2 1.4a11 11 0 0 0 5.8 5.8l1.4-2.2 4.5 1.5v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.5 5.7a2 2 0 0 1 2-2.2z"/>',
  glass: '<path d="M6 3.5h12l-1 6a5 5 0 0 1-10 0zM12 14.5v6M8 20.5h8M6.6 7.5h10.8"/>',
  flag: '<path d="M5.5 21V3.8M5.5 4.5c4-2 7 2 13 0v9c-6 2-9-2-13 0"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>',
  cap: '<path d="M2.5 9.5L12 5l9.5 4.5L12 14z"/><path d="M6.5 11.5v4.3c1.5 1.4 3.4 2.2 5.5 2.2s4-.8 5.5-2.2v-4.3M21.5 9.5v5"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.8"/><circle class="f" cx="12" cy="12" r="1.5"/>',
  plane: '<path d="M10.5 13.5l-7-2.5 1.2-1.6 7.3.6 4.2-5.2a1.7 1.7 0 0 1 2.6 2.2l-4.2 5.2 1.5 7.1-1.7 1-2.8-6.7-3.4 3.8.3 2.4-1.3 1-1.4-3.3-3.2-1.6 1-1.2 2.4.4z"/>',
  clipboard: '<rect x="5" y="4.5" width="14" height="16.5" rx="2"/><path d="M9 4.5V3h6v1.5M8.5 10.5l1.5 1.5 2.5-3M14.5 11h2M8.5 16l1.5 1.5 2.5-3M14.5 16.5h2"/>',
  heart: '<path d="M12 20s-8-4.6-8-10.4A4.4 4.4 0 0 1 12 7a4.4 4.4 0 0 1 8 2.6C20 15.4 12 20 12 20z"/>',
  cake: '<path d="M4 21h16M5 21v-7.5a1.5 1.5 0 0 1 1.5-1.5h11a1.5 1.5 0 0 1 1.5 1.5V21M5 16.5c1.4 1 2.8 1 4.2 0s2.8-1 4.2 0 2.8 1 4.2 0 1.4-.6 1.4-.6M12 12V8.5M12 6.5c-1-1-.8-2.3 0-3.5.8 1.2 1 2.5 0 3.5z"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0"/>',
  sport: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.6l3.4 2.5-1.3 4H9.9l-1.3-4z"/><path d="M12 3.5v4.1M15.4 10.1l4.1-1.3M14.1 14.1l2.5 3.5M9.9 14.1l-2.5 3.5M8.6 10.1L4.5 8.8"/>',
  exam: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path d="M8.6 12.2l1.4 1.4 2.6-2.8M14.2 12.6h2.3M8.6 17.4h7.9"/>',
  music: '<path d="M9 18V5.6l11-2.1V16M9 9.6l11-2.1"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  art: '<path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.4 0 2-.9 2-1.8 0-1.3-1.1-1.7-1.1-2.9 0-1 .8-1.8 1.9-1.8h2.4a3.3 3.3 0 0 0 3.3-3.4C20.5 6.9 16.7 3.5 12 3.5z"/><circle class="f" cx="7.8" cy="11.2" r="1.2"/><circle class="f" cx="10" cy="7.4" r="1.2"/><circle class="f" cx="14.6" cy="7.5" r="1.2"/>',
  bin: '<path d="M4 7h16M9.5 3.5h5M6.2 7l.9 13h9.8l.9-13M10 11v5.5M14 11v5.5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  link: '<path d="M10 14a4.2 4.2 0 0 0 6 0l3.2-3.2a4.2 4.2 0 0 0-6-6L11.6 6.4"/><path d="M14 10a4.2 4.2 0 0 0-6 0l-3.2 3.2a4.2 4.2 0 0 0 6 6l1.6-1.6"/>',
  unlink: '<path d="M14.5 15.5l-2 2a4.2 4.2 0 0 1-6-6l2-2M9.5 8.5l2-2a4.2 4.2 0 0 1 6 6l-2 2M4 4l16 16"/>',
  bold: '<path d="M7 4.5h6a3.6 3.6 0 0 1 0 7.2H7zM7 11.7h7a3.9 3.9 0 0 1 0 7.8H7z" stroke-width="2.3"/>',
  italic: '<path d="M10.5 4.5h7M6.5 19.5h7M14 4.5l-4 15"/>',
  heading: '<path d="M5.5 4.5v15M15.5 4.5v15M5.5 12h10"/><path d="M18.5 13.5l2-1.5v7.5" stroke-width="1.5"/>',
  // P5.15 · a table, and a column's alignment (lines of text flush left / centred / flush right)
  table: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M3.5 14.5h17M10 9.5v10"/>',
  // P10.5 deck editor: align (edges, as Figma), distribute, order, group, lock, undo / redo, text box, warning, slide
  alL: '<path d="M4 3.5v17"/><rect x="7" y="6" width="12" height="4.5" rx="1"/><rect x="7" y="13.5" width="7.5" height="4.5" rx="1"/>',
  alC: '<path d="M12 3.5v2.5M12 10.5v3M12 18v2.5"/><rect x="5" y="6" width="14" height="4.5" rx="1"/><rect x="7.5" y="13.5" width="9" height="4.5" rx="1"/>',
  alR: '<path d="M20 3.5v17"/><rect x="5" y="6" width="12" height="4.5" rx="1"/><rect x="9.5" y="13.5" width="7.5" height="4.5" rx="1"/>',
  alT: '<path d="M3.5 4h17"/><rect x="6" y="7" width="4.5" height="12" rx="1"/><rect x="13.5" y="7" width="4.5" height="7.5" rx="1"/>',
  alM: '<path d="M3.5 12h2.5M10.5 12h3M18 12h2.5"/><rect x="6" y="5" width="4.5" height="14" rx="1"/><rect x="13.5" y="7.5" width="4.5" height="9" rx="1"/>',
  alB: '<path d="M3.5 20h17"/><rect x="6" y="5" width="4.5" height="12" rx="1"/><rect x="13.5" y="9.5" width="4.5" height="7.5" rx="1"/>',
  distH: '<path d="M3.5 4v16M20.5 4v16"/><rect x="9.5" y="7" width="5" height="10" rx="1"/>',
  distV: '<path d="M4 3.5h16M4 20.5h16"/><rect x="7" y="9.5" width="10" height="5" rx="1"/>',
  front: '<rect x="5" y="10" width="14" height="10.5" rx="1.5"/><path d="M12 14.5V3.5M8 7.5l4-4 4 4"/>',
  backward: '<rect x="5" y="3.5" width="14" height="10.5" rx="1.5"/><path d="M12 9.5v11M8 16.5l4 4 4-4"/>',
  group: '<rect x="3.5" y="3.5" width="17" height="17" rx="2" stroke-dasharray="3 2.6"/><rect x="7" y="7" width="5.5" height="5.5" rx="1"/><rect x="11.5" y="11.5" width="5.5" height="5.5" rx="1"/>',
  ungroup: '<rect x="4" y="4" width="7" height="7" rx="1.2"/><rect x="13" y="13" width="7" height="7" rx="1.2"/><path d="M14.5 5h4.5v4.5M5 14.5V19h4.5" opacity=".7"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
  unlock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 7.6-1.7"/>',
  undo: '<path d="M9 14L4.5 9.5 9 5"/><path d="M4.5 9.5H14a5.5 5.5 0 0 1 0 11h-3"/>',
  redo: '<path d="M15 14l4.5-4.5L15 5"/><path d="M19.5 9.5H10a5.5 5.5 0 0 0 0 11h3"/>',
  textbox: '<path d="M5.5 7V4.5h13V7M12 4.5v15M9 19.5h6"/>',
  warn: '<path d="M12 3.8L21.2 19.5H2.8z"/><path d="M12 9.5v4.5M12 16.8v.2"/>',
  slide: '<rect x="3" y="4.5" width="18" height="12.5" rx="1.5"/><path d="M12 17v3M8.5 20.5h7"/>',
  alignl: '<path d="M4.5 6h15M4.5 10h9M4.5 14h15M4.5 18h9"/>',
  alignc: '<path d="M4.5 6h15M7.5 10h9M4.5 14h15M7.5 18h9"/>',
  alignr: '<path d="M4.5 6h15M10.5 10h9M4.5 14h15M10.5 18h9"/>',
  alignj: '<path d="M4.5 6h15M4.5 10h15M4.5 14h15M4.5 18h9"/>',
  vtop: '<path d="M4 4.5h16M8 9h8M8 12.5h8"/>',
  vmid: '<path d="M4 4.5h16M4 19.5h16" opacity=".45"/><path d="M8 10.25h8M8 13.75h8"/>',
  vbot: '<path d="M4 19.5h16M8 11.5h8M8 15h8"/>',
  lineh: '<path d="M10.5 6.5h9.5M10.5 12h9.5M10.5 17.5h9.5M5.5 5v14M3.5 7l2-2 2 2M3.5 17l2 2 2-2"/>',
  fit: '<path d="M4.5 8V4.5H8M16 4.5h3.5V8M19.5 16v3.5H16M8 19.5H4.5V16"/><path d="M8.5 10h7M8.5 13.5h5"/>',
  font: '<path d="M3.5 18.5l5-13 5 13M5.3 14h6.4M15.5 12.2c.8-1.2 4-1.4 4 .8v5.5M19.5 15.2c-1.4-.6-4.3-.5-4.3 1.6 0 2 3.2 1.9 4.3.2"/>',
  shapes: '<rect x="3.5" y="10" width="10" height="10" rx="1"/><circle cx="15.5" cy="8.5" r="5"/>',
  srect: '<rect x="3.5" y="6" width="17" height="12" rx=".5"/>',
  sround: '<rect x="3.5" y="6" width="17" height="12" rx="3.5"/>',
  sellipse: '<ellipse cx="12" cy="12" rx="8.5" ry="6.5"/>',
  stri: '<path d="M12 4.5l8.5 15h-17z"/>',
  scallout: '<path d="M5.5 4.5h13A1.5 1.5 0 0 1 20 6v7.5a1.5 1.5 0 0 1-1.5 1.5H10.5l-4 4.5V15h-1A1.5 1.5 0 0 1 4 13.5V6a1.5 1.5 0 0 1 1.5-1.5z"/>',
  sline: '<path d="M5 19L19 5"/>',
  sarrow: '<path d="M5 19L19 5M11 5h8v8"/>',
  fill: '<path d="M4.5 11.5l6.5-6.5 7 7-6.5 6.5z"/><path d="M4.5 11.5h13.5M8 8.5L5 5.5"/><path d="M20 15.5s1.5 1.9 1.5 3a1.5 1.5 0 0 1-3 0c0-1.1 1.5-3 1.5-3z"/>',
  stroke: '<path d="M14.5 4l3.5 3.5-8.5 8.5H6v-3.5z"/><path d="M3.5 20h17" stroke-width="2.6"/>',
  heads: '<path d="M3.5 12h14"/><path d="M14 7.5l5 4.5-5 4.5z"/>',
  elbow: '<path d="M5 6.5h7v11h7"/><circle cx="5" cy="6.5" r="1.4"/><circle cx="19" cy="17.5" r="1.4"/>',
  crop: '<path d="M7 3v14h14M3 7h14v14"/>',
  corners: '<path d="M5 20v-8.5A6.5 6.5 0 0 1 11.5 5H20"/>',
  border: '<rect x="4" y="4" width="16" height="16" rx="1"/><rect x="7.5" y="7.5" width="9" height="9" rx=".5"/>',
  shadow: '<rect x="4" y="4" width="12" height="12" rx="1"/><path d="M19.5 8v11.5H8"/>',
  replace: '<path d="M4 8.5h12.5M13 5l3.5 3.5L13 12M20 15.5H7.5M11 12l-3.5 3.5L11 19"/>',
  commit: '<circle cx="12" cy="12" r="3.6"/><path d="M3 12h5.4M15.6 12H21"/>',
  slides: '<rect x="3.5" y="4.5" width="7.5" height="6" rx="1"/><rect x="13" y="4.5" width="7.5" height="6" rx="1"/><rect x="3.5" y="13.5" width="7.5" height="6" rx="1"/><rect x="13" y="13.5" width="7.5" height="6" rx="1"/>',
  source: '<path d="M14 4h6v6M20 4l-8.5 8.5"/><path d="M11 5H6.5A1.5 1.5 0 0 0 5 6.5v11A1.5 1.5 0 0 0 6.5 19h11a1.5 1.5 0 0 0 1.5-1.5V13"/>',
  textdiff: '<path d="M4 7h7M4 12h5M4 17h8"/><path d="M15 9.5h5M17.5 7v5M15 17h5"/>',
  headrow: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path class="f" d="M3.5 6.5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v3h-17z"/><path d="M3.5 14.5h17M10 9.5v10"/>',
  headcol: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path class="f" d="M5.5 4.5h4.5v15h-4.5a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2z"/><path d="M3.5 9.5h17M3.5 14.5h17"/>',
  tgrid: '<rect x="3.5" y="4.5" width="17" height="15" rx="1"/><path d="M3.5 9.5h17M3.5 14.5h17M9.5 4.5v15M15 4.5v15"/>',
  tpaper: '<path d="M3.5 5h17M3.5 9.5h17M3.5 19h17" stroke-width="1.6"/><path d="M5 12.5h4M11 12.5h3M16 12.5h3M5 16h4M11 16h3M16 16h3" opacity=".55"/>',
  tplain: '<path d="M3.5 9.5h17"/><path d="M5 6h4M11 6h3M16 6h3M5 13h4M11 13h3M16 13h3M5 17h4M11 17h3M16 17h3" opacity=".55"/>',
  medal: '<circle cx="12" cy="14.5" r="5"/><path d="M8.5 3.5l2.5 6.2M15.5 3.5L13 9.7M10.8 13.2l1.2-.9v4.5"/>',
  sigma: '<path d="M17.5 5.5h-11l6 6.5-6 6.5h11"/>',
  hourglass: '<path d="M7 3.5h10M7 20.5h10M8 3.5c0 4.5 4 5.5 4 8.5s-4 4-4 8.5M16 3.5c0 4.5-4 5.5-4 8.5s4 4 4 8.5"/>',
  bulb: '<path d="M9.5 18h5M10.5 21h3M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.4 1.1 2.2h5c0-.8.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/>',
  // P10.5.11 / P10.5.15: theme, snapshot, speaker notes, section
  palette: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.3-1.2-1.5-1.2-2.6 0-.9.7-1.5 1.6-1.5h2.3a4 4 0 0 0 4-4C20.5 6.9 16.7 3.5 12 3.5z"/><circle class="f" cx="7.8" cy="11" r="1.2"/><circle class="f" cx="10.5" cy="7.3" r="1.2"/><circle class="f" cx="15" cy="7.6" r="1.2"/>',
  snap: '<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2.2L9.3 5h5.4l1.6 2h2.2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="12.8" r="3.2"/>',
  spknotes: '<rect x="3.5" y="3.5" width="17" height="10" rx="1.5"/><path d="M4 17h16M4 20.5h10"/>',
  section: '<path d="M3.5 7h4M16.5 7h4M3.5 17h17"/><path class="f" d="M9 5h6v4H9z"/><path d="M3.5 12h17" opacity=".5"/>',
} satisfies Record<string, string>

export type IconName = keyof typeof SMALL

const LARGE: Partial<Record<IconName, string>> = {
  bug: '<rect x="15" y="16" width="18" height="24" rx="9"/><path d="M24 18v21M19.5 10.5l2 4.5M28.5 10.5l-2 4.5M15 26H8M40 26h-7M15.5 33.5l-6 3M32.5 33.5l6 3M16 20l-5-3M32 20l5-3"/><circle class="f" cx="20" cy="25" r="1.3"/><circle class="f" cx="28" cy="31" r="1.3"/>',
  claude: mark(CLAUDE, '#D97757', 4, 4, 1.667),
  code: '<rect x="4" y="7" width="40" height="34" rx="3"/><path d="M4 13h40M12 13v28"/><path d="M7.5 19h2M7.5 24h2M7.5 29h2M7.5 34h2" opacity=".5"/><path d="M16 19h10" stroke="#B59CFF"/><path d="M19 24h14" stroke="#7FB8FF"/><path d="M19 29h8M30 29h6" stroke="#5FD39A"/><path d="M16 34h5" stroke="#B59CFF"/>',
  computer: '<rect x="4" y="6" width="40" height="28" rx="3"/><path d="M4 12.5h40"/><circle class="f" cx="8.5" cy="9.3" r="1"/><circle class="f" cx="12" cy="9.3" r="1"/><circle class="f" cx="15.5" cy="9.3" r="1"/><rect x="19" y="7.8" width="20" height="3" rx="1.5" opacity=".6"/><path d="M9 18h17M9 22.5h20M9 27h12" opacity=".75"/><rect x="31" y="17" width="8" height="11" rx="1" class="t f"/><path d="M24 34v6M16 41h16"/>',
  easel: '<rect x="4" y="5" width="40" height="27" rx="2.5"/><path d="M10 11h15" opacity=".8"/><rect x="11" y="21" width="5" height="7" class="t f"/><rect x="19" y="16" width="5" height="12" class="t f"/><rect x="27" y="18.5" width="5" height="9.5" class="t f"/><path d="M10 28h26" opacity=".6"/><path d="M15 44l4-12M33 44l-4-12M24 32v5"/>',
  graph: graphSvg([[10, 14, 3.6], [30, 8, 3], [38, 23, 4.2], [22, 27, 3.2], [11, 37, 3], [31, 39, 3.2], [43, 40, 2.4]], [[0, 1], [0, 3], [1, 2], [1, 3], [2, 3], [3, 4], [3, 5], [2, 5], [5, 6], [2, 6]], 2),
  kanban: '<rect x="4" y="6" width="40" height="36" rx="3"/><path d="M17.3 6v36M30.7 6v36"/><path d="M8 11h6M21 11h6M34.5 11h6" opacity=".6"/><rect x="7.5" y="15" width="7" height="6" rx="1.2" class="t f"/><rect x="7.5" y="24" width="7" height="6" rx="1.2" class="t f"/><rect x="20.8" y="15" width="7" height="6" rx="1.2" class="t f"/><rect x="34.2" y="15" width="7" height="6" rx="1.2" class="t f"/><rect x="34.2" y="24" width="7" height="6" rx="1.2" class="t f"/><rect x="34.2" y="33" width="7" height="6" rx="1.2" class="t f"/>',
  notepad: '<rect x="8" y="8" width="27" height="35" rx="3"/><path d="M14 5v6M20 5v6M26 5v6M14 18h15M14 23h11" /><path d="M20 29h-6l4 4.2-4 4.3h6" opacity=".85"/><path d="M42 11l3 3-14 14.5-4.3 1.2 1.2-4.3z"/><path d="M39 14l3 3"/>',
  overleaf: '<path d="M4 4h16l6 6v32H4z"/><path d="M20 4v6h6M8 15h12M8 19.5h14M8 24h8" opacity=".8"/><path d="M9 31h5M11.5 28.5v5M16 31h4" opacity=".6"/>' + mark(OVERLEAF, '#47A141', 27, 26, 0.85),
  page: '<path d="M24 12c-5-3-12-3.5-18-2v27c6-1.5 13-1 18 2 5-3 12-3.5 18-2V10c-6-1.5-13-1-18 2zM24 12v27"/><rect x="27" y="19.4" width="12.5" height="3.6" rx=".8" class="t f" fill="#F2A541" style="fill:#F2A541;opacity:.7"/><path d="M10 17h10M10 21h10M10 25h10M10 29h7M28 17h10M28 25h10M28 29h7" opacity=".75"/>',
  shelf: '<path d="M4 23h40M4 43h40"/><rect x="7" y="10" width="5" height="13" rx=".8"/><rect x="13" y="7" width="4.5" height="16" rx=".8"/><path d="M13 11h4.5M13 19h4.5" opacity=".7"/><rect x="18.5" y="11.5" width="6" height="11.5" rx=".8" class="t f"/><rect x="18.5" y="11.5" width="6" height="11.5" rx=".8"/><path d="M26.5 12.8l3.6-1.5 5.3 12.5-3.6 1.5z"/><rect x="37" y="9" width="4.5" height="14" rx=".8"/><rect x="7" y="28" width="6" height="15" rx=".8"/><rect x="14" y="26" width="4.5" height="17" rx=".8"/><path d="M14 30h4.5" opacity=".7"/><rect x="19.5" y="30" width="5" height="13" rx=".8"/><rect x="28" y="38.5" width="13" height="4.5" rx=".8"/><rect x="29.5" y="34" width="10" height="4.5" rx=".8" class="t f"/><rect x="29.5" y="34" width="10" height="4.5" rx=".8"/>',
}

/** An icon. `large` uses the detailed 48-unit drawing where there is one (pane icons). */
export function Icon({ name, size = 16, large = false, style, className }: { name: IconName; size?: number; large?: boolean; style?: CSSProperties; className?: string }): ReactNode {
  const lg = large ? LARGE[name] : undefined
  return (
    <svg
      className={`ic-svg${className ? ` ${className}` : ''}`}
      viewBox={lg ? '0 0 48 48' : '0 0 24 24'}
      width={size}
      height={size}
      strokeWidth={lg ? 2 : size >= 28 ? 1.4 : 1.7}
      aria-hidden="true"
      style={style}
      dangerouslySetInnerHTML={{ __html: lg ?? SMALL[name] }}
    />
  )
}

/** The same drawing as markup, for places outside React (editor widgets, smart chips). */
export const iconSvg = (name: IconName, size = 14): string =>
  `<svg class="ic-svg" viewBox="0 0 24 24" width="${size}" height="${size}" stroke-width="${size >= 28 ? 1.4 : 1.7}" aria-hidden="true">${SMALL[name]}</svg>`
