// Key strings are canonical "Ctrl+Shift+K" style. Mac would swap Ctrl for ⌘ at display time (K.1).
const CODE_KEYS: Record<string, string> = {
  Slash: '/', BracketLeft: '[', BracketRight: ']', Period: '.', Comma: ',', Backslash: '\\', Minus: '-', Equal: '=',
  Semicolon: ';', Quote: "'", Backquote: '`', Space: 'Space'
}
const NAMED: Record<string, string> = {
  ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Escape: 'Esc', ' ': 'Space'
}

export function eventToKey(e: KeyboardEvent): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return null
  let k: string
  if (/^Key[A-Z]$/.test(e.code)) k = e.code.slice(3)
  else if (/^Digit\d$/.test(e.code)) k = e.code.slice(5)
  else if (/^Numpad\d$/.test(e.code)) k = e.code.slice(6)
  else if (CODE_KEYS[e.code]) k = CODE_KEYS[e.code]
  else k = NAMED[e.key] ?? (e.key.length === 1 ? e.key.toUpperCase() : e.key)
  const mods = [e.ctrlKey || e.metaKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : ''].filter(Boolean)
  return [...mods, k].join('+')
}

const GLYPH: Record<string, string> = { Shift: '⇧', Left: '←', Right: '→', Up: '↑', Down: '↓', Enter: '↵' }

/** "Ctrl+Shift+Left" → ["Ctrl", "⇧", "←"] for keycaps */
export function keyCaps(keys: string): string[] {
  return keys.split(/\+(?!$)/).map((p) => GLYPH[p] ?? p)
}

export const keyLabel = (keys: string): string => keyCaps(keys).join(' ')
