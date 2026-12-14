// P5.1 · notes folders: real folders in notes\, moving notes and folders, Recently deleted keeping the folder, and the
// custom order (notes\.order.json).
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRootFolders, initConfig, writeConfig } from '../src/main/config.ts'
import { pageOf, subNotesOf } from '../src/shared/noteFiles.ts'
import { createNote, createNoteFolder, deleteNote, deleteNoteFolder, listNoteFolders, listNotes, listTrash, moveNote, moveNoteFolder, noteOrder, readNote, restoreNote, safeRel, setNoteOrder, writeNote } from '../src/main/data.ts'

const base = mkdtempSync(join(tmpdir(), 'mx-notefolders-'))
try {
  const research = join(base, 'research')
  initConfig(join(base, 'user'))
  writeConfig({ version: 1, roots: { researchRoot: research, codeRoot: join(base, 'code'), configuredAt: new Date().toISOString() } })
  createRootFolders(research, join(base, 'code'))
  const slug = 'phd'
  const notes = join(research, 'projects', slug, 'notes')
  mkdirSync(join(notes, 'images'), { recursive: true })
  mkdirSync(join(notes, '.trash'), { recursive: true })

  // paths never leave notes\
  assert.equal(safeRel('../../x/./a\\b.md'), 'x/a/b.md')
  assert.equal(safeRel('/'), '')

  const top = createNote(slug, 'Top idea')
  const m = createNoteFolder(slug, '', 'methods')
  assert.equal(m, 'methods')
  assert.equal(createNoteFolder(slug, '', 'methods'), 'methods 2', 'a name taken gets a number')
  assert.equal(createNoteFolder(slug, '', 'images'), 'images 2', 'images\\ is for pictures, not a notes folder')
  const inM = createNote(slug, 'Sparse obs', 'body', 'methods')
  assert.equal(inM, 'methods/sparse-obs.md')
  assert.match(readNote(slug, inM), /# Sparse obs/)
  createNoteFolder(slug, 'methods', 'deep')
  assert.deepEqual(listNoteFolders(slug), ['images 2', 'methods', 'methods 2', 'methods/deep'])
  assert.deepEqual(listNotes(slug).map((n) => n.name).sort(), ['methods/sparse-obs.md', 'top-idea.md'])
  assert.ok(listNotes(slug).every((n) => n.created && n.updated))

  // moving a note: into a folder, a name taken there gets -2
  writeNote(slug, 'methods/deep/top-idea.md', '# Other')
  assert.equal(moveNote(slug, top, 'methods/deep'), 'methods/deep/top-idea-2.md')
  assert.equal(moveNote(slug, 'methods/deep/top-idea-2.md', ''), 'top-idea-2.md', 'keeps its name when it is free')

  // moving a folder carries its custom order; not into itself
  setNoteOrder(slug, '', ['methods/', 'top-idea.md'])
  setNoteOrder(slug, 'methods', ['deep/', 'sparse-obs.md'])
  setNoteOrder(slug, 'methods/deep', ['top-idea.md'])
  assert.equal(moveNoteFolder(slug, 'methods', 'methods/deep/x'), 'methods', 'a folder never goes inside itself')
  assert.equal(moveNoteFolder(slug, 'methods', 'methods 2/methods'), 'methods 2/methods')
  assert.ok(existsSync(join(notes, 'methods 2', 'methods', 'deep', 'top-idea.md')))
  const o = noteOrder(slug)
  assert.deepEqual(o['methods 2/methods'], ['deep/', 'sparse-obs.md'])
  assert.deepEqual(o['methods 2/methods/deep'], ['top-idea.md'])
  assert.deepEqual(o[''], ['top-idea.md'], 'gone from where it was')
  assert.throws(() => moveNoteFolder(slug, 'images 2', 'methods 2'), /already there/)

  // Recently deleted keeps the folder; restoring makes it again if it's gone
  const n = 'methods 2/methods/sparse-obs.md'
  deleteNote(slug, n)
  assert.equal(listTrash(slug)[0].name, n)
  deleteNoteFolder(slug, 'methods 2')
  assert.ok(!existsSync(join(notes, 'methods 2')))
  assert.equal(listTrash(slug).length, 2, 'the folder\'s notes went to Recently deleted')
  const id = listTrash(slug).find((t) => t.name === n)!.id
  assert.equal(restoreNote(slug, id), n)
  assert.match(readFileSync(join(notes, 'methods 2', 'methods', 'sparse-obs.md'), 'utf8'), /body/)
  assert.ok(existsSync(join(notes, '.order.json')))

  // P5.1 · sub-notes: plan.md's are in plan/; moving the page takes them, never into themselves
  const plan = createNote(slug, 'Plan')
  const step = createNote(slug, 'Step one', '', subNotesOf(plan)!)
  assert.equal(step, 'plan/step-one.md')
  assert.equal(pageOf(step, (x) => listNotes(slug).some((m) => m.name === x)), 'plan.md')
  assert.equal(pageOf('methods 2/x.md', () => false), null, 'a plain folder is no page')
  assert.equal(moveNote(slug, plan, 'plan'), plan, 'not into its own sub-notes')
  createNoteFolder(slug, '', 'archive')
  assert.equal(moveNote(slug, plan, 'archive'), 'archive/plan.md')
  assert.ok(existsSync(join(notes, 'archive', 'plan', 'step-one.md')), 'its sub-notes went with it')
  assert.ok(!existsSync(join(notes, 'plan')))
  // a folder of that name already there: the page and its folder both get -2
  createNoteFolder(slug, '', 'plan')
  assert.equal(moveNote(slug, 'archive/plan.md', ''), 'plan-2.md')
  assert.ok(existsSync(join(notes, 'plan-2', 'step-one.md')))
  assert.equal(subNotesOf('x.py'), null)
  console.log('noteFolders: ok')
} finally {
  rmSync(base, { recursive: true, force: true })
}
