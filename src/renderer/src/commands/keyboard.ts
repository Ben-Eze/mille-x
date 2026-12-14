// Global key dispatcher: canonical key string → command (honouring keymap overrides and pane scopes).
import { useStore } from '@/state/store'
import { allCommands, keysFor, run } from './registry'
import { eventToKey } from './keys'
import { typeOf } from '@/panes/registry'

export const isTyping = (t: EventTarget | null): boolean => {
  const el = t as HTMLElement | null
  if (!el) return false
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable
}

/** Text-editing moves (word / line jumps and selections). While typing they belong to the field, even when an app
 *  command uses the same key (Ctrl+←/→ go back / forward, Ctrl+Shift+←/→ move zones). Ctrl+Alt+arrows stay app keys. */
const TEXT_NAV = /^(Ctrl\+(Shift\+)?|Alt\+(Shift\+)?|Shift\+)(Left|Right|Up|Down|Home|End|Backspace|Delete)$/

/** Overlays that take over the keyboard (they handle their own keys, incl. Esc). */
const MODAL_KEYS = new Set(['leader', 'keymap'])

export function installKeyboard(): () => void {
  const onKey = (e: KeyboardEvent): void => {
    const s = useStore.getState()
    if (s.overlay && MODAL_KEYS.has(s.overlay.id)) return
    const key = eventToKey(e)
    if (!key) return

    if (key === 'Esc') {
      // P11.3: a box where Tab indents (a ticket's description) is left with Esc first; the next Esc does the rest
      const box = (e.target as HTMLElement | null)?.closest?.('[data-esc-blur]')
      if (box && !document.querySelector('.cm-tooltip-autocomplete')) {
        e.preventDefault()
        e.stopPropagation()
        ;(document.activeElement as HTMLElement | null)?.blur()
        return
      }
      if (s.presenting !== null) return useStore.setState({ presenting: null, presentUrl: null })
      if (s.picking) return useStore.setState({ picking: false })
      if (s.overlay) return s.closeOverlay()
      if (s.devOpen) return s.setDev(false)
      return
    }
    if (s.presenting !== null) return

    const typing = isTyping(e.target)
    // In the terminal, plain Ctrl+letter belongs to the shell (Ctrl+C, Ctrl+W, Ctrl+K…); app keys use Shift/Alt.
    if ((e.target as HTMLElement | null)?.closest?.('.xterm') && /^Ctrl\+[A-Z0-9[\].\/]$/.test(key)) return
    const hasMod = e.ctrlKey || e.altKey || e.metaKey
    const isF = /^F\d+$/.test(key)
    if (typing && !hasMod && !isF) return
    if (typing && TEXT_NAV.test(key)) return
    if (typing && key === 'F2') return // F2 while typing is the editor's (a table cell: edit it); outside, it renames (P2.7)

    const active = s.layout.focus.active
    // Contextual commands (with `when`) first, so they can take a key that is global elsewhere.
    const cmds = allCommands().sort((a, b) => Number(!!b.when) - Number(!!a.when))
    for (const c of cmds) {
      if (c.scope && (typing || s.overlay || !active || typeOf(active) !== c.scope)) continue
      if (c.when && !c.when()) continue
      if (keysFor(c.id).includes(key)) {
        e.preventDefault()
        e.stopPropagation()
        run(c.id, 'key')
        return
      }
    }
  }
  window.addEventListener('keydown', onKey, true)
  return () => window.removeEventListener('keydown', onKey, true)
}
