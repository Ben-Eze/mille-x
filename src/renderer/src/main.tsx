import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/600.css'
import './styles/base.css'
import './state/theme' // LK.2: light or dark, before the first paint
import { createRoot } from 'react-dom/client'
import { registerDefaults } from './commands/defaults'
import { installKeyboard } from './commands/keyboard'
import { installCopyCatch } from './state/clips'
import { installRefIndex } from './state/cites'
import { setCardRenderer, setChipRenderer } from './components/Markdown'
import { openSmart, renderChip, renderPaperCard, renderTicketCard } from './components/SmartChips'
import { renderNoteCard } from './components/noteCards'
import { installWindows } from './state/windows'
import { installErrorHooks, log } from './state/logs'
import { App } from './App'
import { installPresentSync } from './state/present'
import { Presenter } from './panes/outputs/deck/present/Presenter'
import { NotePrint } from './panes/notes/NotePrint'
import { installShots } from './shots'
import { loadEnv } from './state/env'
import { installDataSync, itemById, shortLabel, useData } from './state/data'
import { useStore } from './state/store'
import { paneLabel, typeOf } from './panes/registry'
import { LinkOut } from './components/LinkOut'
import { setWebLink } from './components/mdLink'
import { setEntryNoteDrag } from './components/calendar/CalParts'
import { installPassageDrag } from './components/passageDrag'
import { installTextDrag } from './components/textDrag'
import { installKeepInView } from './components/keepInView'
import { eventLink } from './state/calendar'

installErrorHooks()
// P10.9 · the presenter view is a window of its own: just that, no shell
const PRESENTER = new URLSearchParams(location.search).get('presenter')
if (PRESENTER) {
  const q = new URLSearchParams(location.search)
  installDataSync()
  void loadEnv().finally(() => createRoot(document.getElementById('root')!).render(<Presenter name={PRESENTER} from={Number(q.get('from') ?? 1)} practice={q.get('practice') === '1'} />))
} else if (new URLSearchParams(location.search).get('print')) {
  // P5.5 · a note drawn for its PDF: the Notes preview alone, light, in a hidden window (main prints it)
  const note = new URLSearchParams(location.search).get('print')!
  installRenderers()
  installDataSync()
  void loadEnv().finally(() => createRoot(document.getElementById('root')!).render(<NotePrint name={note} />))
} else startApp()

/** P5.12 chips · P5.12 tickets · P5.14 notes · P5.18 references: how cards and chips draw in markdown. */
function installRenderers(): void {
  setChipRenderer(renderChip, openSmart)
  setCardRenderer((key, k, del) => (key.startsWith('[[') ? renderNoteCard(key.slice(2, -2), k, del) : key.startsWith('[@') ? renderPaperCard(key.slice(2, -1), k, del) : renderTicketCard(key, k, del)))
}

function startApp(): void {
  registerDefaults()
  installKeyboard()
  installCopyCatch()
  installPassageDrag() // P5.11: a passage dragged from the Reader into a note
  installTextDrag() // selected text drags in notes and text boxes (no macOS hold delay)
  installKeepInView() // bars, menus and popovers nudged back into view when they'd draw outside it
  installRefIndex()
  installRenderers()
  installWindows() // ST.6
  // D32: a calendar entry dragged into a note: an event as its chip, a ticket's date as the ticket's card
  setEntryNoteDrag((e) => {
    if (e.event) {
      const { label, md } = eventLink(e.event, e.at)
      return { type: 'text/millex-inline', data: md, text: label }
    }
    return e.key ? { type: 'text/millex-ticket', data: e.key, text: e.key } : null
  })
  log('info', 'renderer', `UI started (${window.millex ? 'Electron' : 'browser preview'})`)
  installShots()
  installDataSync()
  installPresentSync() // P10.9: a talk's detours show here
  // LK: web links in notes open in mille-X, with a hover menu (the phone/iPad apps keep plain links)
  setWebLink((href, children, key) => <LinkOut key={key} href={href}>{children}</LinkOut>)

  // SH / Q7 default: copies made inside mille-X land on the shelf automatically, tagged with where they came from.
  document.addEventListener('copy', () => {
    const text = window.getSelection()?.toString().trim()
    if (!text || text.length < 2 || (document.activeElement as HTMLElement | null)?.closest('.fld, textarea, input')) return
    const pane = useStore.getState().layout.focus.active
    const it = itemById(useData.getState().current)
    useStore.getState().addClip({ tag: pane && typeOf(pane) === 'code' ? 'CODE' : 'TEXT', text: text.slice(0, 4000), src: it ? shortLabel(it) : pane ? paneLabel(pane) : 'mille-X', srcPane: pane ?? undefined, srcItem: it?.id })
  })
  loadEnv().finally(() => createRoot(document.getElementById('root')!).render(<App />))
  // PR: say so at once if the research folder doesn't sync (a Mac used to default to ~/Documents)
  setTimeout(() => {
    void window.millex?.invoke('roots:health').then((h) => {
      const r = h as { root: string | null; synced: boolean; better: string | null }
      if (r.root && !r.synced) useStore.getState().toast(r.better ? 'Your research folder isn’t the synced one your other computers use: Settings › Research › Directories' : 'Your research folder isn’t in OneDrive, so it doesn’t sync: Settings › Research › Directories', 'info')
    })
  }, 4000)
}
