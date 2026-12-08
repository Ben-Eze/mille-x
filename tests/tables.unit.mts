// npm test — tables in notes (P5.15, D35): reading and writing GFM pipe tables, changes, paste formats.
import assert from 'node:assert/strict'
import {
  cellsFromLatex, cellsFromText, clearBlock, deleteCol, emptyTable, findTables, insertCol, insertCols, insertRow, insertRows, moveCol, moveCols, moveRow, moveRows,
  numberOf, numericCol, parseDelimited, parseTable, pasteBlock, setAlign, setCell, setMeta, splitRow, stats, tableToMd, toTSV, colName
} from '../src/shared/tables.ts'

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

console.log(`tables: ${n} checks passed`)
