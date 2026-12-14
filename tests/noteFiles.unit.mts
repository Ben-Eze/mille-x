// P5.16 · files beside notes: what a file is, the type of pasted text, renaming keeps the type; new / copied / linked
// files in notes\ (a linked one reads and, only when allowed, writes the file on disk), Recently deleted, unlinking.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { guessType, kindOf, renamed, splitName } from '../src/shared/noteFiles.ts'
import { createRootFolders, initConfig, writeConfig } from '../src/main/config.ts'
import { addNoteFile, createNoteFile, deleteNote, listNotes, listTrash, noteLinkTarget, readNote, renameNoteFile, restoreNote, setNoteLinkWrite, unlinkNoteFile, writeNote } from '../src/main/data.ts'

// what a file is
assert.deepEqual(kindOf('a/fit.py'), { kind: 'code', lang: 'python' })
assert.deepEqual(kindOf('fit.py.link'), { kind: 'code', lang: 'python' })
assert.deepEqual(kindOf('run.yml'), { kind: 'code', lang: 'yaml' })
assert.deepEqual(kindOf('paper.tex'), { kind: 'code', lang: 'latex' })
assert.equal(kindOf('plot.SVG')?.kind, 'image')
assert.equal(kindOf('data.csv')?.kind, 'csv')
assert.equal(kindOf('idea.md')?.kind, 'note')
assert.equal(kindOf('notes.docx'), null)
assert.equal(kindOf('.order.json')?.kind, 'code') // hidden files are left out by the list, not here
assert.deepEqual(splitName('fit.py.link'), ['fit', '.py.link'])
assert.deepEqual(splitName('fit'), ['fit', ''])
// renaming keeps the type
assert.equal(renamed('untitled.py', 'fit'), 'fit.py')
assert.equal(renamed('untitled.py', 'fit.json'), 'fit.json')
assert.equal(renamed('data.csv.link', 'runs'), 'runs.csv.link')
assert.equal(renamed('data.csv.link', 'runs.csv'), 'runs.csv.link')
assert.equal(renamed('a.py', 'b.docx'), 'b.docx.py')
// pasted text
assert.equal(guessType('{"a": 1}'), 'json')
assert.equal(guessType('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'svg')
assert.equal(guessType('<div>hi</div>'), 'html')
assert.equal(guessType('\\documentclass{article}'), 'latex')
assert.equal(guessType('#include <vector>\nint main() {}'), 'cpp')
assert.equal(guessType('import numpy as np\nx = 1'), 'python')
assert.equal(guessType('const x = 1'), 'javascript')
assert.equal(guessType('a,b\n1,2\n3,4'), 'csv')
assert.equal(guessType('name: l96\nsteps: 40'), 'yaml')
assert.equal(guessType('just some words'), null)

const base = mkdtempSync(join(tmpdir(), 'mx-notefiles-'))
try {
  const research = join(base, 'research')
  const code = join(base, 'code')
  initConfig(join(base, 'user'))
  writeConfig({ version: 1, roots: { researchRoot: research, codeRoot: code, configuredAt: new Date().toISOString() } })
  createRootFolders(research, code)
  const slug = 'phd'
  const notes = join(research, 'projects', slug, 'notes')
  mkdirSync(notes, { recursive: true })

  // new and pasted files; a name taken gets -2
  assert.equal(createNoteFile(slug, '', 'untitled.py', 'x = 1'), 'untitled.py')
  assert.equal(createNoteFile(slug, '', 'untitled.py'), 'untitled-2.py')
  assert.throws(() => createNoteFile(slug, '', 'a.docx'), /can't show/)
  const png = createNoteFile(slug, 'figs', 'plot.png', new Uint8Array([137, 80, 78, 71]))
  assert.equal(png, 'figs/plot.png')
  const metas = listNotes(slug)
  assert.equal(metas.find((n) => n.name === 'untitled.py')?.title, 'untitled.py')
  assert.equal(metas.find((n) => n.name === 'untitled.py')?.lang, 'python')
  assert.equal(metas.find((n) => n.name === png)?.kind, 'image')
  assert.equal(readNote(slug, png), '', 'pictures have no text')

  // rename keeps the type
  assert.equal(renameNoteFile(slug, 'untitled.py', 'fit'), 'fit.py')
  assert.equal(readNote(slug, 'fit.py'), 'x = 1')

  // from the computer: a copy (frozen) …
  const outside = join(base, 'elsewhere')
  mkdirSync(outside)
  writeFileSync(join(outside, 'runs.csv'), 'a,b\n1,2\n')
  assert.equal(addNoteFile(slug, '', join(outside, 'runs.csv'), 'copy'), 'runs.csv')
  writeFileSync(join(outside, 'runs.csv'), 'a,b\n1,2\n3,4\n')
  assert.equal(readNote(slug, 'runs.csv'), 'a,b\n1,2\n', 'a copy stays as it was')
  // … or linked: follows the file; read-only unless allowed
  const link = addNoteFile(slug, '', join(outside, 'runs.csv'), 'link')
  assert.equal(link, 'runs.csv.link')
  assert.equal(readNote(slug, link), 'a,b\n1,2\n3,4\n')
  const lm = listNotes(slug).find((n) => n.name === link)!
  assert.equal(lm.title, 'runs.csv')
  assert.equal(lm.kind, 'csv')
  assert.equal(lm.link?.write, false)
  assert.throws(() => writeNote(slug, link, 'x'), /read-only/)
  setNoteLinkWrite(slug, link, true)
  writeNote(slug, link, 'a,b\n9,9\n')
  assert.equal(readFileSync(join(outside, 'runs.csv'), 'utf8'), 'a,b\n9,9\n', 'edits go to the file on disk')
  // inside the code root it's kept relative to it (works on the other computer)
  mkdirSync(join(code, 'l96'), { recursive: true })
  writeFileSync(join(code, 'l96', 'train.py'), 'print(1)')
  const cl = addNoteFile(slug, '', join(code, 'l96', 'train.py'), 'link', true)
  const stored = JSON.parse(readFileSync(join(notes, cl), 'utf8'))
  assert.deepEqual([stored.root, stored.rel, stored.write], ['code', 'l96/train.py', true])
  assert.equal(noteLinkTarget(slug, cl), join(code, 'l96', 'train.py'))
  // a linked file that's gone: listed, marked missing
  rmSync(join(code, 'l96', 'train.py'))
  assert.equal(listNotes(slug).find((n) => n.name === cl)?.link?.missing, true)
  // unlink: a copy of it as it is now
  assert.equal(unlinkNoteFile(slug, link), 'runs-2.csv')
  assert.equal(readNote(slug, 'runs-2.csv'), 'a,b\n9,9\n')
  assert.ok(!listNotes(slug).some((n) => n.name === link))

  // Recently deleted takes files too, and gives them back in their folder
  deleteNote(slug, png)
  const t = listTrash(slug).find((x) => x.name === png)!
  assert.equal(t.title, 'plot.png')
  assert.equal(restoreNote(slug, t.id), png)
  console.log('noteFiles: ok')
} finally {
  rmSync(base, { recursive: true, force: true })
}
