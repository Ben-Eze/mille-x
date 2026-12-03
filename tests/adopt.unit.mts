// P2 · local files: copied into papers/ so every computer that syncs the research root (OneDrive) can open them;
// items that still point outside the root are adopted on the computer that has the file.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRootFolders, initConfig, readConfig, writeConfig } from '../src/main/config.ts'
import { getItem, itemFile, newItem, putItem } from '../src/main/data.ts'
import { addLocalFile, adoptAllFiles, adoptFiles } from '../src/main/ingest.ts'
import { isAbs } from '../src/shared/paths.ts'

const base = mkdtempSync(join(tmpdir(), 'mx-adopt-'))
try {
  const research = join(base, 'research')
  initConfig(join(base, 'user'))
  writeConfig({ version: 1, roots: { researchRoot: research, codeRoot: join(base, 'code'), configuredAt: new Date().toISOString() } })
  createRootFolders(research, join(base, 'code'))
  const downloads = join(base, 'Downloads')
  mkdirSync(downloads)
  const pdf = join(downloads, 'GRL_Book.pdf')
  writeFileSync(pdf, '%PDF-1.4 test')

  // New: copied in, stored relative with '/', original left alone
  const it = addLocalFile(pdf)
  assert.ok(it.file && !isAbs(it.file) && it.file.startsWith('papers/'), it.file)
  assert.ok(existsSync(itemFile(it)!) && existsSync(pdf))
  // The same file again: the same item
  assert.equal(addLocalFile(pdf).id, it.id)

  // Old: referenced in place → adopted
  const old = putItem(newItem({ type: 'pdf', title: 'old', key: 'old', file: pdf }))
  const a = adoptFiles(old)
  assert.ok(a.file!.startsWith('papers/') && existsSync(itemFile(a)!), a.file)
  // Another computer's path: left as it is (adopted there)
  const mac = putItem(newItem({ type: 'pdf', title: 'mac', key: 'mac', file: '/Users/someone/Downloads/x.pdf' }))
  const win = putItem(newItem({ type: 'pdf', title: 'win', key: 'win', file: String.raw`C:\Users\someone\Downloads\x.pdf` }))
  // The GoodNotes export folder stays referenced (D1)
  const gn = join(base, 'GoodNotes')
  mkdirSync(gn)
  writeFileSync(join(gn, 'Notes.pdf'), '%PDF-1.4 gn')
  writeConfig({ ...readConfig(), goodnotesFolder: gn })
  const g = addLocalFile(join(gn, 'Notes.pdf'))
  assert.equal(g.file, join(gn, 'Notes.pdf'))
  adoptAllFiles()
  assert.equal(getItem(g.id)!.file, join(gn, 'Notes.pdf'))
  const otherOS = process.platform === 'win32' ? mac : win
  assert.equal(getItem(otherOS.id)!.file, otherOS.file)
  console.log('adopt: all passed')
} finally {
  rmSync(base, { recursive: true, force: true })
}
