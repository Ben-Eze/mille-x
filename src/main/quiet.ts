// --hidden: run mille-X for automated tests without disturbing the person at the computer (used with --sandbox).
// Every window still renders (tests drive it over CDP and take screenshots), but it is fully transparent, lets the
// mouse through, never takes focus, stays above other windows so it is never "covered" (covered windows stop
// painting), and has no Dock icon. Nothing leaves the app either: opening links or files and the text clipboard are
// stood in for and logged, so a test never opens a browser tab or overwrites what you copied.
import { app, BrowserWindow, clipboard, shell } from 'electron'

export const quiet = process.argv.includes('--hidden')

if (quiet) {
  const say = (what: string): void => console.log(`[hidden] ${what}`)
  app.dock?.hide()

  app.on('browser-window-created', (_e, w: BrowserWindow) => {
    w.setOpacity(0)
    w.setIgnoreMouseEvents(true)
    w.setFocusable(false)
    w.setSkipTaskbar(true)
    w.setAlwaysOnTop(true, 'screen-saver')
    w.webContents.setBackgroundThrottling(false)
    // Showing never activates the app; maximising or full screen would only cover more of the screen.
    w.show = () => w.showInactive()
    w.focus = () => undefined
    w.maximize = () => undefined
    w.setFullScreen = () => undefined
  })

  shell.openExternal = async (url: string) => say(`openExternal ${url}`)
  shell.openPath = async (path: string) => (say(`openPath ${path}`), '')
  shell.showItemInFolder = (path: string) => say(`showItemInFolder ${path}`)

  // A private text clipboard (images still use the real one, for the paste tests that need them).
  let text = ''
  clipboard.writeText = async (t: string) => void (text = t)
  clipboard.readText = async () => text
  // …but copying a picture from a note (P5.8) never replaces what you copied either
  clipboard.write = async (items: Electron.ClipboardItem[]) => say(`clipboard.write ${items.flatMap((i) => i.types).join(', ')}`)
}
