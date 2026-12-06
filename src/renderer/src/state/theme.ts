// LK.2 · Light or dark (Settings › Look › Theme), per computer. The choice is `data-theme` on <html>; the stylesheets
// (tokens on :root, and [data-theme="light"] over them) do the rest, so a change shows at once without a reload.
import { create } from 'zustand'

export type Theme = 'dark' | 'light'

const KEY = 'millex.theme'
const read = (): Theme => {
  try {
    return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}
const apply = (t: Theme): void => {
  if (typeof document === 'undefined') return // unit tests (node) import colours that read the theme
  document.documentElement.dataset.theme = t
  document.documentElement.style.colorScheme = t
}

export const useTheme = create<{ theme: Theme; setTheme: (t: Theme) => void }>((set) => ({
  theme: read(),
  setTheme: (theme) => {
    try {
      localStorage.setItem(KEY, theme)
    } catch {
      /* private window */
    }
    apply(theme)
    set({ theme })
  }
}))

apply(useTheme.getState().theme)
