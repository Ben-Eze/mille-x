// K · keyboard overlays, all generated from the command registry: O5 cheat sheet, O6 leader, O8 keymap editor,
// plus the ST.4 layout picker and save-layout dialog.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { allCommands, keysFor, leaderTree, primaryKey, run, type LeaderNode } from '@/commands/registry'
import { eventToKey } from '@/commands/keys'
import { isWorkspace } from '@/state/windows'
import { useStore } from '@/state/store'
import { PRESETS } from '@/state/layout'
import { Keys } from '@/components/ui'
import { Modal, Title } from './Popover'

const GROUP_ORDER = ['Panes', 'Layout', 'Capture', 'Research', 'Claude', 'Pane keys', 'Help', 'Dev'] as const

export function CheatSheet(): ReactNode {
  const [q, setQ] = useState('')
  useStore((s) => s.keymap)
  const cmds = allCommands().filter((c) => c.group !== 'Scenes' && keysFor(c.id).length && (!q || `${c.title} ${keysFor(c.id).join(' ')}`.toLowerCase().includes(q.toLowerCase())))
  return (
    <Modal width={1000} spec="O5" top="6vh">
      <Title sub="Generated from the command registry, so it is always complete. Pane keys work when that pane is active and you're not typing.">Keyboard cheat sheet</Title>
      <div className="row-flex">
        <input className="fld" autoFocus placeholder="Search commands or keys…" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 360 }} />
        <span className="grow" />
        <button className="btn" onClick={() => useStore.getState().open('keymap')}>Edit keymap</button>
        <span className="muted" style={{ fontSize: 11 }}>Leader: <Keys k="Ctrl+Space" /></span>
      </div>
      <div style={{ columns: '280px 3', columnGap: 24 }}>
        {GROUP_ORDER.map((g) => {
          const list = cmds.filter((c) => c.group === g && !c.id.startsWith('pane.beside.') && !/^layout\.saved\.[2-9]$/.test(c.id))
          if (!list.length) return null
          return (
            <div key={g} style={{ breakInside: 'avoid', marginBottom: 16 }}>
              <div className="label" style={{ marginBottom: 6, color: 'var(--accent)' }}>{g}</div>
              {list.map((c) => (
                <div key={c.id} className="row-flex" style={{ justifyContent: 'space-between', padding: '3px 0', fontSize: 12.5 }}>
                  <span style={{ color: 'var(--text-2)' }}>{c.id === 'layout.saved.1' ? 'Saved layouts' : c.title.replace(/^Map: |^Reader: /, '')}{c.scope ? <span className="muted"> · {c.scope}</span> : ''}</span>
                  <Keys k={c.id === 'layout.saved.1' ? 'Ctrl+1…9' : keysFor(c.id)[0]} />
                </div>
              ))}
              {g === 'Panes' && (
                <div className="row-flex" style={{ justifyContent: 'space-between', padding: '3px 0', fontSize: 12.5 }}>
                  <span style={{ color: 'var(--text-2)' }}>Open any pane beside</span>
                  <Keys k="Alt+Shift+0…9" />
                </div>
              )}
            </div>
          )
        })}
      </div>
    </Modal>
  )
}

export function Leader(): ReactNode {
  const close = useStore((s) => s.closeOverlay)
  const root = useMemo(() => leaderTree(), [])
  const [path, setPath] = useState<LeaderNode[]>([root])
  const node = path[path.length - 1]
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') return close()
      if (e.key === 'Backspace') return setPath((p) => (p.length > 1 ? p.slice(0, -1) : p))
      const k = e.key === '?' ? '?' : e.key.toLowerCase()
      const child = node.children.find((c) => c.key === k)
      if (!child) return
      if (child.children.length) setPath([...path, child])
      else if (child.command) {
        close()
        run(child.command.id, 'leader')
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [node, path, close])
  return (
    <>
      <div style={{ position: 'fixed', inset: 0, zIndex: 85 }} onMouseDown={close} />
      <div className="overlay fadein" data-spec-id="O6" style={{ position: 'fixed', right: 24, bottom: 84, width: 'min(480px, 90vw)', padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 2, borderColor: 'var(--accent)' }}>
        <div className="row-flex" style={{ marginBottom: 6 }}>
          <strong style={{ fontSize: 15 }}>Leader</strong>
          <Keys k="Ctrl+Space" />
          <span className="muted" style={{ fontSize: 12 }}>{path.slice(1).map((p) => p.key).join(' ')}{path.length > 1 ? ' · ' + node.label : ''}</span>
          <span className="muted" style={{ fontSize: 11, marginLeft: 'auto' }}>⌫ back · Esc close</span>
        </div>
        {node.children.map((c) => (
          <div key={c.key} className="list-row" style={{ padding: '5px 8px' }} onClick={() => (c.children.length ? setPath([...path, c]) : (close(), c.command && run(c.command.id, 'leader')))}>
            <span className="k" style={{ minWidth: 22, textAlign: 'center' }}>{c.key}</span>
            <span className="grow">{c.label}</span>
            {c.command && <Keys k={primaryKey(c.command.id)} style={{ opacity: 0.6 }} />}
          </div>
        ))}
      </div>
    </>
  )
}

export function KeymapEditor(): ReactNode {
  const keymap = useStore((s) => s.keymap)
  const setKey = useStore((s) => s.setKey)
  const close = useStore((s) => s.closeOverlay)
  const [q, setQ] = useState('')
  const [capturing, setCapturing] = useState<string | null>(null)
  const cmds = allCommands().filter((c) => c.group !== 'Scenes' && !c.id.startsWith('layout.saved.') && (!q || c.title.toLowerCase().includes(q.toLowerCase())))
  const all = allCommands()
  const conflict = (id: string, k: string): string | undefined => all.find((c) => c.id !== id && keysFor(c.id).includes(k) && !c.scope)?.title

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (capturing) {
        e.preventDefault()
        e.stopPropagation()
        if (e.key === 'Escape') return setCapturing(null)
        const k = eventToKey(e)
        if (!k) return
        setKey(capturing, k)
        setCapturing(null)
      } else if (e.key === 'Escape' && (e.target as HTMLElement).tagName !== 'INPUT') {
        e.stopPropagation()
        close()
      } else if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [capturing, setKey, close])

  return (
    <Modal width={760} spec="O8" top="6vh">
      <Title sub="Click a key to rebind it, then press the new combination. Saved to keymap.json (localStorage in this prototype). Optional Vim keys arrive with the Map/Reader/Notes features.">Keymap</Title>
      <input className="fld" autoFocus placeholder="Filter commands…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {cmds.map((c) => {
          const k = keysFor(c.id)[0]
          const changed = keymap[c.id] !== undefined
          const clash = k ? conflict(c.id, k) : undefined
          return (
            <div key={c.id} className="row-flex" style={{ padding: '5px 4px', borderBottom: '1px solid var(--line-soft)', fontSize: 12.5 }}>
              <span className="grow">{c.title}</span>
              <span className="muted" style={{ fontSize: 11, width: 80 }}>{c.group}</span>
              {clash && <span style={{ color: 'var(--bad)', fontSize: 11 }} title={`Also bound to ${clash}`}>clash</span>}
              <button className="btn sm" style={{ minWidth: 120, justifyContent: 'center', ...(capturing === c.id ? { borderColor: 'var(--accent)' } : {}) }} onClick={() => setCapturing(c.id)}>
                {capturing === c.id ? 'press keys…' : k ? <Keys k={k} /> : <span className="muted">unbound</span>}
              </button>
              <button className="btn sm ghost" style={{ visibility: changed ? 'visible' : 'hidden' }} onClick={() => setKey(c.id, null)} title="Reset to default">↺</button>
            </div>
          )
        })}
      </div>
    </Modal>
  )
}

function PresetIcon({ id }: { id: string }): ReactNode {
  const box = (s: React.CSSProperties = {}): ReactNode => <div style={{ background: 'var(--ln)', borderRadius: 3, ...s }} />
  const cols: Record<string, string> = { single: '1fr', halves: '1fr 1fr', thirds: '1fr 1fr 1fr', grid: '1fr 1fr', bigStack: '2fr 1fr' }
  return (
    <div style={{ width: '100%', height: 58, border: '1px solid var(--line-strong)', borderRadius: 6, padding: 3, display: 'grid', gap: 3, gridTemplateColumns: cols[id] ?? '1fr', gridTemplateRows: id === 'grid' ? '1fr 1fr' : '1fr', position: 'relative', background: 'var(--bg)' }}>
      {id === 'grid' ? [1, 2, 3, 4].map((i) => <span key={i} style={{ display: 'contents' }}>{box()}</span>) : id === 'bigStack' ? (
        <>
          {box()}
          <div style={{ display: 'grid', gap: 3, gridTemplateRows: '1fr 1fr' }}>{box()}{box()}</div>
        </>
      ) : id.startsWith('cutout') ? (
        <>
          {box()}
          <div style={{ position: 'absolute', right: 3, top: 3, width: '38%', height: '46%', background: 'var(--purple)', borderRadius: 3, outline: '3px solid var(--bg)' }} />
        </>
      ) : (
        (cols[id] ?? '1fr').split(' ').map((_, i) => <span key={i} style={{ display: 'contents' }}>{box()}</span>)
      )}
    </div>
  )
}

export function LayoutPicker(): ReactNode {
  const preset = useStore((s) => s.layout.focus.preset)
  const saved = useStore((s) => s.savedLayouts)
  const close = useStore((s) => s.closeOverlay)
  const apply = (i: number): void => {
    close()
    const p = PRESETS[i]
    run(p.id === 'cutoutCorner' ? 'layout.cutout' : `layout.preset.${p.id}`, 'palette')
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const n = Number(e.key)
      if (n >= 1 && n <= PRESETS.length && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        e.stopPropagation()
        apply(n - 1)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
  return (
    <Modal width={620} spec="ST.4">
      <Title sub="Press 1–6. The quicker way: drag a pane header or side card, then drop it into a rectangle of one of these layouts. Cutouts only sit over native panes (Map, Reader, Notes, Library, Bibliography, Outputs, Board).">Layout</Title>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 14 }}>
        {PRESETS.map((p, i) => (
          <div key={p.id} onClick={() => apply(i)} style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center', fontSize: 11, color: 'var(--text-2)', cursor: 'pointer', padding: 4, borderRadius: 8, outline: p.id === preset ? '2px solid var(--accent)' : undefined, outlineOffset: 2 }}>
            <PresetIcon id={p.id} />
            <span>{p.name} <span className="k">{i + 1}</span></span>
          </div>
        ))}
      </div>
      {!isWorkspace && <>
      <div className="label" style={{ marginTop: 6 }}>Saved layouts</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
        {saved.map((s, i) => (
          <div key={i} className="list-row" style={{ border: '1px solid var(--line)', fontSize: 12, opacity: s ? 1 : 0.5 }} onClick={() => { close(); useStore.getState().applySaved(i) }}>
            <Keys k={`Ctrl+${i + 1}`} />
            <span className="grow">{s?.name ?? 'empty'}</span>
          </div>
        ))}
      </div>
      <div className="row-flex" style={{ justifyContent: 'flex-end' }}>
        <button className="btn" onClick={() => useStore.getState().open('saveLayout')}>Save current… <Keys k="Ctrl+Alt+S" /></button>
      </div>
      </>}
    </Modal>
  )
}

export function SaveLayout(): ReactNode {
  const saved = useStore((s) => s.savedLayouts)
  const save = useStore((s) => s.saveLayout)
  const close = useStore((s) => s.closeOverlay)
  const firstEmpty = saved.findIndex((s) => !s)
  const [slot, setSlot] = useState(firstEmpty >= 0 ? firstEmpty : 8)
  const [name, setName] = useState('')
  const go = (): void => {
    save(slot, name.trim() || `Layout ${slot + 1}`)
    close()
  }
  return (
    <Modal width={460} spec="ST.4">
      <Title sub="Saves panes, split ratios, cutouts and focus mode.">Save layout</Title>
      <input className="fld" autoFocus placeholder="Name, e.g. Reading" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && go()} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
        {saved.map((s, i) => (
          <div key={i} className={`list-row${i === slot ? ' sel' : ''}`} style={{ border: '1px solid var(--line)', fontSize: 12 }} onClick={() => setSlot(i)}>
            <Keys k={`Ctrl+${i + 1}`} />
            <span className="muted">{s?.name ?? 'empty'}</span>
          </div>
        ))}
      </div>
      <div className="row-flex" style={{ justifyContent: 'flex-end' }}>
        <button className="btn ghost" onClick={close}>Cancel</button>
        <button className="btn pri" onClick={go}>Save to Ctrl+{slot + 1}</button>
      </div>
    </Modal>
  )
}
