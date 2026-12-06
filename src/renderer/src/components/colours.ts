import type { ClipTag, Status } from '@shared/types'
import { useTheme } from '../state/theme'
import { STATUS_COLOUR as TICKET_STATUS_COLOUR, TYPE_COLOUR as TICKET_TYPE_COLOUR } from '@shared/tickets'

/** LK.2 · the pastel identity colours (panes, statuses, tags) are made for dark backgrounds; in light they are darkened
 * to stay legible. Read when used (not at load), so a theme switch shows at the next render. */
export function ink(hex: string): string {
  if (useTheme.getState().theme !== 'light' || !/^#[0-9a-f]{6}$/i.test(hex)) return hex
  const n = parseInt(hex.slice(1), 16)
  const k = 0.64
  return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v * k).toString(16).padStart(2, '0')).join('')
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
