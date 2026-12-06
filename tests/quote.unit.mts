import assert from 'node:assert/strict'
import { citationAt, parseRefCard, parseRefUrl, passageText, quoteMarkdown, refLinkMarkdown, sameText, sameWords } from '../src/shared/quote.ts'

assert.equal(quoteMarkdown('On the Lorenz-96 system, RC with a large reser-\nvoir matches\nLSTM.', 'vlachas2020backprop', 7), '> On the Lorenz-96 system, RC with a large reservoir matches LSTM. [@vlachas2020backprop, p. 7]')
assert.equal(quoteMarkdown(' x ', 'k2020a'), '> x [@k2020a]')
assert.equal(sameText('a  b\nc', ' a b c '), true)
assert.equal(sameText('a b', 'a c'), false)
// a passage as selected vs as the clipboard pastes it (line breaks, hyphens, spacing between the PDF's spans)
assert.equal(sameWords('a large reser-\r\nvoir matches', 'a large reser-voir  matches'), true)
assert.equal(sameWords('RC (Sak et al., 2014)', 'RC(Sak et al.,2014)'), true)
assert.equal(sameWords('a passage', 'another passage'), false)
assert.equal(sameWords(' ', ' '), false)
assert.equal(passageText('a reser-\nvoir [1]'), 'a reservoir [1]')

const line = 'as shown [@vlachas2020backprop, p. 7] and @pathak2018modelfree too'
assert.deepEqual(citationAt(line, 12), { key: 'vlachas2020backprop', page: 7 })
assert.deepEqual(citationAt(line, 45), { key: 'pathak2018modelfree', page: undefined })
assert.equal(citationAt(line, 2), null)
// a bracketed key needn't have a year (PDFs without metadata: anonndterm); a link isn't a citation
assert.deepEqual(citationAt('see [@anonndterm, p. 3]', 8), { key: 'anonndterm', page: 3 })
assert.equal(citationAt('[@me](https://x.org)', 3), null)

// P5.13 · card ⇄ link ⇄ plain
assert.equal(refLinkMarkdown('Language [modelling] is\ncentral', 'jozefowicz2016exploring', 1), '[Language (modelling) is central](cite:jozefowicz2016exploring#page=1)')
assert.deepEqual(parseRefUrl('cite:jozefowicz2016exploring#page=1'), { key: 'jozefowicz2016exploring', page: 1 })
assert.deepEqual(parseRefUrl('cite:anonndterm'), { key: 'anonndterm', page: undefined })
assert.equal(parseRefUrl('https://x.org'), null)
assert.deepEqual(parseRefCard('> RC matches LSTM. [@vlachas2020backprop, p. 7]'), { passage: 'RC matches LSTM.', key: 'vlachas2020backprop', page: 7 })
assert.deepEqual(parseRefCard('> first line\n> second line [@anonndterm]'), { passage: 'first line second line', key: 'anonndterm', page: undefined })
assert.equal(parseRefCard('> just a quote'), null)
assert.equal(parseRefCard('> [@k2020a]'), null)
const card = quoteMarkdown('A passage.', 'k2020a', 4)
const back = parseRefCard(card)!
assert.equal(quoteMarkdown(back.passage, back.key, back.page), card)
assert.equal(refLinkMarkdown(back.passage, back.key, back.page), '[A passage.](cite:k2020a#page=4)')

console.log('quote: all passed')
