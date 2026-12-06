import type { ClipTag, Status } from '@shared/types'
import { useTheme } from '../state/theme'
import { STATUS_COLOUR as TICKET_STATUS_COLOUR, TYPE_COLOUR as TICKET_TYPE_COLOUR } from '@shared/tickets'

/** LK.2 · the pastel identity colours (panes, statuses, tags) are made for dark backgrounds; in light they are darkened
 * to stay legible. Read when used (not at load), so a theme switch shows at the next render. */
export function ink(hex: string): string {
  if (useTheme.getState().theme !== 'light' || !/^#[0-9a-f]{6}$/i.test(hex)) return hex
  const n = parseInt(hex.slice(1), 16)
  const [r, g, b] = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  let h = 0
  let s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  // a grey stays a grey (just darker); a colour gets deeper and richer, so it stands out on the light UI. Greens, teals
  // and oranges look lighter than blues and purples at the same lightness, so each is darkened until it has the same
  // contrast with the light background (about 4:1)
  if (s > 0.12) s = Math.min(1, s * 1.2 + 0.18)
  const hh = ((h % 6) + 6) % 6
  const rgbAt = (L: number): [number, number, number] => {
    const c = (1 - Math.abs(2 * L - 1)) * s
    const x = c * (1 - Math.abs((hh % 2) - 1))
    const m = L - c / 2
    const [R, G, B] = hh < 1 ? [c, x, 0] : hh < 2 ? [x, c, 0] : hh < 3 ? [0, c, x] : hh < 4 ? [0, x, c] : hh < 5 ? [x, 0, c] : [c, 0, x]
    return [R + m, G + m, B + m]
  }
  const lum = ([R, G, B]: [number, number, number]): number => {
    const f = (v: number): number => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    return 0.2126 * f(R) + 0.7152 * f(G) + 0.0722 * f(B)
  }
  let L = 0.44
  while (L > 0.18 && lum(rgbAt(L)) > 0.15) L -= 0.01
  return '#' + rgbAt(L).map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('')
}
/** The same object with every colour read through ink(). */
export function themed<T extends object>(o: T, keys: (keyof T)[] = Object.keys(o) as (keyof T)[]): T {
  for (const k of keys) {
    const v = o[k]
    if (typeof v === 'string') Object.defineProperty(o, k, { get: () => ink(v), enumerable: true })
  }
  return o
}

export const TAG_COLOURS: Record<ClipTag, string> = themed({
  TEXT: '#7FB8FF', LINK: '#9AA3AE', VIDEO: '#FF5C5C', CODE: '#E58B6B', PHONE: '#F2A541', CLAUDE: '#D97757', IMG: '#5FD39A', MATH: '#B59CFF'
})

export const STATUS_COLOURS: Record<Status, string> = themed({ unread: '#7D8794', reading: '#7FB8FF', read: '#5FD39A', key: '#F2A541' })

export const TYPE_LABEL: Record<string, string> = { paper: 'Paper', web: 'Web', video: 'Video', repo: 'Repo', pdf: 'Local PDF', snippet: 'Snippet' }

// LK.2 · the board's ticket colours (shared with the companion, which stays dark) are read through ink() here too
themed(TICKET_TYPE_COLOUR)
themed(TICKET_STATUS_COLOUR)
