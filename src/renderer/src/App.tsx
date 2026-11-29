import { useEffect, type ReactNode } from 'react'
import './styles/shell.css'
import { useStore } from './state/store'
import { run } from './commands/registry'
import { log } from './state/logs'
import { TopBar } from './shell/TopBar'
import { Rail } from './shell/Rail'
import { Stage } from './shell/Stage'
import { Shelf } from './shell/Shelf'
import { FocusPill, FocusStrip, HintBubble, Presenter, Toasts } from './shell/Chrome'
import { DevPanel, snap } from './dev/DevPanel'
import { Picker, SpecTags } from './dev/SpecOverlay'
import { FirstRun } from './overlays/FirstRun'
import { Palette } from './overlays/Palette'
import { QuickCapture } from './overlays/Capture'
import { CheatSheet, KeymapEditor, LayoutPicker, Leader, SaveLayout } from './overlays/Keyboard'
import { About, DevicesPanel, Inbox, Merge, NewProject, ProjectSwitcher, Settings, TrailPanel } from './overlays/Panels'
import type { OverlayId } from './state/store'

const OVERLAYS: Partial<Record<OverlayId, () => ReactNode>> = {
  firstRun: FirstRun,
  palette: Palette,
  capture: QuickCapture,
  cheatsheet: CheatSheet,
  leader: Leader,
  keymap: KeymapEditor,
  layoutPicker: LayoutPicker,
  saveLayout: SaveLayout,
  trail: TrailPanel,
  devices: DevicesPanel,
  settings: Settings,
  projects: ProjectSwitcher,
  newProject: NewProject,
  merge: Merge,
  inbox: Inbox,
  about: About
}

export function App(): ReactNode {
  const overlay = useStore((s) => s.overlay)
  const focusMode = useStore((s) => s.focusMode)
  const devOpen = useStore((s) => s.devOpen)

  useEffect(() => {
    window.millex?.getConfig().then((c) => {
      if (!c.roots && !c.skippedRoots && !new URLSearchParams(location.search).has('shots')) useStore.getState().open('firstRun')
    })
    const offCmd = window.millex?.onCommand((id) => {
      // Leaving fullscreen some other way (e.g. Esc in Windows) also leaves focus mode.
      const st = useStore.getState()
      if (id === 'window.leftFullScreen' && st.focusMode && Date.now() - st.fmPill > 800) st.toggleFocusMode()
      else if (!id.startsWith('window.')) run(id, 'system')
    })
    // DV.3: freeze a screenshot first, then open the report form.
    const onReport = async (): Promise<void> => {
      useStore.setState({ overlay: null })
      const shot = await snap()
      useStore.setState({ reportSnapshot: shot ?? null, devOpen: true })
      log('info', 'DV', 'report this now: screenshot taken')
    }
    window.addEventListener('millex:report-now', onReport)
    return () => {
      offCmd?.()
      window.removeEventListener('millex:report-now', onReport)
    }
  }, [])

  const Overlay = overlay ? OVERLAYS[overlay.id] : undefined

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      {focusMode ? (
        <>
          <div className="fm-edge" data-spec-id="FM" />
          <div className="fm-reveal" />
          <div className="topbar-float">
            <TopBar />
          </div>
        </>
      ) : (
        <TopBar />
      )}
      <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
        {!focusMode && <Rail />}
        <Stage />
      </div>
      {devOpen && <DevPanel />}
      {focusMode ? <FocusStrip /> : <Shelf />}
      {Overlay && <Overlay />}
      <Toasts />
      <HintBubble />
      <FocusPill />
      <Presenter />
      <SpecTags />
      <Picker />
    </div>
  )
}
