import assert from 'node:assert/strict'
import { citationAt, quoteMarkdown, sameText } from '../src/shared/quote.ts'

assert.equal(quoteMarkdown('On the Lorenz-96 system, RC with a large reser-\nvoir matches\nLSTM.', 'vlachas2020backprop', 7), '> On the Lorenz-96 system, RC with a large reservoir matches LSTM. [@vlachas2020backprop, p. 7]')
assert.equal(quoteMarkdown(' x ', 'k2020a'), '> x [@k2020a]')
assert.equal(sameText('a  b\nc', ' a b c '), true)
assert.equal(sameText('a b', 'a c'), false)

const line = 'as shown [@vlachas2020backprop, p. 7] and @pathak2018modelfree too'
assert.deepEqual(citationAt(line, 12), { key: 'vlachas2020backprop', page: 7 })
assert.deepEqual(citationAt(line, 45), { key: 'pathak2018modelfree', page: undefined })
assert.equal(citationAt(line, 2), null)

console.log('quote: all passed')
