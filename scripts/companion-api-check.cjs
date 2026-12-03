// D1/D2/DS.2 · End-to-end check of the companion API (snapshot, outbox ops applied once, notes, Claude chats, the
// Shortcut share, PDF names). It writes into the project it runs against, so only use the sandbox:
//   npx electron . --sandbox --hidden          (port 4322)
//   node scripts/companion-api-check.cjs <pairToken from %TEMP%\millex-sandbox\config.json>
const T = process.argv[2]
const B = 'http://127.0.0.1:4322'
const H = { 'Content-Type': 'application/json', 'X-Token': T, 'X-Device-Id': 'test-phone', 'X-Device-Kind': 'phone', 'X-Device-Name': 'iPhone' }
const ok = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1 } else console.log('ok  ', m) }
const get = async (p, h = {}) => fetch(B + p, { headers: { ...H, ...h } })
const op = async (o) => (await (await fetch(B + '/api/op', { method: 'POST', headers: H, body: JSON.stringify(o) })).json())
;(async () => {
  let r = await get('/api/state')
  const s = await r.json()
  const tag = r.headers.get('x-etag')
  ok(Array.isArray(s.tickets) && Array.isArray(s.notes) && Array.isArray(s.library) && Array.isArray(s.recent), `snapshot: ${s.tickets.length} tickets, ${s.notes.length} notes, ${s.library.length} items, prefix ${s.prefix}`)
  r = await get('/api/state', { 'X-Have': tag })
  ok(r.status === 204, `unchanged snapshot → ${r.status}`)

  const id = 'test-' + Date.now()
  const a = await op({ id, kind: 'ticket.new', title: 'Phone ticket test', body: 'from the test', status: 'todo' })
  const b = await op({ id, kind: 'ticket.new', title: 'Phone ticket test', body: 'from the test', status: 'todo' })
  ok(a.result?.key && a.result.key === b.result?.key, `ticket.new once (replay same key ${a.result?.key})`)
  await op({ id: id + 'u', kind: 'ticket.update', key: a.result.key, patch: { status: 'doing', star: true } })
  const t = await (await get('/api/ticket/' + a.result.key)).json()
  ok(t.status === 'doing' && t.star === true && t.device === 'phone', `ticket moved to Doing, starred (${t.log.at(-1)[1]})`)

  const n = await op({ id: id + 'n', kind: 'note.new', title: 'Idea on the bus', body: 'Try $x^2$ here' })
  await op({ id: id + 'a', kind: 'note.append', name: n.result.name, text: 'And another thing.' })
  const note = await (await get('/api/note/' + encodeURIComponent(n.result.name))).json()
  ok(note.text.includes('# Idea on the bus') && note.text.trim().endsWith('And another thing.'), `note.new + append → ${n.result.name}`)
  const c1 = await op({ id: id + 's', kind: 'note.save', name: n.result.name, text: note.text + '\nEdited.', base: note.updated })
  ok(!c1.result.conflict, 'note.save with the right base saves in place')
  const c2 = await op({ id: id + 's2', kind: 'note.save', name: n.result.name, text: 'stale edit', base: '2000-01-01T00:00:00.000Z' })
  ok(c2.result.conflict && c2.result.name !== n.result.name, `stale note.save kept as ${c2.result.name}`)

  const c = await op({ id: id + 'c', kind: 'claude.save', title: 'Sparse obs plan', text: 'Claude said: use 4DVar.\nhttps://claude.ai/share/abc', link: 'https://claude.ai/share/abc', ticket: true })
  ok(c.result.name.startsWith('claude-') && c.result.key, `claude.save → ${c.result.name} + ${c.result.key}`)

  r = await fetch(`${B}/api/share?kind=claude&t=${T}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'Shared from the Claude app\nDetails' }) })
  const sh = await r.json()
  ok(r.status === 200 && sh.result?.name?.startsWith('claude-'), `Shortcut share → ${sh.result?.name}`)
  r = await fetch(`${B}/api/share?kind=claude`, { method: 'POST', body: 'x' })
  ok(r.status === 401, 'share without the code is refused')

  const it = s.library.find((i) => i.pdf)
  if (it) {
    r = await get('/api/pdf/' + it.id)
    ok(r.status === 200 && /filename\*=UTF-8''/.test(r.headers.get('content-disposition') ?? ''), `PDF named: ${decodeURIComponent((r.headers.get('content-disposition') ?? '').split("''")[1] ?? '')}`)
    await op({ id: id + 'i', kind: 'item.update', item: it.id, patch: { status: 'read', ipad: true } })
  } else console.log('skip PDF (no PDF in the sandbox project)')
  const s2 = await (await get('/api/state')).json()
  ok(s2.notes.some((x) => x.claude) && s2.tickets.some((x) => x.key === a.result.key && x.status === 'doing'), 'snapshot shows the new note, Claude chat and moved ticket')
  r = await get('/api/claude/tail')
  ok(r.status === 200, `claude tail → ${JSON.stringify(await r.json())?.slice(0, 60)}`)
})()
