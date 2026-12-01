import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/600.css'
import './styles/base.css'
import { createRoot } from 'react-dom/client'
import { registerDefaults } from './commands/defaults'
import { installKeyboard } from './commands/keyboard'
import { installWindows } from './state/windows'
import { installErrorHooks, log } from './state/logs'
import { App } from './App'
import { installShots } from './shots'
import { loadEnv } from './state/env'
import { installDataSync, itemById, shortLabel, useData } from './state/data'
import { useStore } from './state/store'
import { paneLabel, typeOf } from './panes/registry'

installErrorHooks()
registerDefaults()
installKeyboard()
installWindows() // ST.6
log('info', 'renderer', `UI started (${window.millex ? 'Electron' : 'browser preview'})`)
installShots()
installDataSync()

// SH / Q7 default: copies made inside mille-X land on the shelf automatically, tagged with where they came from.
document.addEventListener('copy', () => {
  const text = window.getSelection()?.toString().trim()
  if (!text || text.length < 2 || (document.activeElement as HTMLElement | null)?.closest('.fld, textarea, input')) return
  const pane = useStore.getState().layout.focus.active
  const it = itemById(useData.getState().current)
  useStore.getState().addClip({ tag: pane && typeOf(pane) === 'code' ? 'CODE' : 'TEXT', text: text.slice(0, 4000), src: it ? shortLabel(it) : pane ? paneLabel(pane) : 'mille-X', srcPane: pane ?? undefined, srcItem: it?.id })
})
loadEnv().finally(() => createRoot(document.getElementById('root')!).render(<App />))
