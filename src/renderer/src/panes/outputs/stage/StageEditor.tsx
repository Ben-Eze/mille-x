// P10.6 · Stage editor: a talk as one world + a path of beats + a script (docs/04-stage.md). The canvas is the talk
// itself, running live in an iframe (stage.js ?mode=edit + stage-edit.js); the panels around it edit the path, the
// selection and the script. Every change is saved to index.html (one undo step each); edits from Claude Code or VS Code
// reload the canvas and can be undone too.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, useData } from '@/state/data'
import { useStore } from '@/state/store'
import { copySuffix, type PaneId } from '@/panes/registry'
import * as L from '@/state/layout'
import { Menu } from '@/components/ui'
import { BLOCKS } from './blocks'
import { Inspector } from './Inspector'
import { ScriptView } from './ScriptView'
import { Timeline } from './Timeline'
import { stageCtl, type StageAction } from './control'
import { between, beatOf, cutNames, cutOrder, fmtTime, nextScene, planned, sortBeats, viewLabel, type Beat, type Path, type StageModel } from './model'
import './stage.css'

/** Each talk's own Claude Code session (a Claude copy, ST.5), so asking never types into another chat. */
const talkClaude = new Map<string, PaneId>()
const IMG_EXT = /\.(png|jpe?g|gif|svg|webp|bmp)$/i

const RECIPES: { title: string; hint: string; prompt: (c: { beat: string | null; sel: string[]; cut: string }) => string }[] = [
  { title: 'Draft the script', hint: 'say for every beat that has none', prompt: () => 'Write the script ("say") for every beat that has none, in my voice, from what each beat shows and the beats around it. Natural spoken English, one idea per beat.' },
  { title: 'Make a 5-minute cut', hint: 'a shorter path, same world', prompt: ({ cut }) => `Make a new cut "5 min" from the "${cut}" path: pick the beats that carry the argument so the planned time (dur, or 150 words a minute of say) is about five minutes. Don't delete anything; just add the cut.` },
  { title: 'Turn notes into a talk', hint: 'world + path from a note', prompt: () => 'Turn my notes for this project (the notes folder in the research root, and any outline I paste below) into this talk: lay the ideas out as places in the world (frames, near = related), then a path of beats with builds, and a script. Keep what is already here unless it no longer fits.\nNotes / outline: ' },
  { title: 'Tighten the visuals', hint: 'alignment, spacing, type', prompt: ({ beat }) => `Look at the frames${beat ? ` around beat ${beat}` : ''} and tighten the visuals: align edges, consistent spacing, type scale and theme variables, fewer words on screen (move words into the script). Don't change the path.` },
  { title: 'Make the selection live', hint: 'static figure → HTML/JS', prompt: ({ sel }) => `Turn ${sel.length ? sel.join(', ') : 'the main figure of this beat'} into a live element (HTML/canvas/SVG + JS in the talk's own script) from the underlying data in my code folder, following the live-code rules in STAGE.md.` },
  { title: 'Prepare for questions', hint: 'appendix detours', prompt: () => 'Add an appendix region to the world with 4–6 beats answering the hardest questions an expert audience would ask, each linked from the beat it relates to by its label. Keep them out of every cut except Full, so they are detours.' },
  { title: 'Find the story', hint: 'critique the arc', prompt: () => 'Critique the arc of this talk as a story: where does attention drop, what is the one sentence people will repeat, what should move earlier or go. Answer in the terminal first; change nothing until I say so.' }
]

export function StageEditor({ name, onClose }: { name: string; onClose: () => void }): ReactNode {
  const toast = useStore.getState().toast
  const root = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [loc, setLoc] = useState<{ url: string; dir: string } | null>(null)
  const [m, setM] = useState<StageModel | null>(null)
  const mRef = useRef<StageModel | null>(null)
  mRef.current = m
  const [reload, setReload] = useState(0)
  const html = useRef<string | null>(null)
  const undo = useRef<string[]>([])
  const redo = useRef<string[]>([])
  const [cut, setCut] = useState('Full')
  const [mode, setMode] = useState<'canvas' | 'script'>('canvas')
  const [record, setRecord] = useState(false)
  const [tab, setTab] = useState<'el' | 'beat' | 'talk'>('beat')
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const [ask, setAsk] = useState('')
  const askRef = useRef<HTMLInputElement>(null)
  const [outline, setOutline] = useState(false)
  const [inspector, setInspector] = useState(true)
  const [width, setWidth] = useState(1400)
  const compact = width < 1150
  useEffect(() => {
    const el = root.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  })
  useEffect(() => setOutline(width >= 1500), [width >= 1500])
  useEffect(() => setInspector(!compact), [compact])
  const [dropHot, setDropHot] = useState(false)
  const [versions, setVersions] = useState<{ ts: number; size: number }[] | null>(null)
  const [preview, setPreview] = useState<{ ts: number; html: string } | null>(null)
  const [beatMenu, setBeatMenu] = useState<{ n: string; x: number; y: number } | null>(null)
  const [insertOpen, setInsertOpen] = useState(false)
  const [directorOpen, setDirectorOpen] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [actual, setActual] = useState<Record<string, number>>({})
  useEffect(() => {
    // the last rehearsal's timings (saved by the presenter view); re-read when you come back to mille-X
    const load = (): void => void api<{ runs: { cut: string; beats: Record<string, number> }[] }>('stage:rehearsal', name).then((r) => setActual(r.runs[r.runs.length - 1]?.beats ?? {})).catch(() => {})
    load()
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [name])
  const startBeat = useRef<string | null>(null)
  const saveT = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingWrite = useRef<string | null>(null)
  const dragging = useStore((s) => s.dragging)
  const project = useData((s) => s.data?.project.slug)

  const send = (op: string, o: Record<string, unknown> = {}): void => frame.current?.contentWindow?.postMessage({ mx: 'op', op, ...o }, '*')

  // ---------------------------------------------------------------- open, save, undo
  useEffect(() => {
    let alive = true
    void api<{ url: string; dir: string }>('stage:open', name).then(async (r) => {
      if (!alive) return
      html.current = await api<string>('stage:read', name)
      setLoc(r)
    })
    void api('deck:watch', name)
    const off = window.millex?.on<string>('deck:changed', async (n) => {
      if (n !== name) return
      const now = await api<string>('stage:read', name)
      if (now === html.current) return
      if (html.current != null) undo.current.push(html.current)
      redo.current = []
      html.current = now
      reloadCanvas()
      toast('The talk changed on disk (Claude?) · reloaded · Ctrl+Z undoes it', 'info')
    })
    return () => {
      alive = false
      off?.()
      void api('deck:watch', null)
      flush()
      // P10.5.14: an autosave on close (after the last write), if it changed
      void api('deck:closed', name)
    }
  }, [name, project])

  const flush = (): void => {
    if (saveT.current) clearTimeout(saveT.current)
    saveT.current = null
    if (pendingWrite.current != null) {
      const h = pendingWrite.current
      pendingWrite.current = null
      void api('stage:write', name, h).catch((e) => toast(`Couldn't save: ${(e as Error).message}`, 'warn'))
    }
  }
  const save = (h: string): void => {
    if (html.current != null && h !== html.current) {
      undo.current.push(html.current)
      if (undo.current.length > 300) undo.current.shift()
      redo.current = []
    }
    html.current = h
    pendingWrite.current = h
    if (saveT.current) clearTimeout(saveT.current)
    saveT.current = setTimeout(flush, 250)
  }
  const reloadCanvas = (): void => {
    startBeat.current = mRef.current?.beat ?? startBeat.current
    setReload((k) => k + 1)
  }
  const restoreHtml = async (h: string): Promise<void> => {
    html.current = h
    pendingWrite.current = null
    await api('stage:write', name, h)
    reloadCanvas()
  }
  const doUndo = (): void => {
    const h = undo.current.pop()
    if (h == null || html.current == null) return toast('Nothing to undo', 'info')
    redo.current.push(html.current)
    void restoreHtml(h)
  }
  const doRedo = (): void => {
    const h = redo.current.pop()
    if (h == null || html.current == null) return
    undo.current.push(html.current)
    void restoreHtml(h)
  }

  // ---------------------------------------------------------------- messages from the canvas
  useEffect(() => {
    const onMsg = (e: MessageEvent): void => {
      if (!frame.current || e.source !== frame.current.contentWindow) return
      const d = e.data
      if (!d || d.mx !== 'stage') return
      switch (d.type) {
        case 'model': {
          const nm = d as StageModel
          setM(nm)
          if (nm.sel.length && mRef.current && nm.sel.join() !== mRef.current.sel.join()) setTab('el')
          if (!nm.sel.length && mRef.current?.sel.length) setTab('beat')
          break
        }
        case 'ready':
          send('toggle', { what: 'record', on: record })
          break
        case 'changed':
          save(d.html)
          break
        case 'view':
          setZoom(d.zoom)
          setM((x) => (x ? { ...x, view: d.view } : x))
          break
        case 'key':
          // keys the canvas didn't use go to the app's key dispatcher (commands, palette…)
          window.dispatchEvent(new KeyboardEvent('keydown', { key: d.key, code: d.code, ctrlKey: d.ctrl, shiftKey: d.shift, altKey: d.alt, bubbles: true, cancelable: true }))
          break
        case 'beatClick':
          goto(d.n)
          break
        case 'keyframe':
          patchPath((p) => {
            const b = p.beats.find((x) => +x.n === +d.n)
            if (!b) return
            const css = { ...(b.css ?? {}) }
            const cur = new Map<string, string>()
            for (const part of (css[d.id] ?? '').split(';')) {
              const i = part.indexOf(':')
              if (i > 0) cur.set(part.slice(0, i).trim(), part.slice(i + 1).trim())
            }
            for (const [k, v] of Object.entries(d.props as Record<string, string>)) if (v) cur.set(k, v)
            css[d.id] = [...cur].map(([k, v]) => `${k}:${v}`).join(';')
            b.css = css
          })
          break
        case 'image':
          void addImage({ bytes: d.bytes, ext: d.ext }, d.at)
          break
        case 'uri': {
          const p = pathFromUri(d.uri)
          if (p && IMG_EXT.test(p)) void addImage({ path: p }, d.at)
          else if (/^https?:/.test(d.uri)) send('add', { html: `<iframe class="el" src="${d.uri.replace(/"/g, '&quot;')}" style="border:0;border-radius:16px;background:#fff"></iframe>`, at: d.at, w: 1600, h: 900 })
          break
        }
        case 'toast':
          toast(d.text, 'info')
          break
        case 'editing':
          stageCtl.editing = !!d.on
          break
        case 'frameAdded': {
          // a new frame gets a scene beat that looks at it
          const mm = mRef.current
          if (!mm) break
          const cur = mm.beat
          const all = sortBeats(mm.path.beats)
          const nxt = all.find((b) => cur != null && +b.n > +cur)?.n ?? null
          const n = nextScene(cur, nxt)
          patchPath((p) => {
            p.beats.push({ n, view: d.id, label: 'New frame' })
            addToCut(p, n)
          })
          setTimeout(() => goto(n), 80)
          break
        }
      }
    }
    window.addEventListener('message', onMsg)
    return () => window.removeEventListener('message', onMsg)
  })

  // ---------------------------------------------------------------- path edits
  const patchPath = (fn: (p: Path) => void): void => {
    const mm = mRef.current
    if (!mm) return
    const p: Path = JSON.parse(JSON.stringify(mm.path))
    fn(p)
    p.beats = sortBeats(p.beats)
    setM({ ...mm, path: p })
    send('path', { path: p })
  }
  const patchBeat = (fn: (b: Beat) => void, n = mRef.current?.beat): void =>
    patchPath((p) => {
      const b = p.beats.find((x) => n != null && +x.n === +n)
      if (b) fn(b)
    })
  const addToCut = (p: Path, n: string): void => {
    if (cut !== 'Full' && Array.isArray(p.cuts[cut])) p.cuts[cut] = [...(p.cuts[cut] as string[]), n].sort((a, b) => +a - +b)
  }
  const goto = (n: string, instant = false): void => send('goto', { n, instant })
  const order = useMemo(() => (m ? cutOrder(m.path, cut) : []), [m?.path, cut])
  const step = (d: number): void => {
    if (!m) return
    const i = order.findIndex((n) => m.beat != null && +n === +m.beat)
    const n = order[Math.max(0, Math.min(order.length - 1, (i < 0 ? 0 : i) + d))]
    if (n) goto(n)
  }
  const nextGlobal = (): string | null => {
    const mm = mRef.current
    if (!mm || mm.beat == null) return mm?.path.beats[0]?.n ?? null
    return sortBeats(mm.path.beats).find((b) => +b.n > +mm.beat!)?.n ?? null
  }
  const addBuild = (): void => {
    const mm = mRef.current
    if (!mm) return
    const n = mm.beat == null ? '1' : between(mm.beat, nextGlobal())
    patchPath((p) => {
      p.beats.push({ n })
      addToCut(p, n)
    })
    setTimeout(() => goto(n), 60)
    toast(`Beat ${n} · a build: same camera. Show things from here with “Appear at ${n}”, or press C to move the camera`, 'info')
  }
  const addScene = (): void => {
    const mm = mRef.current
    if (!mm) return
    const n = nextScene(mm.beat, nextGlobal())
    const view = mm.sel.length === 1 ? mm.sel[0] : mm.view
    patchPath((p) => {
      p.beats.push({ n, view })
      addToCut(p, n)
    })
    setTimeout(() => goto(n), 60)
  }
  const setCamera = (): void => {
    const mm = mRef.current
    if (!mm || mm.beat == null) return addScene()
    const view = mm.sel.length === 1 ? mm.sel[0] : mm.view
    patchBeat((b) => {
      b.view = view
    })
    toast(`Beat ${mm.beat} now looks at ${viewLabel(view, mm)}`, 'ok')
  }
  const delBeat = (n = mRef.current?.beat): void => {
    const mm = mRef.current
    if (!mm || n == null) return
    const all = sortBeats(mm.path.beats)
    const i = all.findIndex((b) => +b.n === +n)
    patchPath((p) => {
      p.beats = p.beats.filter((b) => +b.n !== +n)
      for (const k of Object.keys(p.cuts)) if (Array.isArray(p.cuts[k])) p.cuts[k] = (p.cuts[k] as string[]).filter((x) => +x !== +n)
    })
    const to = all[i + 1] ?? all[i - 1]
    if (to) setTimeout(() => goto(to.n), 60)
  }
  /** Give beat `n` a new number (moving it); lifetimes that started/ended at it follow. */
  const renumber = (n: string, nn: string): void => {
    const mm = mRef.current
    if (!mm || +n === +nn) return
    if (mm.path.beats.some((b) => +b.n === +nn)) return toast(`There is already a beat ${nn}`, 'warn')
    patchPath((p) => {
      const b = p.beats.find((x) => +x.n === +n)
      if (b) b.n = nn
      for (const k of Object.keys(p.cuts)) if (Array.isArray(p.cuts[k])) p.cuts[k] = (p.cuts[k] as string[]).map((x) => (+x === +n ? nn : x)).sort((a, c) => +a - +c)
    })
    for (const e of mm.els) {
      if (e.in != null && +e.in === +n) send('attr', { id: e.id, name: 'data-in', value: nn })
      if (e.out != null && +e.out === +n) send('attr', { id: e.id, name: 'data-out', value: nn })
    }
    setTimeout(() => goto(nn), 80)
  }
  const moveBeat = (n: string, beforeIndex: number): void => {
    const o = order.filter((x) => +x !== +n)
    const idx = beforeIndex > order.findIndex((x) => +x === +n) ? beforeIndex - 1 : beforeIndex
    const a = o[idx - 1] ?? null
    const b = o[idx] ?? null
    const nn = a == null ? (b == null ? '1' : between(null, b) === '0' ? String(+b / 2) : between(String(Math.min(0, +b - 1)), b)) : between(a, b)
    renumber(n, nn)
    toast(`Moved: ${n} is now ${nn}`, 'ok')
  }
  const toggleInCut = (n: string, c = cut): void => {
    if (c === 'Full') return toast('Full has every beat. Make a cut (+ cut) to leave beats out', 'info')
    patchPath((p) => {
      const list = cutOrder(p, c)
      p.cuts[c] = list.some((x) => +x === +n) ? list.filter((x) => +x !== +n) : [...list, n].sort((a, b) => +a - +b)
    })
  }
  const newCut = (): void => {
    const mm = mRef.current
    if (!mm) return
    const nm = prompt('Name of the new cut (it starts as a copy of this one):', `${fmtTime(order.reduce((a, n) => a + planned(beatOf(mm.path, n)!), 0) * 0.5)} version`)
    if (!nm) return
    patchPath((p) => {
      p.cuts[nm] = [...order]
    })
    setCut(nm)
    toast(`Cut “${nm}” · right-click beats in the timeline to drop them`, 'ok')
  }

  // ---------------------------------------------------------------- images, drops
  const pathFromUri = (u: string): string | null => {
    const s = u.trim()
    if (s.startsWith('millex-file://local/')) return decodeURIComponent(s.slice('millex-file://local/'.length).split('?')[0])
    const mm = /^(?:file|vscode-file|vscode-remote):\/\/[^/]*\/(.+)$/.exec(s)
    if (mm) return decodeURIComponent(mm[1]).replace(/\//g, '\\').replace(/^([a-z])%3A/i, '$1:')
    if (/^[a-z]:[\\/]/i.test(s)) return s
    return null
  }
  const addImage = async (from: { path?: string; bytes?: Uint8Array; ext?: string }, at?: [number, number]): Promise<void> => {
    if (!loc) return
    const r = await api<{ src: string; live?: string; origin?: string; frozeOutside?: boolean }>('deck:image', name, from, true)
    const url = r.src.startsWith('/') ? new URL(loc.url).origin + r.src : loc.url + r.src
    const dims = await new Promise<{ w: number; h: number }>((ok) => {
      const im = new Image()
      im.onload = () => ok({ w: im.naturalWidth || 800, h: im.naturalHeight || 600 })
      im.onerror = () => ok({ w: 800, h: 600 })
      im.src = url
    })
    const k = Math.min(1, 1200 / dims.w, 800 / dims.h)
    const w = Math.round(dims.w * k)
    const h = Math.round(dims.h * k)
    send('add', { html: `<img class="el" src="${r.src}"${r.live ? ` data-live="${r.live}"` : ''}${r.origin ? ` data-origin="${r.origin}"` : ''} alt="" style="width:${w}px;height:${h}px;object-fit:contain">`, at, w, h })
    if (r.live) toast('Linked live: the talk shows the file as it is now (regenerate the figure and it updates)', 'info')
    else if (r.frozeOutside) toast('That file is outside your code / research folders, so it was copied into assets (frozen)', 'info')
  }
  const worldAt = (clientX: number, clientY: number): [number, number] | undefined => {
    const r = frame.current?.getBoundingClientRect()
    const v = mRef.current?.view
    if (!r || !v) return undefined
    return [v[0] + ((clientX - r.left) / r.width) * v[2], v[1] + ((clientY - r.top) / r.height) * v[3]]
  }
  const onDrop = async (e: React.DragEvent): Promise<void> => {
    e.preventDefault()
    setDropHot(false)
    const at = worldAt(e.clientX, e.clientY)
    const dt = e.dataTransfer
    const clipId = dt.getData('text/millex-clip')
    if (clipId) {
      const c = useData.getState().data?.shelf.find((x) => x.id === clipId)
      useStore.setState({ dragging: null })
      if (c?.tag === 'IMG' && c.locator) return addImage({ path: c.locator }, at)
      if (c) return send('add', { html: `<div class="el" style="font-size:44px;line-height:1.35">${c.text.replace(/[&<>]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[x]!)}</div>`, at, w: 1000 })
    }
    const files = [...dt.files]
    if (files.length) {
      for (const f of files) {
        if (!f.type.startsWith('image/') && !IMG_EXT.test(f.name)) continue
        const p = window.millex?.pathForFile(f)
        if (p) await addImage({ path: p }, at)
        else await addImage({ bytes: new Uint8Array(await f.arrayBuffer()), ext: f.name.split('.').pop() ?? 'png' }, at)
      }
      return
    }
    const uris = (dt.getData('text/uri-list') || dt.getData('resourceurls') || '').split(/[\r\n]+|","|^\["|"\]$/).filter(Boolean)
    for (const u of uris) {
      const p = pathFromUri(u)
      if (p && IMG_EXT.test(p)) return addImage({ path: p }, at)
    }
    const t = dt.getData('text/plain')
    if (t.trim()) send('add', { html: `<div class="el" style="font-size:44px;line-height:1.35">${t.trim().replace(/[&<>]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[x]!)}</div>`, at, w: 1000 })
  }
  useEffect(() => {
    // files dragged in from outside: show a drop layer over the canvas (the iframe can't see file paths)
    const on = (e: DragEvent): void => {
      if (e.dataTransfer?.types.some((t) => t === 'Files' || t === 'text/uri-list' || t === 'resourceurls')) setDropHot(true)
    }
    window.addEventListener('dragenter', on)
    return () => window.removeEventListener('dragenter', on)
  }, [])

  // ---------------------------------------------------------------- Claude (P10.6.11)
  const askClaude = async (request: string): Promise<void> => {
    if (!loc || !request.trim()) return
    const mm = mRef.current
    const where = [mm?.beat ? `the current beat is ${mm.beat}` : '', mm?.sel.length ? `selected: ${mm.sel.join(', ')}` : '', cut !== 'Full' ? `cut "${cut}"` : ''].filter(Boolean).join('; ')
    const full = `In the Stage talk "${loc.dir}\\index.html" (read STAGE.md in that folder first: it explains the format; never edit stage.js)${where ? ` — ${where}` : ''}: ${request.trim()}`
    const s = useStore.getState()
    const open = [...L.focusPanes(s.layout.focus), ...s.layout.left, ...s.layout.right]
    let copy = talkClaude.get(name)
    if (!copy || !open.includes(copy)) {
      copy = s.newCopy('claude', 'beside', { tab: 'code' })
      talkClaude.set(name, copy)
    } else {
      s.setCopy(copy, { tab: 'code' })
      s.openPane(copy, 'beside')
    }
    const r = await api<string>('claude:ask', `claude-code${copySuffix(copy)}`, full)
    toast(r === 'started' ? 'Claude Code started in this talk’s own session · the canvas reloads when it edits (Ctrl+Z undoes)' : 'Sent to this talk’s Claude Code session', 'ok')
    setAsk('')
  }
  const prefillAsk = (q: string): void => {
    setAsk(q)
    setTimeout(() => {
      askRef.current?.focus()
      askRef.current?.setSelectionRange(q.length, q.length)
    }, 30)
  }

  // ---------------------------------------------------------------- thumbnails for the timeline and script
  const pathKey = m ? JSON.stringify(m.path.beats.map((b) => [b.n, b.view, b.set, b.css])) : ''
  useEffect(() => {
    if (!m || !window.millex) return
    const t = setTimeout(() => {
      const beats = m.path.beats.map((b) => b.n)
      void api<Record<string, string>>('stage:thumbs', name, beats, 240).then(setThumbs).catch(() => {})
    }, 2500)
    return () => clearTimeout(t)
  }, [pathKey, reload, !!m])

  // ---------------------------------------------------------------- present, export, versions
  const present = (here: boolean, presenter = true): void => void api('stage:present', name, { cut, beat: here ? m?.beat ?? undefined : undefined, presenter })
  const openVersions = async (): Promise<void> => {
    flush()
    setVersions(await api<{ ts: number; size: number }[]>('stage:versions', name))
  }
  const showVersion = async (ts: number): Promise<void> => {
    if (!loc) return
    const h = await api<string>('stage:version', name, ts)
    setPreview({ ts, html: h.replace(/<head>/i, `<head><base href="${loc.url}">`) })
  }

  // ---------------------------------------------------------------- commands (keys, palette)
  const act = (a: StageAction): void => {
    switch (a) {
      case 'next': return step(1)
      case 'prev': return step(-1)
      case 'addBuild': return addBuild()
      case 'addScene': return addScene()
      case 'camera': return setCamera()
      case 'record': {
        const on = !record
        setRecord(on)
        send('toggle', { what: 'record', on })
        return toast(on ? `● Recording: moves and size changes go into beat ${m?.beat} (held from it on). R stops` : 'Recording off: changes edit the base layout', on ? 'warn' : 'info')
      }
      case 'script': return setMode((x) => (x === 'canvas' ? 'script' : 'canvas'))
      case 'read': return void api('stage:present', name, { cut, read: true })
      case 'present': return present(false)
      case 'presentHere': return present(true)
      case 'undo': return doUndo()
      case 'redo': return doRedo()
      case 'ask': return void setTimeout(() => askRef.current?.focus(), 0)
      case 'director': return setDirectorOpen(true)
      case 'frame': return send('frame', {})
      case 'text': return send('add', { html: BLOCKS.find((b) => b.id === 'text')!.html, w: 900, edit: true })
      case 'insert': return setInsertOpen(true)
      case 'interact': return send('toggle', { what: 'interact' })
      case 'ghosts': return send('toggle', { what: 'ghosts' })
      case 'path': return send('toggle', { what: 'path' })
      case 'fit': return send('zoom', { fit: true })
      case 'delBeat': return delBeat()
      case 'versions': return void openVersions()
    }
  }
  useEffect(() => {
    stageCtl.active = act
    stageCtl.root = root.current
    return () => {
      if (stageCtl.active === act) {
        stageCtl.active = null
        stageCtl.root = null
      }
    }
  })

  // ---------------------------------------------------------------- render
  if (!loc) return <div className="muted" style={{ padding: 20 }}>Opening the talk…</div>
  const src = `${loc.url}?mode=edit${startBeat.current ? `&beat=${encodeURIComponent(startBeat.current)}` : ''}&k=${reload}`
  const curBeat = m ? beatOf(m.path, m.beat) : undefined
  const ci = order.findIndex((n) => m?.beat != null && +n === +m.beat)
  return (
    <div className={`stg${compact ? ' compact' : ''}`} ref={root} data-spec-id="P10.6">
      <div className="stg-bar" data-spec-id="P10.6.1">
        <button className="btn sm ghost" onClick={onClose} title="Back to Outputs">←</button>
        <span className="stg-name" title={loc.dir}>{m?.path.title || m?.title || name.replace(/\.deck$/, '')}</span>
        <div className="seg">
          <button className={mode === 'canvas' ? 'on' : ''} onClick={() => setMode('canvas')} title="Canvas (Alt+S switches)">Canvas</button>
          <button className={mode === 'script' ? 'on' : ''} onClick={() => setMode('script')} title="The whole talk as a script (Alt+S)">Script</button>
        </div>
        <button className="btn sm" onClick={() => act('undo')} disabled={!undo.current.length} title="Undo (Ctrl+Z)">↶</button>
        <button className="btn sm" onClick={() => act('redo')} disabled={!redo.current.length} title="Redo (Ctrl+Y)">↷</button>
        <span className="stg-sep" />
        <Menu width={300} trigger={(o) => <button className="btn sm" onClick={o} title="Insert a block (Ctrl+I)">+ Insert ▾</button>}>
          {(close) => <InsertList onPick={(b) => { close(); send('add', { html: b.html, w: b.w, h: b.h, edit: b.edit }) }} onFrame={() => { close(); send('frame', {}) }} onImage={async () => { close(); const p = await api<string | null>('deck:pickImage'); if (p) void addImage({ path: p }) }} />}
        </Menu>
        <button className={`btn sm${record ? ' rec' : ''}`} onClick={() => act('record')} title="Record (R): moves and size changes go into this beat instead of the base layout, like auto-keying">● Rec</button>
        <span className="stg-sep" />
        <Menu width={330} trigger={(o) => <button className="btn sm" onClick={o} title="Director: recipes for Claude (Alt+D)">✦ Director ▾</button>}>
          {(close) => (
            <>
              {RECIPES.map((r) => (
                <div key={r.title} className="menu-item" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 1 }} onClick={() => { close(); prefillAsk(r.prompt({ beat: m?.beat ?? null, sel: m?.sel ?? [], cut })) }}>
                  <strong>{r.title}</strong>
                  <span className="muted" style={{ fontSize: 11 }}>{r.hint}</span>
                </div>
              ))}
            </>
          )}
        </Menu>
        <input
          ref={askRef}
          className="fld stg-ask"
          placeholder={m?.sel.length ? `Ask Claude about ${m.sel.join(', ')}…` : `Ask Claude about beat ${m?.beat ?? ''}… (Alt+A)`}
          value={ask}
          onChange={(e) => setAsk(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void askClaude(ask)
            if (e.key === 'Escape') (e.target as HTMLInputElement).blur()
          }}
        />
        <span className="grow" />
        <button className="btn sm" onClick={() => void openVersions()} title="Versions (Ctrl+Alt+H)">⟲ Versions</button>
        <Menu align="right" width={260} trigger={(o) => <button className="btn sm" onClick={o}>Export ▾</button>}>
          {(close) => (
            <>
              <div className="menu-item" onClick={async () => { close(); flush(); const p = await api<string>('stage:exportHtml', name); toast(`One file that presents anywhere: ${p.split(/[\\/]/).pop()}`, 'ok') }}><strong>Single HTML file</strong></div>
              <div className="menu-item" onClick={async () => { close(); flush(); toast('Making the handout (a picture of every beat + its script)…', 'info'); try { const p = await api<string>('stage:handout', name, cut); toast(`Handout written: ${p.split(/[\\/]/).pop()}`, 'ok') } catch (e) { toast(`Couldn't make the handout: ${(e as Error).message}`, 'warn') } }}>Handout PDF ({cut})</div>
              <div className="menu-item" title="Plays the cut in a window and records it (paced by your last rehearsal, or the script's timing). Leave the window visible until it closes." onClick={async () => { close(); flush(); toast(`Recording “${cut}” as a video: a window plays the talk; leave it visible until it closes`, 'info'); try { const p = await api<string>('stage:video', name, cut); toast(`Video written: ${p.split(/[\\/]/).pop()}`, 'ok') } catch (e) { toast(`Couldn't record: ${(e as Error).message}`, 'warn') } }}>Video (.webm, {cut})</div>
              <div className="menu-item" onClick={() => { close(); void api('stage:present', name, { cut, read: true }) }}>Read mode (the talk as an article)</div>
              <div className="menu-item" onClick={() => { close(); void api('deck:folder', name) }}>Open the folder</div>
            </>
          )}
        </Menu>
        <div className="stg-play">
          <button className="btn sm pri" onClick={() => present(false)} title="Present with presenter view (F5) · Shift+F5 from this beat">▶ Present</button>
          <Menu align="right" width={250} trigger={(o) => <button className="btn sm pri" onClick={o}>▾</button>}>
            {(close) => (
              <>
                <div className="menu-item" onClick={() => { close(); present(true) }}>From this beat <span className="muted">Shift+F5</span></div>
                <div className="menu-item" onClick={() => { close(); present(false, false) }}>Audience window only</div>
                <div className="menu-item" onClick={() => { close(); act('read') }}>Read mode</div>
              </>
            )}
          </Menu>
        </div>
      </div>
      <div className="stg-main">
        {outline && mode === 'canvas' && m && (
          <div className="stg-outline" data-spec-id="P10.6.2">
            <div className="stg-ohead">Beats <span className="muted">{cut}</span></div>
            {m.path.beats.map((b) => {
              const inCut = order.some((n) => +n === +b.n)
              return (
                <div key={b.n} className={`stg-orow${m.beat != null && +m.beat === +b.n ? ' on' : ''}${inCut ? '' : ' out'}${Number.isInteger(+b.n) ? ' scene' : ''}`} onClick={() => goto(b.n)} onContextMenu={(e) => { e.preventDefault(); setBeatMenu({ n: b.n, x: e.clientX, y: e.clientY }) }} title={b.say ?? ''}>
                  <b>{b.n}</b>
                  <span>{b.label || b.say?.slice(0, 40) || (b.view != null ? viewLabel(b.view, m) : '·')}</span>
                </div>
              )
            })}
            <div className="stg-ohead">Frames</div>
            {m.frames.map((f) => (
              <div key={f.id} className={`stg-orow${m.sel.includes(f.id) ? ' on' : ''}`} onClick={() => send('select', { ids: [f.id], fly: true })}>
                <span>▭ {f.label}</span>
              </div>
            ))}
          </div>
        )}
        <div className="stg-center">
          {mode === 'canvas' ? (
            <div className="stg-canvas" onDragOver={(e) => e.preventDefault()}>
              <iframe key={reload} ref={frame} src={src} className="stg-frame" title="Stage canvas" />
              {(dropHot || dragging) && (
                <div className="stg-drop" onDragOver={(e) => e.preventDefault()} onDragLeave={() => setDropHot(false)} onDrop={(e) => void onDrop(e)}>
                  <span>Drop to add · figures from your code or research folder stay live</span>
                </div>
              )}
              <div className="stg-tools">
                <button className="btn sm ghost" onClick={() => setOutline((x) => !x)} title="Outline">☰</button>
                <button className={`btn sm ghost${m?.interact ? ' on' : ''}`} onClick={() => act('interact')} title="Interact with live elements (I)">☝{compact ? '' : m?.interact ? ' Interacting' : ' Interact'}</button>
                <button className={`btn sm ghost${m?.ghosts ? ' on' : ''}`} onClick={() => act('ghosts')} title="Show hidden elements as ghosts (G)">◌{compact ? '' : ' Ghosts'}</button>
                <button className={`btn sm ghost${m?.showPath ? ' on' : ''}`} onClick={() => act('path')} title="Camera path (P)">⌁{compact ? '' : ' Path'}</button>
                <button className="btn sm ghost" onClick={() => act('fit')} title="Fit everything (Shift+1)">⤢{compact ? '' : ' Fit'}</button>
                <span className="stg-zoom">{Math.round(zoom * 100)}%</span>
                {(() => {
                  const ps = (m?.problems ?? []).filter((p) => p.level !== 'info')
                  if (!ps.length) return <span className="stg-ok" title="The doctor found no broken references">✓</span>
                  return (
                    <Menu width={420} trigger={(o) => <button className="btn sm ghost stg-warn" onClick={o} title="Problems in the talk">⚠ {ps.length}</button>}>
                      {(close) => (
                        <>
                          <div className="grp">Doctor · {ps.length} problem{ps.length > 1 ? 's' : ''}</div>
                          {ps.slice(0, 40).map((p, i) => (
                            <div key={i} className="menu-item" style={{ whiteSpace: 'normal', fontSize: 12, alignItems: 'flex-start' }} onClick={() => { close(); if (p.n) goto(p.n); else if (p.id) send('select', { ids: [p.id], fly: true }) }}>
                              <span style={{ color: p.level === 'error' ? 'var(--bad)' : '#F2A541' }}>{p.level === 'error' ? '●' : '▲'}</span>
                              <span>{p.msg}</span>
                            </div>
                          ))}
                          <div className="menu-item" onClick={() => { close(); prefillAsk('Fix the problems the doctor reports in this talk: ' + ps.map((p) => p.msg).join('; ')) }}><strong>Ask Claude to fix them…</strong></div>
                        </>
                      )}
                    </Menu>
                  )
                })()}
                <span className="grow" />
                {curBeat && (
                  <span className="stg-beatchip" title={curBeat.say ?? ''}>
                    beat <b>{curBeat.n}</b> {ci >= 0 ? `· ${ci + 1}/${order.length}` : '· not in this cut'} · camera: {viewLabel(curBeat.view, m)}
                  </span>
                )}
                <button className="btn sm" onClick={() => step(-1)} title="Previous beat (Alt+←)">‹</button>
                <button className="btn sm" onClick={() => step(1)} title="Next beat (Alt+→)">›</button>
                <button className="btn sm" onClick={setCamera} title="This beat's camera = what you see now, or the selected element (C)">◎{compact ? '' : ' Camera here'}</button>
                <button className="btn sm" onClick={addBuild} title="New beat after this one, same camera (Ctrl+Enter)">+ Build</button>
                <button className="btn sm" onClick={addScene} title="New scene: a whole-number beat looking at the current view (Ctrl+Shift+Enter)">+ Scene</button>
                <button className="btn sm ghost" onClick={() => setInspector((x) => !x)} title="Inspector">⚙</button>
              </div>
            </div>
          ) : m ? (
            <ScriptView m={m} cut={cut} thumbs={thumbs} patchPath={patchPath} onGo={(n) => goto(n, true)} ask={prefillAsk} />
          ) : null}
          {m && (
            <Timeline
              m={m}
              cut={cut}
              thumbs={thumbs}
              actual={actual}
              onCut={(c) => setCut(c)}
              onNewCut={newCut}
              onGo={(n) => goto(n)}
              onMove={moveBeat}
              onLife={(id, which, n) => send('attr', { id, name: which === 'in' ? 'data-in' : 'data-out', value: n })}
              onScrub={(pos) => (pos == null ? null : send('scrub', { pos }))}
              onSelectEl={(id) => send('select', { ids: [id], fly: false })}
              onBeatMenu={(n, x, y) => setBeatMenu({ n, x, y })}
              onAddBuild={addBuild}
            />
          )}
        </div>
        {inspector && m && mode === 'canvas' && (
          <Inspector m={m} tab={tab} setTab={setTab} record={record} send={send} patchPath={patchPath} patchBeat={patchBeat} setCamera={setCamera} ask={prefillAsk} onDelBeat={() => delBeat()} />
        )}
      </div>
      {beatMenu && m && (
        <div className="stg-ctx-veil" onClick={() => setBeatMenu(null)} onContextMenu={(e) => { e.preventDefault(); setBeatMenu(null) }}>
          <div className="popover stg-ctx" style={{ left: beatMenu.x, top: Math.min(beatMenu.y, window.innerHeight - 300) }} onClick={(e) => e.stopPropagation()}>
            <div className="grp">Beat {beatMenu.n}</div>
            <div className="menu-item" onClick={() => { goto(beatMenu.n); setBeatMenu(null) }}>Go to it</div>
            <div className="menu-item" onClick={() => { const nn = prompt(`New number for beat ${beatMenu.n} (decimals are fine: 2.5 sits between 2 and 3):`, beatMenu.n); if (nn && !isNaN(+nn)) renumber(beatMenu.n, String(+nn)); setBeatMenu(null) }}>Renumber (move)…</div>
            {cutNames(m.path).filter((c) => c !== 'Full').map((c) => {
              const inC = cutOrder(m.path, c).some((x) => +x === +beatMenu.n)
              return (
                <div key={c} className="menu-item" onClick={() => { toggleInCut(beatMenu.n, c); setBeatMenu(null) }}>{inC ? `Drop from “${c}”` : `Add to “${c}”`}</div>
              )
            })}
            <div className="menu-item" onClick={() => { setTab('beat'); goto(beatMenu.n); setBeatMenu(null) }}>Edit in the inspector</div>
            <div className="menu-item" style={{ color: 'var(--bad)' }} onClick={() => { delBeat(beatMenu.n); setBeatMenu(null) }}>Delete</div>
          </div>
        </div>
      )}
      {insertOpen && (
        <div className="stg-ctx-veil" onClick={() => setInsertOpen(false)}>
          <div className="popover stg-ctx" style={{ left: '50%', top: 90, transform: 'translateX(-50%)', width: 320 }} onClick={(e) => e.stopPropagation()}>
            <InsertList onPick={(b) => { setInsertOpen(false); send('add', { html: b.html, w: b.w, h: b.h, edit: b.edit }) }} onFrame={() => { setInsertOpen(false); send('frame', {}) }} onImage={async () => { setInsertOpen(false); const p = await api<string | null>('deck:pickImage'); if (p) void addImage({ path: p }) }} />
          </div>
        </div>
      )}
      {directorOpen && (
        <div className="stg-ctx-veil" onClick={() => setDirectorOpen(false)}>
          <div className="popover stg-ctx" style={{ left: '50%', top: 90, transform: 'translateX(-50%)', width: 360 }} onClick={(e) => e.stopPropagation()}>
            <div className="grp">Director · asks this talk’s Claude Code</div>
            {RECIPES.map((r) => (
              <div key={r.title} className="menu-item" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 1 }} onClick={() => { setDirectorOpen(false); prefillAsk(r.prompt({ beat: m?.beat ?? null, sel: m?.sel ?? [], cut })) }}>
                <strong>{r.title}</strong>
                <span className="muted" style={{ fontSize: 11 }}>{r.hint}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {versions && (
        <div className="stg-ver" data-spec-id="P10.6.10">
          <div className="stg-ver-list">
            <div className="row-flex" style={{ padding: '10px 12px' }}>
              <strong className="grow">Versions</strong>
              <button className="btn sm ghost" onClick={() => { setVersions(null); setPreview(null) }}>✕</button>
            </div>
            <div className="muted" style={{ fontSize: 11, padding: '0 12px 8px', lineHeight: 1.4 }}>A version is kept every time you start editing again after a pause (last 100), and before Claude’s edits land.</div>
            {versions.length === 0 && <div className="muted" style={{ padding: 12, fontSize: 12 }}>None yet.</div>}
            {versions.map((v) => (
              <div key={v.ts} className={`stg-orow${preview?.ts === v.ts ? ' on' : ''}`} onClick={() => void showVersion(v.ts)}>
                <span>{new Date(v.ts).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                <span className="muted" style={{ marginLeft: 'auto' }}>{Math.round(v.size / 1024)} KB</span>
              </div>
            ))}
          </div>
          <div className="stg-ver-view">
            {preview ? (
              <>
                <iframe srcDoc={preview.html} title="Version" />
                <div className="row-flex" style={{ padding: 10, gap: 8 }}>
                  <span className="muted grow">Click into the preview and use ← → to look through it.</span>
                  <button className="btn pri" onClick={() => { if (html.current) undo.current.push(html.current); void restoreHtml(preview.html.replace(/<base href="[^"]*">/, '')); setVersions(null); setPreview(null); toast('Restored · Ctrl+Z goes back', 'ok') }}>Restore this version</button>
                </div>
              </>
            ) : (
              <div className="muted" style={{ margin: 'auto' }}>Pick a version to preview it.</div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function InsertList({ onPick, onFrame, onImage }: { onPick: (b: (typeof BLOCKS)[number]) => void; onFrame: () => void; onImage: () => void }): ReactNode {
  return (
    <>
      <div className="grp">Insert at the centre of the view</div>
      <div className="menu-item" onClick={onFrame}><strong>Frame</strong><span className="muted" style={{ marginLeft: 'auto' }}>F · a new place + scene</span></div>
      <div className="menu-item" onClick={onImage}><strong>Image…</strong><span className="muted" style={{ marginLeft: 'auto' }}>live if in your folders</span></div>
      {BLOCKS.map((b) => (
        <div key={b.id} className="menu-item" onClick={() => onPick(b)}>
          <strong>{b.title}</strong>
          <span className="muted" style={{ marginLeft: 'auto', fontSize: 11 }}>{b.hint}</span>
        </div>
      ))}
    </>
  )
}
