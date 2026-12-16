import { useEffect, type ReactNode } from 'react'
import './styles/shell.css'
import { useStore } from './state/store'
import { run, tooltip } from './commands/registry'
import { log } from './state/logs'
import { TopBar } from './shell/TopBar'
import { Rail } from './shell/Rail'
import { FocusArea, Stage } from './shell/Stage'
import { isWorkspace, localPanes, returnToMain, useWindows } from './state/windows'
import { TalkPill } from './shell/TalkPill'
import { FocusPill, FocusStrip, HintBubble, Presenter, Toasts } from './shell/Chrome'
import { AltRail } from './shell/AltRail'
import { DevPanel, snap } from './dev/DevPanel'
import { Picker, SpecTags } from './dev/SpecOverlay'
import { FirstRun } from './overlays/FirstRun'
import { Palette } from './overlays/Palette'
import { QuickCapture } from './overlays/Capture'
import { NewTicket } from './overlays/NewTicket'
import { CheatSheet, KeymapEditor, LayoutPicker, Leader, SaveLayout } from './overlays/Keyboard'
import { ImgLatexJobs } from './overlays/ImgLatex'
import { Tips } from './components/Tip'
import { Messages } from './components/Messages'
import { About, DevicesPanel, Inbox, Merge, NewProject, ProjectSwitcher, Settings } from './overlays/Panels'
import { ClipHistory } from './overlays/Clips'
import { TrashPanel } from './overlays/Trash'
import { RenameBox } from './components/RenameItem'
import { CtxMenu } from './components/ContextMenu'
import { AddToDeck } from './components/AddToDeck'
import type { OverlayId } from './state/store'
import { pretty } from './state/env'
import { api, itemById, useData } from './state/data'
import { openItem } from './state/open'
import { useTrack, watchTrack } from './state/track'
import { loadReminderSettings } from './state/tickets'
import { installCalendarSync, useCal } from './state/calendar'
import { calSet } from './panes/calendar/Calendar'
import { chromeFrame, projectColour } from '@shared/projectColours'
import { useTheme } from './state/theme'
import { SmartCard } from './components/SmartChips'

const OVERLAYS: Partial<Record<OverlayId, () => ReactNode>> = {
  firstRun: FirstRun,
  palette: Palette,
  capture: QuickCapture,
  newTicket: NewTicket,
  cheatsheet: CheatSheet,
  leader: Leader,
  keymap: KeymapEditor,
  layoutPicker: LayoutPicker,
  saveLayout: SaveLayout,
  clips: ClipHistory,
  devices: DevicesPanel,
  settings: Settings,
  projects: ProjectSwitcher,
  newProject: NewProject,
  merge: Merge,
  inbox: Inbox,
  about: About,
  trash: TrashPanel
}

/** ST.6 · an extra window: its own focus area (layouts, dividers, drag-and-drop), no side columns / rail. */
function WorkspaceShell(): ReactNode {
  const n = useWindows((s) => s.n)
  const focus = useStore((s) => s.layout.focus)
  const overlay = useStore((s) => s.overlay)
  const Overlay = overlay ? OVERLAYS[overlay.id] : undefined
  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div className="topbar ws-bar" data-spec-id="ST.6">
        <span className="ws-title">mille-X · window {n ?? ''}</span>
        <button className="btn" title={`${tooltip('layout.picker')} (this window)`} onClick={() => useStore.getState().open('layoutPicker')}>Layout ▾</button>
        <button className="btn" title="Send every pane in this window back to the main window's side column (the window then closes)" onClick={() => localPanes().forEach(returnToMain)}>All back to main window</button>
        <span className="spacer" />
      </div>
      <div className="stage" data-spec-id="ST.6" style={{ flex: 1, minHeight: 0 }}>
        <FocusArea focus={focus} />
      </div>
      {Overlay && <Overlay />}
      <ImgLatexJobs />
      <SmartCard />
      <CtxMenu />
      <AddToDeck />
      <RenameBox />
      <Toasts />
      <HintBubble />
      <Tips />
    </div>
  )
}

/** PR.7 · the project's colour on the chrome (top bar, rail): a dark tint, like a browser profile's colour. */
function useProjectChrome(): void {
  const project = useData((s) => s.data?.project)
  const slug = project?.slug
  const colour = project?.colour
  const theme = useTheme((t) => t.theme)
  useEffect(() => {
    const root = document.documentElement.style
    const symbol = theme === 'light' ? '#3b4047' : '#9AA3AE'
    if (!slug) {
      // no project yet: the window buttons still match the theme's top bar
      requestAnimationFrame(() => window.millex?.send('win:titleBar', { color: getComputedStyle(document.documentElement).getPropertyValue('--bg-chrome').trim() || (theme === 'light' ? '#e1ddd4' : '#0B0D10'), symbol }))
      return
    }
    const c = projectColour({ slug, colour })
    const frame = chromeFrame(c, theme)
    root.setProperty('--bg-chrome', frame)
    root.setProperty('--project', c.accent)
    // LK.2: the minimise / maximise / close buttons are drawn by Windows: give them the same colours
    window.millex?.send('win:titleBar', { color: frame, symbol })
  }, [slug, colour, theme])
}

export function App(): ReactNode {
  useProjectChrome()
  if (isWorkspace) return <WorkspaceShell />
  return <MainShell />
}

function MainShell(): ReactNode {
  const overlay = useStore((s) => s.overlay)
  const focusMode = useStore((s) => s.focusMode)
  const devOpen = useStore((s) => s.devOpen)

  // D1.8 · live follow: when the iPad leads and opens another paper, the Reader opens it too
  useEffect(() => {
    if (!window.millex || isWorkspace) return
    watchTrack()
    return useTrack.subscribe((s, prev) => {
      const t = s.track
      if (!t || t.primary !== 'ipad' || (prev.track?.id === t.id && prev.track.item === t.item)) return
      const it = itemById(t.item)
      if (it && useStore.getState().panes.reader.doc !== it.id) openItem(it)
      if (prev.track?.id !== t.id) useStore.getState().toast('Live: following the iPad · scroll here or press its button again to stop', 'ok')
    })
  }, [])

  // D1.7 · the iPad's "show this on the laptop": open the paper in the Reader at the iPad's page and height
  useEffect(() => {
    if (!window.millex || isWorkspace) return
    return window.millex.on<{ item: string; page: number; fy: number; from: string }>('companion:place', (p) => {
      const it = itemById(p.item)
      if (!it) return
      openItem(it)
      useStore.getState().setPane('reader', { doc: it.id, gotoPage: p.page, gotoAt: p.fy })
      useStore.getState().toast(`Showing where the ${p.from} is: p.${p.page}`, 'info')
    })
  }, [])

  useEffect(() => {
    window.millex?.getConfig().then((c) => {
      if (new URLSearchParams(location.search).has('shots')) return
      // First run picks the default folders automatically (main/config.ts); ask only if that wasn't possible.
      if (!c.roots && !c.skippedRoots) useStore.getState().open('firstRun')
      else if (c.roots && c.autoRoots && !localStorage.getItem('millex.rootsToastShown')) {
        localStorage.setItem('millex.rootsToastShown', '1')
        useStore.getState().toast(`Using default folders: ${pretty(c.roots.researchRoot)} · change in Settings`, 'info')
      }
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
    // P6 VS Code bridge: clips arrive in the clipboard history; "Show in mille-X" opens the file in the Code pane.
    const offClip = window.millex?.on<{ src: string }>('vscode:clip', (c) => useStore.getState().toast(`Clipped from ${c.src}`, 'ok'))
    const offOpen = window.millex?.on<{ file: string; line?: number }>('vscode:open', (o) => {
      useStore.getState().setPane('code', { file: o.file, sel: o.line ? [o.line, o.line] : null })
      useStore.getState().openPane('code')
    })
    const offBoard = window.millex?.on<string>('board:show', (key) => {
      useStore.getState().setPane('board', { sel: key, detail: key })
      useStore.getState().openPane('board')
    })
    void loadReminderSettings()
    // P11.6: a ticket reminder came up (toast), or its notification was clicked (open it, in its project).
    const offAlert = window.millex?.on<{ key: string; title: string; kind: 'remind' | 'deadline'; text: string }>('board:alert', (e) =>
      useStore.getState().toast(`${e.kind === 'deadline' ? '⚑' : '⏰'} ${e.key} · ${e.title.slice(0, 60)} — ${e.text}`, e.kind === 'deadline' ? 'warn' : 'info')
    )
    // P12: an event's reminder came up (toast), or its notification was clicked (the calendar opens on it)
    installCalendarSync()
    const offCalAlert = window.millex?.on<{ id: string; title: string; text: string }>('calendar:alert', (e) => useStore.getState().toast(`${e.title} — ${e.text}`, 'info'))
    const offCalReveal = window.millex?.on<{ id: string }>('calendar:reveal', async ({ id }) => {
      await useCal.getState().load()
      const ev = useCal.getState().data?.events.find((x) => x.id === id)
      if (ev) calSet({ form: { draft: ev }, sel: null })
      useStore.getState().openPane('calendar')
    })
    const offReveal = window.millex?.on<{ slug: string; key: string }>('board:reveal', async ({ slug, key }) => {
      if (useData.getState().data?.project.slug !== slug) await api('project:switch', slug).catch(() => {})
      useStore.getState().setPane('board', { sel: key, detail: key })
      useStore.getState().openPane('board')
    })
    return () => {
      offCalAlert?.()
      offCalReveal?.()
      offAlert?.()
      offReveal?.()
      offBoard?.()
      offCmd?.()
      offClip?.()
      offOpen?.()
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
      {focusMode && <FocusStrip />}
      <AltRail />
      {Overlay && <Overlay />}
      <ImgLatexJobs />
      <SmartCard />
      <CtxMenu />
      <AddToDeck />
      <RenameBox />
      <Toasts />
      <Messages />
      <HintBubble />
      <Tips />
      <FocusPill />
      <Presenter />
      <TalkPill />
      <SpecTags />
      <Picker />
    </div>
  )
}
