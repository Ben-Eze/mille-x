// PR.5 · merge a small project into a big one, undoably. The small project's items join the big one and appear as
// one labelled theme on its map; notes and outputs move across (prefixed with the small project's name); trails,
// clips, threads, links and code folders carry over; the small project is archived in projects\_archived\ with a
// manifest recording exactly what changed, so Undo restores both projects.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ipcMain } from 'electron'
import type { Project, Theme } from '@shared/types'
import * as D from './data'
import { writeJsonAtomic } from './config'
import { broadcast } from './ipc-data'
import { log } from './logger'

interface Manifest {
  small: string
  smallName: string
  big: string
  at: string
  addedMembers: string[]
  theme: Theme
  themed: string[]
  movedNotes: [string, string][]
  movedOutputs: [string, string][]
  trailTimes: string[]
  clipIds: string[]
  threadIds: string[]
  linkCount: number
  addedCodeFolders: string[]
}

const projectsDir = (): string => join(D.researchRoot(), 'projects')
const archiveDir = (): string => join(projectsDir(), '_archived')

export function previewMerge(small: string, big: string): { items: number; shared: number; notes: number; outputs: number; trails: number; clips: number } {
  const s = D.getProject(small)
  const b = D.getProject(big)
  return {
    items: s.members.length,
    shared: s.members.filter((m) => b.members.includes(m)).length,
    notes: D.listNotes(small).length,
    outputs: D.listOutputs(small).length,
    trails: D.trails(small).length,
    clips: D.shelf(small).length
  }
}

export function mergeProject(small: string, big: string): Manifest {
  if (small === big) throw new Error('Pick two different projects')
  const s = D.getProject(small)
  const b = D.getProject(big)
  const theme: Theme = { id: `merged-${s.slug}`, name: s.name, colour: 'rgba(181,156,255,.08)' }
  const addedMembers = s.members.filter((m) => !b.members.includes(m))
  const addedCodeFolders = s.codeFolders.filter((f) => !b.codeFolders.includes(f))

  // Notes and outputs: move files across, prefixed so nothing collides.
  const moveAll = (from: string, to: string): [string, string][] => {
    const out: [string, string][] = []
    if (!existsSync(from)) return out
    mkdirSync(to, { recursive: true })
    for (const f of readdirSync(from)) {
      const src = join(from, f)
      let name = `${s.slug}--${f}`
      let i = 2
      while (existsSync(join(to, name))) name = `${s.slug}--${i++}-${f}`
      renameSync(src, join(to, name))
      out.push([f, name])
    }
    return out
  }
  const movedNotes = moveAll(join(projectsDir(), small, 'notes'), join(projectsDir(), big, 'notes'))
  const movedOutputs = moveAll(join(projectsDir(), small, 'outputs'), join(projectsDir(), big, 'outputs'))

  // Trails and clips append; threads and links carry over; the small project's items get its theme on the big map.
  const smallTrails = D.trails(small)
  writeJsonAtomic(join(projectsDir(), big, 'trails.json'), [...D.trails(big), ...smallTrails])
  const smallClips = D.shelf(small)
  D.saveShelf(big, [...smallClips, ...D.shelf(big)])
  const sm = D.mapState(small)
  const bm = D.mapState(big)
  const themed = s.members.filter((m) => !bm.themeOf?.[m])
  D.saveMap(big, {
    ...bm,
    threads: [...bm.threads, ...sm.threads.map((t) => ({ ...t, name: `${s.name} · ${t.name}` }))],
    links: [...bm.links, ...sm.links],
    themeOf: { ...(bm.themeOf ?? {}), ...Object.fromEntries(themed.map((m) => [m, theme.id])) }
  })
  D.saveProject({ ...b, members: [...b.members, ...addedMembers], codeFolders: [...b.codeFolders, ...addedCodeFolders], themes: [...b.themes, theme] })

  // Archive the small project with a manifest for Undo.
  const manifest: Manifest = {
    small,
    smallName: s.name,
    big,
    at: new Date().toISOString(),
    addedMembers,
    theme,
    themed,
    movedNotes,
    movedOutputs,
    trailTimes: smallTrails.map((t) => t.t),
    clipIds: smallClips.map((c) => c.id),
    threadIds: sm.threads.map((t) => t.id),
    linkCount: sm.links.length,
    addedCodeFolders
  }
  mkdirSync(archiveDir(), { recursive: true })
  const dest = join(archiveDir(), small)
  renameSync(join(projectsDir(), small), dest)
  writeJsonAtomic(join(dest, 'merge-manifest.json'), manifest)
  D.setCurrentProject(big)
  log('info', 'PR.5', `merged ${small} into ${big} (${addedMembers.length} new items, ${movedNotes.length} notes)`)
  return manifest
}

export function undoMerge(small: string): void {
  const dir = join(archiveDir(), small)
  const m = JSON.parse(readFileSync(join(dir, 'merge-manifest.json'), 'utf8')) as Manifest
  const big = D.getProject(m.big)
  // Put the files back.
  const moveBack = (pairs: [string, string][], from: string, to: string): void => {
    mkdirSync(to, { recursive: true })
    for (const [orig, moved] of pairs) if (existsSync(join(from, moved))) renameSync(join(from, moved), join(to, orig))
  }
  moveBack(m.movedNotes, join(projectsDir(), m.big, 'notes'), join(dir, 'notes'))
  moveBack(m.movedOutputs, join(projectsDir(), m.big, 'outputs'), join(dir, 'outputs'))
  // Remove what was added to the big project.
  const times = new Set(m.trailTimes)
  writeJsonAtomic(join(projectsDir(), m.big, 'trails.json'), D.trails(m.big).filter((t) => !times.has(t.t)))
  const clips = new Set(m.clipIds)
  D.saveShelf(m.big, D.shelf(m.big).filter((c) => !clips.has(c.id)))
  const bm = D.mapState(m.big)
  const threadIds = new Set(m.threadIds)
  const themeOf = { ...(bm.themeOf ?? {}) }
  for (const id of m.themed) if (themeOf[id] === m.theme.id) delete themeOf[id]
  const restoredMap = { ...bm, threads: bm.threads.filter((t) => !threadIds.has(t.id)), links: bm.links.slice(0, Math.max(0, bm.links.length - m.linkCount)), themeOf }
  if (!Object.keys(themeOf).length) delete (restoredMap as { themeOf?: unknown }).themeOf
  D.saveMap(m.big, restoredMap)
  const added = new Set(m.addedMembers)
  const codeAdded = new Set(m.addedCodeFolders)
  const restored: Project = { ...big, members: big.members.filter((x) => !added.has(x)), codeFolders: big.codeFolders.filter((f) => !codeAdded.has(f)), themes: big.themes.filter((t) => t.id !== m.theme.id) }
  D.saveProject(restored)
  // Bring the small project back.
  rmSync(join(dir, 'merge-manifest.json'), { force: true })
  renameSync(dir, join(projectsDir(), small))
  D.setCurrentProject(small)
  log('info', 'PR.5', `undid merge of ${small} into ${m.big}`)
}

export function archivedMerges(): { slug: string; name: string; into: string; at: string }[] {
  if (!existsSync(archiveDir())) return []
  return readdirSync(archiveDir())
    .filter((d) => existsSync(join(archiveDir(), d, 'merge-manifest.json')))
    .map((d) => {
      const m = JSON.parse(readFileSync(join(archiveDir(), d, 'merge-manifest.json'), 'utf8')) as Manifest
      return { slug: d, name: m.smallName, into: m.big, at: m.at }
    })
}

export function registerMerge(): void {
  ipcMain.handle('project:mergePreview', (_e, small: string, big: string) => previewMerge(small, big))
  ipcMain.handle('project:merge', (_e, small: string, big: string) => {
    const m = mergeProject(small, big)
    broadcast()
    return m
  })
  ipcMain.handle('project:undoMerge', (_e, small: string) => {
    undoMerge(small)
    broadcast()
  })
  ipcMain.handle('project:archived', () => archivedMerges())
}
