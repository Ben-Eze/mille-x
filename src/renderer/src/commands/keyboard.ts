// Global key dispatcher: canonical key string → command (honouring keymap overrides and pane scopes).
import { useStore } from '@/state/store'
import { allCommands, keysFor, run } from './registry'
import { eventToKey } from './keys'

export const isTyping = (t: EventTarget | null): boolean => {
  const el = t as HTMLElement | null
  if (!el) return false
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable
}

/** Overlays that take over the keyboard (they handle their own keys, incl. Esc). */
const MODAL_KEYS = new Set(['leader', 'keymap'])

export function installKeyboard(): () => void {
  const onKey = (e: KeyboardEvent): void => {
    const s = useStore.getState()
    if (s.overlay && MODAL_KEYS.has(s.overlay.id)) return
    const key = eventToKey(e)
    if (!key) return

    if (key === 'Esc') {
      if (s.presenting !== null) return useStore.setState({ presenting: null, presentUrl: null })
      if (s.picking) return useStore.setState({ picking: false })
      if (s.overlay) return s.closeOverlay()
      if (s.shelfOpen) return useStore.setState({ shelfOpen: false })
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

    const active = s.layout.focus.active
    for (const c of allCommands()) {
      if (c.scope && (typing || s.overlay || c.scope !== active)) continue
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
