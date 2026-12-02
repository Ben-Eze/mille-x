// npm test — stored paths work on Windows and macOS alike (OneDrive sync between computers)
import assert from 'node:assert/strict'
import { storedToAbs, toPortable } from '../src/shared/paths.ts'

// Written on Windows ('\'), read on macOS.
assert.equal(storedToAbs('/Users/a/OneDrive/mille-x', 'papers\\hajij2022topological.pdf', '/'), '/Users/a/OneDrive/mille-x/papers/hajij2022topological.pdf')
// Written with '/', read on Windows.
assert.equal(storedToAbs('C:\\Users\\a\\OneDrive\\mille-x', 'papers/x.pdf', '\\'), 'C:\\Users\\a\\OneDrive\\mille-x\\papers\\x.pdf')
// Trailing separator on the root, nested folders, mixed separators.
assert.equal(storedToAbs('/r/', 'projects\\rom/notes/images\\a.png', '/'), '/r/projects/rom/notes/images/a.png')
// Absolute paths are kept as they are.
assert.equal(storedToAbs('/r', 'D:\\files\\a.pdf', '/'), 'D:\\files\\a.pdf')
assert.equal(storedToAbs('C:\\r', '/Users/a/b.pdf', '\\'), '/Users/a/b.pdf')
// New paths are stored with '/'.
assert.equal(toPortable('papers\\a.pdf'), 'papers/a.pdf')
assert.equal(toPortable('papers/a.pdf'), 'papers/a.pdf')
console.log('paths: ok')
