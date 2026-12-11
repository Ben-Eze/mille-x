// npm test — tables in notes (P5.15, D35): reading and writing GFM pipe tables, changes, paste formats.
import assert from 'node:assert/strict'
import {
  cellsFromLatex, cellsFromText, clearBlock, deleteCol, emptyTable, findTables, insertCol, insertCols, insertRow, insertRows, moveCol, moveCols, moveRow, moveRows,
  numberOf, numericCol, parseDelimited, parseTable, pasteBlock, setAlign, setCell, setMeta, splitRow, stats, tableToMd, toTSV, colName,
  colIndex, setColour, colourOf, setWidth, widthsOf, setBest, setSig, setTotal, setStyle, styleOf, roundSig, looks, texCell, toLatex, deleteRow,
  setCaption, captionLine, cleanLabel, labelFor, parseTableRef, tableRefUrl, refText, tableNumbers,
  statusOfText, statusCols, setStatusCol, sortRows, sortedBy, sortOrder, mergeCells, mergesOf, splitCell, spansOf, anchorOf, liveToMd, setSort, sortOf
} from '../src/shared/tables.ts'
import { ticketFilter, ticketRows, csvCells, liveTable } from '../src/shared/liveTables.ts'
import type { Ticket } from '../src/shared/tickets.ts'

let n = 0
const eq = (a: unknown, b: unknown, name: string): void => {
  n++
  assert.deepEqual(a, b, name)
}

// ---- reading
eq(splitRow('| a | b \\| c | d |'), ['a', 'b \\| c', 'd'], 'escaped pipe stays in its cell')
eq(splitRow('a | b'), ['a', 'b'], 'outer pipes optional')

const md = ['Before', '', '| Model | RMSE | Notes |', '| :-- | --: | :-: |', '| Dense | 0.412 | a<br>b |', '| Sparse \\| k=8 | 0.097 |', '<!-- table: header=off style=paper -->', '', 'After'].join('\n')
const found = findTables(md.split('\n'))
eq(found.length, 1, 'one table')
eq([found[0].first, found[0].last], [2, 6], 'its lines, the comment included')
eq(found[0].table.align, ['l', 'r', 'c'], 'alignment')
eq(found[0].table.rows, [['Model', 'RMSE', 'Notes'], ['Dense', '0.412', 'a\nb'], ['Sparse | k=8', '0.097', '']], 'cells: <br> and \\| read, short row padded')
eq(found[0].table.meta, { header: 'off', style: 'paper' }, 'the comment')

eq(findTables(['```', '| a | b |', '| - | - |', '```']).length, 0, 'not in code')
eq(findTables(['$$', '| a | b |', '| - | - |', '$$']).length, 0, 'not in maths')
eq(findTables(['| a | b |', '| - |']).length, 0, 'delimiter must match the header')
eq(findTables(['a | b', '--|--', 'c | d', 'text']).map((t) => [t.first, t.last]), [[0, 2]], 'rows end at a line with no pipe')
eq(findTables(['| a |', '|---|', '| 1 |', '', '| b |', '|---|']).length, 2, 'two tables')

// ---- writing
const t = parseTable('| Model | RMSE |\n|---|---:|\n| Dense baseline | 0.4 |\n| a\\|b | 12.25 |')!
eq(tableToMd(t), ['| Model          |  RMSE |', '| -------------- | ----: |', '| Dense baseline |   0.4 |', '| a\\|b           | 12.25 |'].join('\n'), 'pipes lined up, right-aligned column padded on the left')
eq(parseTable(tableToMd(t)), t, 'round trip')
const multi = setCell(emptyTable(2, 2), 1, 0, 'two\nlines')
eq(tableToMd(multi).split('\n')[2], '| two<br>lines |     |', 'line break written <br>')
eq(parseTable(tableToMd(multi)), multi, 'round trip with a line break')
eq(tableToMd(setMeta(emptyTable(2, 1), 'header', 'off')).split('\n').pop(), '<!-- table: header=off -->', 'settings in the comment')
eq(tableToMd(setMeta(setMeta(emptyTable(2, 1), 'headcol', 'on'), 'headcol', '')).includes('<!--'), false, 'no settings, no comment')
eq(tableToMd(setAlign(emptyTable(1, 1), 0, 'c')).split('\n')[1], '| :---: |', 'centred delimiter')
eq(parseTable('| a |\n|---|\ntext'), null, 'not exactly one table')

// ---- changes
const g = parseTable('| A | B |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |')!
eq(insertRow(g, 1).rows, [['A', 'B'], ['', ''], ['1', '2'], ['3', '4']], 'insert a row')
eq(insertCol(g, 1).rows[1], ['1', '', '2'], 'insert a column')
eq(insertCol(g, 1).align.length, 3, 'and its alignment')
eq(deleteCol(g, 0).rows, [['B'], ['2'], ['4']], 'delete a column')
eq(deleteCol(deleteCol(g, 0), 0).rows, [['B'], ['2'], ['4']], 'the last column stays')
eq(moveRow(g, 2, 1).rows.map((r) => r[0]), ['A', '3', '1'], 'move a row up')
eq(moveRow(g, 2, 3).rows.map((r) => r[0]), ['A', '1', '3'], 'past the end: no move')
eq(moveCol(setAlign(g, 1, 'r'), 1, 0).rows[0], ['B', 'A'], 'move a column')
eq(moveCol(setAlign(g, 1, 'r'), 1, 0).align, ['r', null], 'its alignment goes with it')
eq(insertRows(g, 1, 2).rows.length, 5, 'insert two rows')
eq(insertCols(g, 2, 3).rows[0], ['A', 'B', '', '', ''], 'insert three columns at the end')
const five = parseTable('| H |\n|---|\n| 1 |\n| 2 |\n| 3 |\n| 4 |')!
eq(moveRows(five, 1, 2, 4)?.table.rows.flat(), ['H', '3', '1', '2', '4'], 'two rows down past one')
eq(moveRows(five, 1, 2, 4)?.at, 2, 'where they land')
eq(moveRows(five, 3, 4, 1)?.table.rows.flat(), ['H', '3', '4', '1', '2'], 'two rows up')
eq(moveRows(five, 1, 2, 3), null, 'just under themselves: no move')
eq(moveRows(five, 1, 2, 1), null, 'just above themselves: no move')
eq(moveCols(setAlign(g, 0, 'r'), 0, 0, 2)?.table.rows[0], ['B', 'A'], 'a column to the end')
eq(moveCols(setAlign(g, 0, 'r'), 0, 0, 2)?.table.align, [null, 'r'], 'with its alignment')
eq(clearBlock(g, { r0: 2, c0: 1, r1: 1, c1: 0 }).rows, [['A', 'B'], ['', ''], ['', '']], 'clear a block (any corner order)')
eq(pasteBlock(g, 2, 1, [['x', 'y'], ['z', 'w']]).rows, [['A', 'B', ''], ['1', '2', ''], ['3', 'x', 'y'], ['', 'z', 'w']], 'paste grows the table')
eq(g.rows[1], ['1', '2'], 'changes never touch the original')

// ---- numbers
eq([numberOf('0.412'), numberOf(' 1 000 '), numberOf('−3'), numberOf('1e-3'), numberOf('12 %'), numberOf('$0.5$'), numberOf('k = 8'), numberOf('')], [0.412, 1000, -3, 0.001, 12, 0.5, null, null], 'numbers')
eq(numericCol(g, 0), true, 'a column of numbers')
eq(numericCol(setCell(g, 1, 0, 'n/a'), 0), false, 'not all numbers')
eq(stats([['1', 'x'], ['2', '3']]), { n: 3, sum: 6, mean: 2 }, 'sum and mean of a selection')
eq(stats([['x']]), null, 'no numbers')
eq([colName(0), colName(25), colName(26)], ['A', 'Z', 'AA'], 'column names')

// ---- looks (P5.15.7)
eq([colIndex('A'), colIndex('Z'), colIndex('AA')], [0, 25, 26], 'column names back')
const k = parseTable('| Model | RMSE | Time |\n|---|---|---|\n| Dense | 0.412 | 81 |\n| Sparse | 0.0974 | 12.5 |\n| Half | 0.2 | 40 |')!
const kc = setColour(k, { r0: 2, c0: 1, r1: 2, c1: 1 }, 'green')
eq(kc.meta.colour, 'B3:green', 'a coloured cell, by its spreadsheet name')
eq(tableToMd(kc).split('\n').pop(), '<!-- table: colour=B3:green -->', 'in the comment')
eq(insertRow(kc, 1).meta.colour, 'B4:green', 'a row inserted above: the colour moves down with its cell')
eq(deleteRow(kc, 2).meta.colour, undefined, 'its row deleted: the colour goes too')
eq(moveCols(kc, 1, 1, 3)?.table.meta.colour, 'C3:green', 'its column moved: the colour follows')
eq(moveRows(kc, 2, 2, 1)?.table.meta.colour, 'B2:green', 'its row moved up')
eq(colourOf(setColour(kc, { r0: 2, c0: 1, r1: 3, c1: 1 }, null)).size, 0, 'colour taken off')
const kw = setWidth(setWidth(k, 0, 200), 2, 90)
eq(kw.meta.widths, '200,,90', 'widths: empty fits')
eq(widthsOf(insertCol(kw, 1)), [200, null, null, 90], 'a column inserted: widths follow')
eq(deleteCol(kw, 0).meta.widths, ',90', 'a column deleted')
eq(setWidth(setWidth(kw, 0, null), 2, null).meta.widths, undefined, 'all fitting: no setting')
eq(moveCol(setBest(k, 1, 'min'), 1, 0).meta.best, 'A:min', 'best follows its column')
eq(styleOf(setStyle(k, 'paper')), 'paper', 'style')
eq(setStyle(setStyle(k, 'paper'), 'grid').meta.style, undefined, 'grid is the default: not written')
eq([roundSig(0.1, 3), roundSig(0.09743, 2), roundSig(81.26, 3), roundSig(12345, 2), roundSig(0, 3)], ['0.100', '0.097', '81.3', '12345', '0'], 'significant figures')
const L = looks(setTotal(setSig(setBest(k, 1, 'min'), 2), 'mean'))
eq(L.num, [false, true, true], 'columns of numbers')
eq(L.shown.map((r) => r[1]), ['RMSE', '0.41', '0.097', '0.20'], 'rounded for showing')
eq(L.bold.map((r) => r[1]), [false, false, true, false], 'the lowest RMSE bold')
eq(L.foot?.cells, ['Mean', '0.24', '45'], 'a mean row')
eq(L.pad.map((r) => r[1]), [0, 1, 0, 1], 'figure spaces line the points up')
const L2 = looks(setTotal(k, 'sum'))
eq(L2.foot?.cells, ['Total', '0.7094', '133.5'], 'a total row, as many decimals as the column has')
eq(L2.pad.map((r) => r[2]), [0, 2, 0, 2], 'whole numbers padded past the point')
eq(texCell('**bold** & $x_1$ 50% [[Note|n]] `a_b`'), String.raw`\textbf{bold} \& $x_1$ 50\% n \texttt{a\_b}`, 'a cell in LaTeX')
const tex2 = toLatex(setBest(k, 1, 'min'), { caption: 'Errors.', label: 'tab:e' })
eq(tex2.split('\n').slice(2, 9), [String.raw`  \caption{Errors.}`, String.raw`  \label{tab:e}`, String.raw`  \begin{tabular}{l S S}`, String.raw`    \toprule`, String.raw`    Model & {RMSE} & {Time} \\`, String.raw`    \midrule`, String.raw`    Dense & 0.412 & 81 \\`], 'LaTeX: booktabs, S columns, braced heads')
eq(tex2.includes(String.raw`Sparse & \bfseries 0.0974 & 12.5`), true, 'the best bold')
eq(cellsFromLatex(tex2)?.[2], ['Sparse', '0.0974', '12.5'], 'and back')

// ---- in and out
eq(toTSV([['a', 'b\tc'], ['d', 'e\nf']]), 'a\t"b\tc"\nd\t"e\nf"', 'TSV quotes tabs and line breaks')
eq(parseDelimited('a\t"b\tc"\nd\t"e\nf"', '\t'), [['a', 'b\tc'], ['d', 'e\nf']], 'TSV back')
eq(parseDelimited('x,"say ""hi""",3\r\n4,5,6\r\n', ','), [['x', 'say "hi"', '3'], ['4', '5', '6']], 'CSV with quotes and CRLF')
eq(cellsFromText('Step\tLoss\n500\t0.81\n1000\t0.44')?.kind, 'tsv', 'Excel cells')
eq(cellsFromText('k,rmse,time\n4,0.131,9.8\n8,0.097,12.6')?.cells[2], ['8', '0.097', '12.6'], 'CSV')
eq(cellsFromText('I went, and then\nshe came, too'), null, 'two lines of prose with a comma each: not CSV')
eq(cellsFromText('k,rmse\n4,0.131')?.kind, 'csv', 'two lines with numbers: CSV')
eq(cellsFromText('Hello, this is a sentence that ends.\nAnd another one, which also ends here.'), null, 'sentences are not CSV')
eq(cellsFromText('just text'), null, 'plain text')
eq(cellsFromText('a\tb'), null, 'one line with a tab: text (a web table brings its HTML)')
eq(cellsFromText('| a | b |\n|---|---|\n| 1 | 2 |')?.kind, 'md', 'a markdown table')
const tex = String.raw`\begin{table}
\begin{tabular}{l S[table-format=1.3] r}
\toprule
\textbf{Model} & RMSE & Time (s) \\
\midrule
Dense & 0.412 & 81.3 \\ % baseline
Sparse, $k = 8$ & \num{0.097} & 12.6 \\
\multicolumn{2}{c}{Both} & 50\% \\
\bottomrule
\end{tabular}
\end{table}`
eq(cellsFromLatex(tex), [['*Model*', 'RMSE', 'Time (s)'], ['Dense', '0.412', '81.3'], ['Sparse, $k = 8$', '0.097', '12.6'], ['Both', '50%']], 'a LaTeX tabular')
eq(cellsFromText(tex)?.kind, 'latex', 'pasted LaTeX')

// ---- caption, label, numbers, references (P5.15.8)
{
  const doc = [
    'Intro',
    '',
    'Table: Error and wall time per model. {#tab:sweep}',
    '',
    '| a | b |',
    '| - | - |',
    '| 1 | 2 |',
    '',
    '| plain | x |',
    '| ----- | - |',
    '',
    'Table: {#tab:only-label}',
    '| c |',
    '| - |'
  ]
  const ts = findTables(doc)
  eq(ts.map((t) => [t.first, t.head, t.last, t.n]), [[2, 4, 6, 1], [8, 8, 9, 0], [11, 12, 13, 2]], 'a caption above (a blank line between or not) belongs to the table; only those are numbered')
  eq([ts[0].table.caption, ts[0].table.label], ['Error and wall time per model.', 'tab:sweep'], 'caption and label read')
  eq([ts[2].table.caption, ts[2].table.label], [undefined, 'tab:only-label'], 'a label without a caption')
  const md = tableToMd(ts[0].table)
  eq(md.split('\n').slice(0, 3), ['Table: Error and wall time per model. {#tab:sweep}', '', '| a   | b   |'], 'written back above the table')
  eq(parseTable(md)?.label, 'tab:sweep', 'and read again')
  eq(tableToMd(setCaption(ts[0].table, '', null)).startsWith('| a'), true, 'no caption, no label: no line')
  eq(captionLine(setCaption(ts[1].table, 'Two\nlines', 'My Label!')), 'Table: Two lines {#tab:my-label}', 'caption on one line, label cleaned')
  eq(setCaption(ts[0].table, 'New').label, 'tab:sweep', 'the label stays when only the caption changes')
  eq(insertRow(ts[0].table, 1).caption, 'Error and wall time per model.', 'changes keep the caption')
  eq(findTables(['| x |', '| - |', 'Table: not mine', '', '| y |', '| - |'])[1].first, 2, 'a caption just under a table belongs to the next one')
  eq(findTables(['| x |', '| - |', '| Table: no |', '| - |']).length, 1, 'a pipe row that starts with Table: is a row')
  eq(cleanLabel('#tab:Results 2'), 'tab:results-2', 'cleanLabel')
  eq(labelFor('Error and wall time per model ($k = 8$)', ['tab:error-wall-time']), 'tab:error-wall-time-2', 'a label from the caption, unlike the others')
  eq(labelFor('', [], 3), 'tab:3', 'no caption: tab:N')
  eq(parseTableRef('#tab:sweep'), { note: null, label: 'tab:sweep' }, 'a reference in this note')
  eq(parseTableRef('l96%20runs.md#tab:rmse'), { note: 'l96 runs.md', label: 'tab:rmse' }, 'in another note')
  eq(parseTableRef('https://x.org/a.md#tab:x'), null, 'a web address is not a table reference')
  eq(tableRefUrl('tab:rmse', 'l96 runs.md'), 'l96%20runs.md#tab:rmse', 'written with %20')
  eq([refText('Table 3', 2), refText('tables 3 and 4', 5), refText('this one', 1)], ['Table 2', 'tables 5 and 4', 'Table 1'], 'refText')
  eq([...tableNumbers(doc.join('\n'))], [['tab:sweep', { n: 1, caption: 'Error and wall time per model.' }], ['tab:only-label', { n: 2, caption: '' }]], 'tableNumbers')
  const tx = toLatex(ts[0].table)
  eq(tx.includes(String.raw`\caption{Error and wall time per model.}`) && tx.includes(String.raw`\label{tab:sweep}`), true, 'LaTeX carries the caption and label')
}

// ---- P5.15.9: status columns, sorting, merged cells, live tables
{
  const t = parseTable('| Task | State | n |\n|---|---|---|\n| a | Doing | 10 |\n| b | to do | 2 |\n| c |  | 7 |\n| d | Done | 2 |')!
  eq([statusOfText('To do'), statusOfText('todo'), statusOfText('In progress'), statusOfText('nope')], ['todo', 'todo', 'doing', null], 'status words')
  const s = setStatusCol(t, 1, true)
  eq([s.meta.status, statusCols(s)], ['B', [false, true, false]], 'a status column')
  eq(looks(s).num, [false, false, true], 'a status column is not numbers')
  eq(insertCol(s, 0).meta.status, 'C', 'the status column follows an insert')
  eq(deleteCol(s, 1).meta.status, undefined, 'and goes with its column')
  eq(sortRows(s, 1, 'asc').rows.map((r) => r[0]), ['Task', 'b', 'a', 'd', 'c'], 'statuses sort as on the board, empty last')
  eq(sortRows(t, 2, 'asc').rows.map((r) => r[0]), ['Task', 'b', 'd', 'c', 'a'], 'numbers as numbers, ties keep their order')
  eq(sortRows(t, 2, 'desc').rows.map((r) => r[0]), ['Task', 'a', 'c', 'b', 'd'], 'descending')
  eq([sortedBy(sortRows(t, 2, 'asc'), 2), sortedBy(t, 2), sortedBy(t, 0)], ['asc', null, 'asc'], 'sortedBy')
  const w = parseTable('| x |\n|---|\n| item 10 |\n| Item 2 |\n| [z](a.md) |\n| **b** |')!
  eq(sortRows(w, 0, 'asc').rows.map((r) => r[0]), ['x', '**b**', 'Item 2', 'item 10', '[z](a.md)'], 'words: 2 before 10, case and markdown ignored')
  const col = setColour(t, { r0: 1, c0: 0, r1: 1, c1: 0 }, 'red')
  eq(sortRows(col, 2, 'asc').meta.colour, 'A5:red', 'colours go with their rows')
  eq(sortOrder(t, 2, 'asc'), [0, 2, 4, 3, 1], 'sortOrder')

  const m = mergeCells(t, { r0: 1, c0: 0, r1: 2, c1: 1 })
  eq([m.meta.merge, m.rows[1][0], m.rows[1][1], m.rows[2][0]], ['A2:B3', 'a\nDoing\nb\nto do', '', ''], 'merge: the texts in the top left, a line each')
  eq(spansOf(m)[1][0], { rs: 2, cs: 2 }, 'its span')
  eq([spansOf(m)[1][1], spansOf(m)[2][0], spansOf(m)[3][0]], [null, null, { rs: 1, cs: 1 }], 'covered cells')
  eq(anchorOf(m, 2, 1), { r: 1, c: 0 }, 'anchorOf')
  eq(splitCell(m, 2, 1).meta.merge, undefined, 'split')
  eq(mergeCells(m, { r0: 2, c0: 1, r1: 3, c1: 2 }).meta.merge, 'A2:C4', 'a merge touching another takes it in')
  eq(insertRow(m, 2).meta.merge, 'A2:B4', 'a row inserted inside grows it')
  eq(insertRow(m, 1).meta.merge, 'A3:B4', 'a row above moves it')
  eq(deleteRow(m, 2).meta.merge, 'A2:B2', 'a 2-row block losing a row is one row: then only its columns stay merged')
  eq(mergesOf(deleteRow(mergeCells(t, { r0: 1, c0: 0, r1: 3, c1: 0 }), 2)), [{ r0: 1, c0: 0, r1: 2, c1: 0 }], 'a 3-row block losing a row shrinks')
  eq(moveRow(m, 2, 4).meta.merge, undefined, 'a row moved out of it splits it')
  eq(insertCol(m, 1).meta.merge, 'A2:C3', 'a column inserted inside grows it')
  eq(sortRows(m, 2, 'asc').meta.merge, undefined, 'a sort splits blocks across rows')
  eq(sortRows(mergeCells(t, { r0: 1, c0: 0, r1: 1, c1: 1 }), 2, 'desc').meta.merge, 'A2:B2', 'but keeps those in one row (it moved with it)')
  const tex = toLatex(m)
  eq(tex.includes(String.raw`\multicolumn{2}{c}{\multirow{2}{*}{a Doing b to do}}`) && tex.includes(String.raw`\multicolumn{2}{c}{} & 2 \\`) && tex.startsWith('% needs'), true, 'merged cells in LaTeX')
  eq(toLatex(mergeCells(t, { r0: 1, c0: 0, r1: 1, c1: 1 })).includes(String.raw`\multicolumn{2}{c}{a Doing} & 10 \\`), true, 'across columns only: no multirow')
  eq(tableToMd(m).includes('<!-- table: merge=A2:B3 -->'), true, 'merges are kept in the comment')
}
{
  // live tables: the block, read and written
  const doc = ['Table: Open work {#tab:open}', '', '```tickets #l96 status:open', 'columns: key title status', 'table: style=paper sort=C:desc align=l,,c', '```', '', '| a |', '|---|', '| 1 |', '', '```csv outputs/run/results.csv', '```', '', '```tickets', 'not closed']
  const ts = findTables(doc)
  eq(ts.map((x) => [x.first, x.head, x.last, x.n, x.live?.kind ?? 'pipe']), [[0, 2, 5, 1, 'tickets'], [7, 7, 9, 0, 'pipe'], [11, 11, 12, 0, 'csv']], 'live blocks found, numbered with the others')
  const lv = ts[0].live!
  eq([lv.arg, lv.columns, lv.align, ts[0].table.meta, ts[0].table.label], ['#l96 status:open', ['key', 'title', 'status'], ['l', null, 'c'], { style: 'paper', sort: 'C:desc' }, 'tab:open'], 'its source, columns, looks and label')
  eq(liveToMd({ ...ts[0].table, align: ['l', null, 'c'] }, lv), doc.slice(0, 6).join('\n'), 'written back the same')
  eq(liveToMd({ rows: [], align: [], meta: {} }, ts[2].live!), '```csv outputs/run/results.csv\n```', 'a bare one')
  eq(parseTable(doc.slice(2, 6).join('\n')), null, 'a live block is not a pipe table')
  eq(findTables(['```', '| a |', '|---|', '```']).length, 0, 'a plain fence still hides its pipes')

  const tk = (key: string, status: Ticket['status'], rank: number, extra: Partial<Ticket> = {}): Ticket =>
    ({ key, title: `Title ${key}`, status, type: 'task', rank, labels: [], created: '2026-12-01T10:00:00Z', updated: '2026-12-02T10:00:00Z', refs: [], commits: [], log: [], body: '', ...extra }) as Ticket
  const all = [tk('MX-1', 'done', 1, { labels: ['l96'] }), tk('MX-2', 'doing', 2, { labels: ['l96'], high: true }), tk('MX-3', 'todo', 5, { labels: ['l96'] }), tk('MX-4', 'todo', 1, { labels: ['other'], type: 'bug' })]
  const f = (q: string): string[] => all.filter(ticketFilter(q)).map((t) => t.key)
  eq([f('status:open'), f('#l96 -status:done'), f('status:todo,doing !high'), f('type:bug'), f('title mx-3'), f('')], [['MX-2', 'MX-3', 'MX-4'], ['MX-2', 'MX-3'], ['MX-2'], ['MX-4'], ['MX-3'], ['MX-1', 'MX-2', 'MX-3', 'MX-4']], 'the ticket filter')
  const r = ticketRows(all, { kind: 'tickets', arg: 'status:open', columns: null, align: [] })
  eq(r.rows[0], ['Key', 'Title', 'Status', 'Labels'], 'default columns')
  eq([r.keys, r.rows[1]], [['', 'MX-4', 'MX-3', 'MX-2'], ['[MX-4](ticket:MX-4)', 'Title MX-4', 'To do', '#other']], 'as on the board: by status, then rank')
  const lt = liveTable({ rows: [], align: [], meta: { sort: 'C:desc' }, caption: 'Open' }, { kind: 'tickets', arg: '', columns: null, align: [] }, r.rows, { keys: r.keys, columns: r.columns })
  eq([lt.keys, lt.table.meta.status, lt.table.caption, lt.more], [['', 'MX-2', 'MX-4', 'MX-3'], 'C', 'Open', 0], 'sorted by status (Doing first), the keys with their rows; Status is a status column')
  eq(liveToMd(lt.table, { kind: 'tickets', arg: 'status:open', columns: null, align: [] }), 'Table: Open\n\n```tickets status:open\ntable: sort=C:desc\n```', 'what it works out itself is not written')
  eq(csvCells('a,b,c\n1,"x, y",3\n\n4,5\n'), [['a', 'b', 'c'], ['1', 'x, y', '3'], ['4', '5', '']], 'CSV')
  eq(csvCells('a;b\n1,5;2'), [['a', 'b'], ['1,5', '2']], 'semicolons (a European CSV)')
  eq(csvCells('a\tb\n1\t2', 'x.tsv'), [['a', 'b'], ['1', '2']], 'TSV')
  const big = liveTable({ rows: [], align: [], meta: {} }, { kind: 'csv', arg: 'x.csv', columns: null, align: [] }, [['n'], ...Array.from({ length: 305 }, (_, i) => [String(i)])])
  eq([big.table.rows.length, big.more], [301, 5], 'a long file: the first 300 rows, and how many more')
  eq(sortOf(setSort(t0(), { c: 1, dir: 'desc' })), { c: 1, dir: 'desc' }, 'sortOf / setSort')
}
function t0() {
  return parseTable('| a | b |\n|---|---|\n| 1 | 2 |')!
}

console.log(`tables: ${n} checks passed`)
