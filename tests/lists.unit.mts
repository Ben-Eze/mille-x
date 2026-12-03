// npm test — lists in notes (P5.2): Enter / Tab / Shift+Tab / Backspace on bullets, tasks, 1. a) i) lists.
// Each case: the note with the cursor at "|", a key, and the note expected after (cursor at "|").
import assert from 'node:assert/strict'
import { EditorSelection, EditorState, type TransactionSpec } from '@codemirror/state'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { backspaceSpec, enterSpec, indentSpec, outdentSpec } from '../src/renderer/src/components/notesLists.ts'

const keys = { Enter: enterSpec, Tab: indentSpec, 'Shift+Tab': outdentSpec, Backspace: backspaceSpec }

function press(before: string, key: keyof typeof keys): string | null {
  const at = before.indexOf('|')
  const state = EditorState.create({ doc: before.replace('|', ''), selection: EditorSelection.cursor(at), extensions: markdown({ base: markdownLanguage }) })
  const spec = keys[key](state) as TransactionSpec | null
  if (!spec) return null
  const s = state.update(spec).state
  const h = s.selection.main.head
  return s.doc.sliceString(0, h) + '|' + s.doc.sliceString(h)
}

let n = 0
function check(name: string, before: string, key: keyof typeof keys, after: string | null): void {
  n++
  assert.equal(press(before, key), after, name)
}

// Bullets: Enter continues; Enter on the empty bullet ends the list (no blank line, no new bullet).
check('bullet continues', '- one|', 'Enter', '- one\n- |')
check('empty bullet ends the list', '- one\n- |', 'Enter', '- one\n|')
check('enter mid-item splits it', '- one two|', 'Enter', '- one two\n- |')
check('enter mid-text moves the rest down', '- one |two', 'Enter', '- one \n- |two')
check('task continues unticked', '- [x] done|', 'Enter', '- [x] done\n- [ ] |')
check('empty task ends the list', '- [ ] a\n- [ ] |', 'Enter', '- [ ] a\n|')
check('nested empty bullet steps out', '- a\n  - b\n  - |', 'Enter', '- a\n  - b\n- |')

// Shift+Tab: top level removes the bullet; nested steps out a level.
check('shift+tab removes a top-level bullet', '- one|', 'Shift+Tab', 'one|')
check('shift+tab removes a top-level number', '1. one|', 'Shift+Tab', 'one|')
check('shift+tab steps out a nested bullet', '- a\n  - b|', 'Shift+Tab', '- a\n- b|')
check('not a list: Shift+Tab is left to the editor', 'plain|', 'Shift+Tab', null)

// Numbered 1. 2. 3.
check('number continues', '1. one|', 'Enter', '1. one\n2. |')
check('1) style kept', '1) one|', 'Enter', '1) one\n2) |')
check('empty number ends the list', '1. one\n2. |', 'Enter', '1. one\n|')
check('later items renumber', '1. one|\n2. two\n3. three', 'Enter', '1. one\n2. |\n3. two\n4. three')

// Lettered a) b) c), roman i) ii) iii)
check('letter continues', 'a) one|', 'Enter', 'a) one\nb) |')
check('h) → i) is a letter', 'g) x\nh) y|', 'Enter', 'g) x\nh) y\ni) |')
check('i) after h) continues as a letter', 'h) x\ni) y|', 'Enter', 'h) x\ni) y\nj) |')
check('roman continues', 'i) one|', 'Enter', 'i) one\nii) |')
check('roman iii → iv', 'iii) one|', 'Enter', 'iii) one\niv) |')
check('empty letter ends the list', 'a) x\nb) |', 'Enter', 'a) x\n|')
check('empty roman ends the list', 'i) x\nii) |', 'Enter', 'i) x\n|')
check('upper-case letters kept', 'A) one|', 'Enter', 'A) one\nB) |')
check('"A. Smith" is not a list', 'A. Smith|', 'Enter', null)

// Tab nests: 1. → a) → i), into the item's content column; following items renumber.
check('tab nests a number as a)', '1. a\n2. b|', 'Tab', '1. a\n   a) b|')
check('tab nests a letter as i)', 'a) x\nb) y|', 'Tab', 'a) x\n   i) y|')
check('tab continues an existing sub-list', '1. a\n   a) x\n2. b|', 'Tab', '1. a\n   a) x\n   b) b|')
check('tab renumbers the rest', '1. a\n2. b|\n3. c', 'Tab', '1. a\n   a) b|\n2. c')
check('tab nests a bullet', '- a\n- b|', 'Tab', '- a\n  - b|')
check('shift+tab back out of a sub-list', '1. a\n   a) b|\n2. c', 'Shift+Tab', '1. a\n2. b|\n3. c')

// Backspace just after the marker = Shift+Tab; elsewhere it's left to the editor.
check('backspace after a top-level marker removes it', '- |one', 'Backspace', '|one')
check('backspace after a nested marker steps out', '1. a\n   a) |b', 'Backspace', '1. a\n2. |b')
check('backspace in the text is normal', '- on|e', 'Backspace', null)

// Code blocks are left alone.
check('no list inside fenced code', '```\n- a|\n```', 'Enter', null)

console.log(`lists: ${n} passed`)
