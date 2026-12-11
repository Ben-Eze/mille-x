// PR · which changes in the research folder refresh the app
import assert from 'node:assert/strict'
import { relevant } from '../src/main/watch.ts'

assert.equal(relevant(String.raw`items\abc-123.json`), 'items')
assert.equal(relevant('items/abc-123.json'), 'items')
assert.equal(relevant('annotations/abc.json'), 'ink')
assert.equal(relevant(String.raw`projects\rom\project.json`), 'project')
assert.equal(relevant('projects/rom/notes/idea.md'), 'project')
assert.equal(relevant('projects/rom/tickets/ROM-3.md'), 'project')
assert.equal(relevant(String.raw`calendar\ev-abc.json`), 'project')
assert.equal(relevant('calendar/_trash/ev-abc-1.json'), null)
assert.equal(relevant(String.raw`stage\weekly.deck\deck.json`), 'project') // P10.7 a presentation's projects
assert.equal(relevant('stage/weekly.deck/index.html'), null) // its own saves: no refresh
assert.equal(relevant('stage/.trash/1__weekly.deck/deck.json'), null)
assert.equal(relevant('items/abc.json.tmp'), null)
assert.equal(relevant('items/.merged/abc.json'), null)
assert.equal(relevant('papers/x.pdf'), null)
assert.equal(relevant('projects/rom/notes/~$idea.md'), null)
assert.equal(relevant('projects/rom/outputs/deck.html'), null)
console.log('watch: all passed')
