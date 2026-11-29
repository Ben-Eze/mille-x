import { useEffect, type ReactNode } from 'react'
import { useStore } from './state/store'
import { run } from './commands/registry'
import { FirstRun } from './overlays/FirstRun'
import { Palette } from './overlays/Palette'

export function App(): ReactNode {
  const overlay = useStore((s) => s.overlay)
  useEffect(() => {
    window.millex?.getConfig().then((c) => {
      if (!c.roots && !c.skippedRoots) useStore.getState().open('firstRun')
    })
    return window.millex?.onCommand((id) => run(id, 'system'))
  }, [])
  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div style={{ height: 40, background: 'var(--bg-chrome)', borderBottom: '1px solid var(--line)', WebkitAppRegion: 'drag' } as React.CSSProperties} />
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }} className="muted">Phase 0 skeleton · Ctrl+K opens the palette</div>
      {overlay?.id === 'firstRun' && <FirstRun />}
      {overlay?.id === 'palette' && <Palette />}
    </div>
  )
}
