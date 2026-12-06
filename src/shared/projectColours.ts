// PR.7 · A project's colour, so you can tell at a glance where you are (like a browser profile's colour). Subtle and
// dark: `frame` tints the chrome (top bar, rail, shelf; the phone's tabs and the iPad's sidebar) and stays as dark as
// the default chrome, so nothing else needs to change; `accent` marks the project's things where projects mix (the
// calendar, the project switcher). Stored as `colour` in project.json; a project without one gets one from its slug,
// so it keeps the same colour on every computer.

export interface ProjectColour {
  id: string
  name: string
  /** dots, bars and labels on dark backgrounds */
  accent: string
  /** the chrome's background: a dark tint of the accent (the default chrome is #0b0d10) */
  frame: string
}

export const PROJECT_COLOURS: ProjectColour[] = [
  { id: 'blue', name: 'Blue', accent: '#6FA8F5', frame: '#0b1220' },
  { id: 'teal', name: 'Teal', accent: '#4EC3B5', frame: '#081614' },
  { id: 'green', name: 'Green', accent: '#71C98C', frame: '#0b160f' },
  { id: 'olive', name: 'Olive', accent: '#B9C45E', frame: '#12150a' },
  { id: 'amber', name: 'Amber', accent: '#E3AC5C', frame: '#17110a' },
  { id: 'rust', name: 'Rust', accent: '#E58360', frame: '#190e0a' },
  { id: 'rose', name: 'Rose', accent: '#EA7FA0', frame: '#190b12' },
  { id: 'violet', name: 'Violet', accent: '#AA8EF2', frame: '#110e1f' },
  { id: 'indigo', name: 'Indigo', accent: '#8796F2', frame: '#0d0f21' },
  { id: 'slate', name: 'Slate', accent: '#9AA3AE', frame: '#0b0d10' }
]

const BY_ID = new Map(PROJECT_COLOURS.map((c) => [c.id, c]))
/** Not given to a project by default: slate is "no colour" (the plain chrome). */
const AUTO = PROJECT_COLOURS.filter((c) => c.id !== 'slate')

/** A small stable hash (FNV-1a), so a slug always picks the same colour. */
function hash(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** The project's colour: the one chosen (project.json › colour), else one picked from its slug. */
export function projectColour(p: { slug: string; colour?: string } | null | undefined): ProjectColour {
  if (!p) return BY_ID.get('slate')!
  return (p.colour && BY_ID.get(p.colour)) || AUTO[hash(p.slug) % AUTO.length]
}

/** For things that belong to no project (an account-wide calendar event): neutral. */
export const NO_PROJECT: ProjectColour = { id: 'none', name: 'No project', accent: '#9AA3AE', frame: '#0b0d10' }

/** LK.2 · the chrome's background for a theme: the dark tint (`frame`), or in light a pale tint of the accent over the light chrome. */
export function chromeFrame(c: ProjectColour, theme: 'dark' | 'light'): string {
  if (theme === 'dark' || c.id === 'slate' || c.id === 'none') return theme === 'dark' ? c.frame : LIGHT_CHROME
  const mix = (i: number): string => {
    const a = parseInt(c.accent.slice(1 + i * 2, 3 + i * 2), 16)
    const b = parseInt(LIGHT_CHROME.slice(1 + i * 2, 3 + i * 2), 16)
    return Math.round(a * 0.16 + b * 0.84).toString(16).padStart(2, '0')
  }
  return `#${mix(0)}${mix(1)}${mix(2)}`
}
const LIGHT_CHROME = '#e1ddd4'
