// IPC for the data layer. Every mutation broadcasts a fresh ProjectData snapshot so all panes stay in sync.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron'
import type { Annotations, Clip, Item, MapState, SaveOptions, Theme, TrailEvent } from '@shared/types'
import * as D from './data'
import { detect, linkTitle, importBibtex, save, addLocalFile, adoptAllFiles, adoptFiles, fetchPdfFor, relinkFile, createBlankPdf, citeKey } from './ingest'
import type { PaperStyle } from '@shared/blankPdf'
import { mergeItems } from './dedupe'
import { watchResearchRoot } from './watch'
import { writeBib, toBibtex } from './bib'
import { log } from './logger'
import { indexDocs } from './search'
import { quiet } from './quiet'
import { extFor, guessType, NOTE_EXTS } from '@shared/noteFiles'

let indexTimer: ReturnType<typeof setTimeout> | null = null

export const DATA_CHANGED = 'data:changed'

export function broadcast(): void {
  try {
    const data = D.projectData()
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send(DATA_CHANGED, data)
    // Keep the search index in step with the files (debounced).
    if (indexTimer) clearTimeout(indexTimer)
    indexTimer = setTimeout(indexDocs, 800)
  } catch (e) {
    log('error', 'data', (e as Error).message)
  }
}

type Handler = (...args: never[]) => unknown

/** Handlers keyed by channel; the renderer calls them through millex.invoke(channel, ...args). */
export const dataHandlers: Record<string, Handler> = {
  'data:load': () => ({ data: D.projectData(), projects: D.listProjects() }),
  'data:projects': () => D.listProjects(),
  'macros:save': (scope: 'global' | 'project', m: Record<string, string>) => (D.writeMacros(scope, m), broadcast()),
  'project:switch': (slug: string) => (D.setCurrentProject(slug), broadcast()),
  'project:create': (name: string, size: 'Big' | 'Small', code: 'new' | 'none') => {
    const p = D.createProject(name, size)
    if (code === 'new') {
      const folder = join(D.codeRoot(), p.slug)
      mkdirSync(folder, { recursive: true })
      D.saveProject({ ...p, codeFolders: [folder] })
    }
    D.setCurrentProject(p.slug)
    broadcast()
    return p
  },
  'project:rename': (name: string) => {
    const p = D.currentProject()
    D.saveProject({ ...p, name })
    broadcast()
  },
  'project:linkCode': async () => {
    const r = await dialog.showOpenDialog({ properties: ['openDirectory'] })
    if (r.canceled) return
    const p = D.currentProject()
    D.saveProject({ ...p, codeFolders: [...new Set([...p.codeFolders, r.filePaths[0]])] })
    broadcast()
  },
  'project:themes': (themes: Theme[]) => {
    const p = D.currentProject()
    D.saveProject({ ...p, themes })
    broadcast()
  },

  'ingest:detect': (text: string) => detect(text),
  'ingest:linkTitle': (url: string) => linkTitle(url),
  'ingest:save': async (text: string, opts: SaveOptions) => {
    const it = await save(text, opts)
    broadcast()
    return it
  },
  'ingest:file': (path: string, opts: SaveOptions) => {
    const it = addLocalFile(path, opts)
    broadcast()
    return it
  },
  'ingest:pickFiles': async () => {
    const r = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'], filters: [{ name: 'Documents', extensions: ['pdf', 'md', 'txt'] }] })
    if (r.canceled) return []
    const out = r.filePaths.map((p) => addLocalFile(p))
    broadcast()
    return out
  },
  // P2.6 · blank paper to write on
  'ingest:blank': (style: PaperStyle, title?: string) => {
    const it = createBlankPdf(style, { title })
    broadcast()
    return it
  },
  'ingest:importBib': async () => {
    const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'BibTeX', extensions: ['bib'] }] })
    if (r.canceled) return 0
    const n = importBibtex(readFileSync(r.filePaths[0], 'utf8')).length
    broadcast()
    return n
  },

  'item:update': (id: string, patch: Partial<Item>) => {
    const it = D.updateItem(id, patch)
    broadcast()
    return it
  },
  /** P5.18: the item's citation key, giving it one first if it has none (a new paper to write on), so a note can point at it. */
  'item:ensureKey': (id: string) => {
    const it = D.getItem(id)
    if (!it) return null
    if (it.key) return it.key
    const key = citeKey(it.authors, it.year, it.title)
    D.updateItem(id, { key })
    broadcast()
    return key
  },
  'item:removeFromProject': (id: string) => (D.removeMember(D.currentProject().slug, id), broadcast()),
  'item:addToProject': (id: string) => (D.addMember(D.currentProject().slug, id), broadcast()),
  'item:file': (id: string) => {
    const it = D.getItem(id)
    if (!it) return null
    const a = adoptFiles(it) // a file outside the research root that this computer has: copy it in (OneDrive)
    if (a !== it) broadcast()
    return D.itemFile(a)
  },
  /** P2.5: merge a duplicate into the item kept (link + PDF become one item). */
  'item:merge': (keepId: string, dropId: string) => {
    const r = mergeItems(keepId, dropId)
    broadcast()
    return r
  },
  /** P2.5: fetch the PDF of an item saved as a link. */
  'item:fetchPdf': async (id: string) => {
    const it = await fetchPdfFor(id)
    broadcast()
    return it
  },
  /** The item's file isn't on this computer (added on another one, outside the research root). */
  'item:fileMissing': (id: string) => {
    const it = D.getItem(id)
    const f = it && D.itemFile(it)
    return !!f && !existsSync(f)
  },
  /** Pick the file for an item whose file is on another computer; it is copied into papers\. */
  'item:locate': async (id: string) => {
    const it = D.getItem(id)
    if (!it) return null
    const r = await dialog.showOpenDialog({ title: `Find ${it.title}`, properties: ['openFile'], filters: [{ name: 'Documents', extensions: ['pdf', 'md', 'txt'] }] })
    if (r.canceled) return null
    const out = relinkFile(it, r.filePaths[0])
    broadcast()
    return D.itemFile(out)
  },
  'item:showInFolder': (id: string) => {
    const it = D.getItem(id)
    const f = it && D.itemFile(it)
    if (f) shell.showItemInFolder(f)
    else if (it?.url) shell.openExternal(it.url)
  },
  'item:openExternal': (id: string) => {
    const it = D.getItem(id)
    const f = it && D.itemFile(it)
    if (f) shell.openPath(f)
    else if (it?.url) shell.openExternal(it.url)
  },

  // P3.5 · transcripts live next to web snapshots: <research root>\web\<item>	ranscript.json
  'item:transcript:save': (id: string, lines: { t: number; text: string }[]) => {
    const dir = join(D.researchRoot(), 'web', id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'transcript.json'), JSON.stringify(lines))
    return true
  },
  'item:transcript:get': (id: string) => {
    try {
      return JSON.parse(readFileSync(join(D.researchRoot(), 'web', id, 'transcript.json'), 'utf8'))
    } catch {
      return null
    }
  },
  // P2.3 / P4.8: only the renderer's openItem sends this (ingest logs saves directly), so it also stamps Last opened.
  'trail:add': (e: Omit<TrailEvent, 't'>) => (D.addTrail(D.currentProject().slug, e), D.markOpened(e.item), broadcast()),

  'shelf:add': (c: Omit<Clip, 'id' | 'created'>) => {
    const clip = D.addClip(D.currentProject().slug, c)
    broadcast()
    return clip
  },
  'shelf:update': (id: string, patch: Partial<Clip>) => {
    const slug = D.currentProject().slug
    D.saveShelf(slug, D.shelf(slug).map((c) => (c.id === id ? { ...c, ...patch } : c)))
    broadcast()
  },
  'shelf:remove': (id: string) => {
    const slug = D.currentProject().slug
    D.saveShelf(slug, D.shelf(slug).filter((c) => c.id !== id))
    broadcast()
  },

  'map:save': (m: MapState) => (D.saveMap(D.currentProject().slug, m), broadcast()),

  'notes:read': (name: string) => D.readNote(D.currentProject().slug, name),
  'notes:write': (name: string, text: string) => (D.writeNote(D.currentProject().slug, name, text), broadcast()),
  'notes:create': (title: string, body?: string, folder?: string) => {
    const n = D.createNote(D.currentProject().slug, title, body, folder)
    broadcast()
    return n
  },
  'notes:delete': (name: string) => (D.deleteNote(D.currentProject().slug, name), broadcast()),
  // P5.1 · folders, moving notes between them, and the custom order (Sort by › Custom)
  'notes:mkdir': (parent: string, name: string) => {
    const f = D.createNoteFolder(D.currentProject().slug, parent, name)
    broadcast()
    return f
  },
  'notes:moveFolder': (from: string, to: string) => {
    const f = D.moveNoteFolder(D.currentProject().slug, from, to)
    broadcast()
    return f
  },
  'notes:deleteFolder': (folder: string) => (D.deleteNoteFolder(D.currentProject().slug, folder), broadcast()),
  'notes:move': (name: string, folder: string) => {
    const n = D.moveNote(D.currentProject().slug, name, folder)
    broadcast()
    return n
  },
  'notes:setOrder': (folder: string, entries: string[]) => (D.setNoteOrder(D.currentProject().slug, folder, entries), broadcast()),
  'notes:dismissTodo': (key: string) => (D.dismissTodo(D.currentProject().slug, key), broadcast()),
  // P5.16 · files beside notes: new (code, CSV), pasted, from the computer (copied or linked), renamed, link settings
  'notes:newFile': (folder: string, file: string, content?: string) => {
    const n = D.createNoteFile(D.currentProject().slug, folder, file, content ?? '')
    broadcast()
    return n
  },
  'notes:paste': async (folder: string, lang?: string) => {
    const slug = D.currentProject().slug
    const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')
    // a picture first (a screenshot, an image copied from a page), unless a language was picked for the text
    let png: Uint8Array | null = null
    if (!lang) {
      for (const it of await clipboard.read().catch(() => [])) {
        const t = it.types.find((x) => x === 'image/png')
        if (t) png = new Uint8Array(await ((await it.getType(t)) as Blob).arrayBuffer())
      }
    }
    let name: string
    if (png) name = D.createNoteFile(slug, folder, `pasted-${stamp}.png`, png)
    else {
      const text = await clipboard.readText()
      if (!text.trim()) return { error: 'The clipboard is empty' }
      const type = lang ?? guessType(text)
      if (!type) return { ask: true } // which language? the menu asks
      name = D.createNoteFile(slug, folder, `pasted-${stamp}.${extFor(type)}`, text)
    }
    broadcast()
    return { name }
  },
  'notes:pickFiles': async (folder: string, how: 'copy' | 'link', write?: boolean) => {
    let files: string[]
    if (quiet) files = (process.env.MILLEX_PICK_FILES ?? '').split('|').filter(Boolean) // --hidden: no dialog
    else {
      const win = BrowserWindow.getFocusedWindow()
      const opts = { title: how === 'link' ? 'Link files into Notes' : 'Add files to Notes', filters: [{ name: 'Notes, code, CSV, pictures', extensions: NOTE_EXTS }], properties: ['openFile' as const, 'multiSelections' as const] }
      const r = await (win ? dialog.showOpenDialog(win, opts) : dialog.showOpenDialog(opts))
      files = r.canceled ? [] : r.filePaths
    }
    const slug = D.currentProject().slug
    const names = files.map((f) => D.addNoteFile(slug, folder, f, how, write))
    if (names.length) broadcast()
    return names
  },
  'notes:rename': (name: string, title: string) => {
    const n = D.renameNote(D.currentProject().slug, name, title)
    broadcast()
    return n
  },
  'notes:renameFile': (name: string, typed: string) => {
    const n = D.renameNoteFile(D.currentProject().slug, name, typed)
    broadcast()
    return n
  },
  'notes:linkWrite': (name: string, write: boolean) => (D.setNoteLinkWrite(D.currentProject().slug, name, write), broadcast()),
  'notes:unlink': (name: string) => {
    const n = D.unlinkNoteFile(D.currentProject().slug, name)
    broadcast()
    return n
  },
  'notes:trash': () => D.listTrash(D.currentProject().slug),
  'notes:trashRead': (id: string) => D.readTrashed(D.currentProject().slug, id),
  'notes:restore': (id: string) => {
    const n = D.restoreNote(D.currentProject().slug, id)
    broadcast()
    return n
  },
  'notes:purge': (id: string) => (D.purgeNote(D.currentProject().slug, id), broadcast()),
  'notes:saveImage': (bytes: Uint8Array, ext: string) => D.saveNoteImage(D.currentProject().slug, bytes, ext),
  // every note and text file (P5.16: code, CSV; not pictures) with its text; a linked file that can't be read: none
  'notes:all': () => {
    const slug = D.currentProject().slug
    const text = (n: string): string => {
      try {
        return D.readNote(slug, n)
      } catch {
        return ''
      }
    }
    return D.listNotes(slug).filter((n) => n.kind !== 'image').map((n) => ({ ...n, text: text(n.name) }))
  },

  'ann:get': (id: string) => D.annotations(id),
  // The laptop's Reader edits highlights (and notes) only: the ink and page objects drawn on the iPad are kept as they
  // are on disk, never replaced by the copy the Reader loaded earlier (which can be stale and would bring back what
  // was erased on the iPad, or drop what was just drawn there).
  'ann:save': (id: string, a: Annotations) => {
    const cur = D.annotations(id)
    return D.saveAnnotations(id, { ...a, ink: cur.ink, objects: cur.objects })
  },

  'bib:export': () => {
    const d = D.projectData()
    const p = writeBib(d.project.slug, d.items)
    broadcast()
    return p
  },
  'bib:text': () => toBibtex(D.projectData().items),

  'clipboard:read': () => clipboard.readText(),
  'clipboard:write': (t: string) => clipboard.writeText(t),
  'shell:openPath': (p: string) => shell.openPath(p),
  'shell:openExternal': (u: string) => {
    if (/^https?:\/\//.test(u)) shell.openExternal(u)
  }
}

export function registerDataIpc(): void {
  for (const [ch, fn] of Object.entries(dataHandlers)) {
    ipcMain.handle(ch, async (_e, ...args) => {
      try {
        return await (fn as (...a: unknown[]) => unknown)(...args)
      } catch (e) {
        log('error', 'IPC', `${ch}: ${(e as Error).message}`, { stack: (e as Error).stack })
        throw e
      }
    })
  }
  // PR: what OneDrive syncs in from the other computer shows up without a restart
  watchResearchRoot(broadcast)
  // Items still pointing outside the research root: copy the ones this computer has into papers\ (OneDrive).
  setTimeout(() => {
    try {
      const n = adoptAllFiles()
      if (n) {
        log('info', 'O2', `${n} item file(s) copied into papers/ so every computer can open them`)
        broadcast()
      }
    } catch (e) {
      log('warn', 'O2', `adopting files: ${(e as Error).message}`)
    }
  }, 4000)
}
