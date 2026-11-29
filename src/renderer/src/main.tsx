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
import { installErrorHooks, log } from './state/logs'
import { App } from './App'
import { installShots } from './shots'
import { loadEnv } from './state/env'

installErrorHooks()
registerDefaults()
installKeyboard()
log('info', 'renderer', `UI started (${window.millex ? 'Electron' : 'browser preview'})`)
installShots()
loadEnv().finally(() => createRoot(document.getElementById('root')!).render(<App />))
