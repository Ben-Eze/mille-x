import assert from 'node:assert/strict'
import { relinkNote, retitle } from '../src/shared/noteFiles.ts'

assert.equal(retitle('# Old plan\n\nbody', 'New plan'), '# New plan\n\nbody')
assert.equal(retitle('\n## Old\nx', ' Two  words '), '\n## Two words\nx')
assert.equal(retitle('Plain first line\nmore', 'Renamed'), 'Renamed\nmore')
assert.equal(retitle('', 'T'), '# T\n')
assert.equal(retitle('# Keep', '  '), '# Keep')
assert.equal(relinkNote('see [[Old plan]] and [[old plan|the plan]]', 'Old plan', 'New plan'), 'see [[New plan]] and [[New plan|the plan]]')
assert.equal(relinkNote('[[Old plan B]] only', 'Old plan', 'New'), null)
assert.equal(relinkNote('```\n[[Old]]\n```\n[[Old]]', 'Old', 'New'), '```\n[[Old]]\n```\n[[New]]')
assert.equal(relinkNote('a (b) [[A (draft)]]', 'A (draft)', 'A'), 'a (b) [[A]]')
console.log('note rename: all passed')
