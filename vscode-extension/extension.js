// mille-X for VS Code (P6, "VS Code extension"): clip selections to the mille-X shelf with file:line, and tell
// mille-X which workspace/file is active. Talks only to mille-X on this computer (http://127.0.0.1:<port>).
// Plain JavaScript, no dependencies, no build step: mille-X installs it by copying this folder.
const vscode = require('vscode')
const http = require('http')
const path = require('path')

let status
let ticketItem
let starred = []
const LABEL = { backlog: 'Backlog', todo: 'To do', doing: 'Doing', done: 'Done' }
const NEXT = { backlog: 'todo', todo: 'doing', doing: 'done' }
let lastActive = ''
let found = 0

// Which mille-X to talk to: a port you set (millex.port), the one that started this VS Code (inside the Code pane),
// or whichever is running: the installed app (4321) or Dev (4331).
function candidates() {
  const env = Number(process.env.MILLEX_PORT) || 0
  if (env) return [env] // inside a mille-X Code pane: only ever that mille-X
  const cfg = vscode.workspace.getConfiguration('millex').inspect('port')
  const set = cfg && (cfg.workspaceValue || cfg.globalValue)
  return [...new Set([set, env, found, 4321, 4331].filter(Boolean))]
}

function port() {
  return candidates()[0]
}

const embedded = () => !!process.env.MILLEX_PORT || vscode.workspace.getConfiguration('millex').get('embedded') === true

async function post(route, body) {
  for (const p of candidates()) {
    const r = await request(p, 'POST', route, body)
    if (r) {
      found = p
      return r
    }
  }
  return null
}

function request(p, method, route, body, timeout = 3000) {
  return new Promise((resolve) => {
    const data = Buffer.from(body ? JSON.stringify(body) : '')
    const req = http.request(
      { host: '127.0.0.1', port: p, path: `/api/vscode/${route}`, method, headers: { 'Content-Type': 'application/json', 'Content-Length': data.length }, timeout },
      (res) => {
        let s = ''
        res.on('data', (c) => (s += c))
        res.on('end', () => resolve(res.statusCode === 200 ? safeJson(s) : null))
      }
    )
    req.on('error', () => resolve(null))
    req.on('timeout', () => {
      req.destroy()
      resolve(null)
    })
    req.end(data)
  })
}

function safeJson(s) {
  try {
    return JSON.parse(s)
  } catch {
    return {}
  }
}

function setStatus(ok, text) {
  status.text = ok ? `$(link) mille-X${text ? ': ' + text : ''}` : '$(debug-disconnect) mille-X'
  status.tooltip = ok ? 'Connected to mille-X · Ctrl+Alt+Shift+C clips the selection to the shelf' : `mille-X isn't running on port ${port()}`
}

function context(editor) {
  const doc = editor.document
  const ws = vscode.workspace.getWorkspaceFolder(doc.uri)
  return {
    file: doc.uri.fsPath,
    relative: ws ? path.relative(ws.uri.fsPath, doc.uri.fsPath) : path.basename(doc.uri.fsPath),
    workspace: ws ? ws.uri.fsPath : '',
    language: doc.languageId
  }
}

async function reportActive() {
  const ed = vscode.window.activeTextEditor
  const body = ed ? { ...context(ed), line: ed.selection.active.line + 1 } : { workspace: (vscode.workspace.workspaceFolders || [])[0]?.uri.fsPath || '' }
  const key = JSON.stringify([body.file, body.workspace])
  const r = await post('active', body)
  setStatus(!!r, r && r.project ? r.project : '')
  showTickets(r ? r.tickets || [] : [])
  lastActive = key
}

async function clip(asLink) {
  const ed = vscode.window.activeTextEditor
  if (!ed) return
  const sel = ed.selection
  const text = asLink || sel.isEmpty ? '' : ed.document.getText(sel)
  const start = sel.start.line + 1
  const end = sel.end.line + 1
  const r = await post('clip', { ...context(ed), text, line: start, endLine: end })
  if (r) vscode.window.setStatusBarMessage(`$(check) Clipped to mille-X shelf (${path.basename(ed.document.fileName)}:${start}${end > start ? '-' + end : ''})`, 3000)
  else vscode.window.showWarningMessage(`mille-X isn't running (port ${port()}). Start mille-X and try again.`)
}

// P11 · the ticket you're working on (starred on the mille-X board), next to the mille-X item.
function showTickets(list) {
  starred = list
  if (!list.length) return ticketItem.hide()
  const t = list[0]
  ticketItem.text = `$(star-full) ${t.key}${list.length > 1 ? ` +${list.length - 1}` : ''}`
  ticketItem.tooltip = `${list.map((x) => `${x.key}: ${x.title} (${LABEL[x.status]})`).join('\n')}\nClick: commit message, promote, show on the board`
  ticketItem.show()
}

function gitInput() {
  const git = vscode.extensions.getExtension('vscode.git')
  const api = git && git.isActive ? git.exports.getAPI(1) : null
  const ed = vscode.window.activeTextEditor
  const repo = api && ((ed && api.getRepository(ed.document.uri)) || api.repositories[0])
  return repo ? repo.inputBox : null
}

async function ticketActions() {
  if (!starred.length) return
  let t = starred[0]
  if (starred.length > 1) {
    const pick = await vscode.window.showQuickPick(starred.map((x) => ({ label: x.key, description: x.title, detail: LABEL[x.status], t: x })), { placeHolder: 'Which ticket?' })
    if (!pick) return
    t = pick.t
  }
  const next = NEXT[t.status]
  const items = [
    { label: '$(git-commit) Start the commit message with it', id: 'commit' },
    { label: '$(copy) Copy commit prefix', description: `${t.key}: ${t.title}`, id: 'copy' },
    ...(next ? [{ label: `$(arrow-right) Move to ${LABEL[next]}`, id: 'promote' }] : []),
    { label: '$(link-external) Show on the mille-X board', id: 'open' }
  ]
  const a = await vscode.window.showQuickPick(items, { placeHolder: `${t.key}: ${t.title}` })
  if (!a) return
  if (a.id === 'copy') return vscode.env.clipboard.writeText(`${t.key}: ${t.title}`)
  if (a.id === 'commit') {
    const box = gitInput()
    if (!box) return vscode.env.clipboard.writeText(`${t.key}: `).then(() => vscode.window.showInformationMessage(`No git repository here · copied "${t.key}: "`))
    if (!box.value.includes(t.key)) box.value = `${t.key}: ${box.value}`
    return vscode.commands.executeCommand('workbench.view.scm')
  }
  if (a.id === 'promote') {
    const r = await post('promote', { key: t.key })
    if (r) {
      showTickets(r.tickets || [])
      vscode.window.setStatusBarMessage(`$(check) ${t.key} → ${LABEL[r.status]}`, 3000)
    }
    return
  }
  if (a.id === 'open') await post('showTicket', { key: t.key })
}

async function newTicket() {
  const ed = vscode.window.activeTextEditor
  const title = await vscode.window.showInputBox({ prompt: 'New mille-X ticket (Backlog)', placeHolder: 'Implement this…' })
  if (title === undefined) return
  const body = ed ? { ...context(ed), title, text: ed.selection.isEmpty ? '' : ed.document.getText(ed.selection), line: ed.selection.start.line + 1, endLine: ed.selection.end.line + 1 } : { title }
  const r = await post('ticket', body)
  if (r) vscode.window.setStatusBarMessage(`$(check) ${r.key} added to the mille-X Backlog`, 4000)
  else vscode.window.showWarningMessage(`mille-X isn't running (port ${port()}).`)
}

function activate(ctx) {
  ticketItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 49)
  ticketItem.command = 'millex.ticketActions'
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50)
  status.command = 'millex.clip'
  setStatus(false)
  status.show()
  ctx.subscriptions.push(
    status,
    ticketItem,
    vscode.commands.registerCommand('millex.ticketActions', ticketActions),
    vscode.commands.registerCommand('millex.newTicket', newTicket),
    vscode.commands.registerCommand('millex.clip', () => clip(false)),
    vscode.commands.registerCommand('millex.clipLink', () => clip(true)),
    vscode.commands.registerCommand('millex.openInMillex', async () => {
      const ed = vscode.window.activeTextEditor
      if (ed) await post('open', { ...context(ed), line: ed.selection.active.line + 1 })
    }),
    vscode.window.onDidChangeActiveTextEditor(() => reportActive()),
    vscode.workspace.onDidChangeWorkspaceFolders(() => reportActive())
  )
  reportActive()
  const t = setInterval(reportActive, 20000)
  ctx.subscriptions.push({ dispose: () => clearInterval(t) })
  if (embedded()) startEmbedded(ctx)
}

// Inside mille-X's Code pane: lay out Explorer + editor + terminal, and open files mille-X asks for (file:line
// links on the shelf, "Open" in the Code pane).
let stopped = false
// Settings VS Code keeps per browser profile (not in mille-X's settings file): no Copilot chat panel (Claude Code
// is next door). Applied once, only where you haven't set them yourself; one reload, never more.
const EMBEDDED_SETTINGS = {
  'chat.disableAIFeatures': true,
  'workbench.secondarySideBar.defaultVisibility': 'hidden'
}

async function startEmbedded(ctx) {
  if (!ctx.globalState.get('millex.embeddedSetup')) {
    await ctx.globalState.update('millex.embeddedSetup', true)
    const cfg = vscode.workspace.getConfiguration()
    let changed = false
    for (const [k, v] of Object.entries(EMBEDDED_SETTINGS)) {
      const i = cfg.inspect(k)
      if (i && i.globalValue === undefined) {
        try {
          await cfg.update(k, v, vscode.ConfigurationTarget.Global)
          changed = true
        } catch {
          /* unknown setting in this VS Code version */
        }
      }
    }
    if (changed) return void vscode.commands.executeCommand('workbench.action.reloadWindow')
  }
  setTimeout(async () => {
    await vscode.commands.executeCommand('workbench.view.explorer')
    await vscode.commands.executeCommand('workbench.action.closeAuxiliaryBar').then(undefined, () => undefined)
    if (vscode.window.terminals.length === 0) vscode.window.createTerminal({ name: 'terminal' }).show(true)
  }, 800)
  while (!stopped) {
    const o = await request(Number(process.env.MILLEX_PORT) || port(), 'GET', 'next', null, 30000)
    if (!o) {
      await new Promise((r) => setTimeout(r, 3000))
      continue
    }
    if (!o.file) continue
    try {
      const uri = vscode.Uri.file(o.file)
      if (/\.ipynb$/i.test(o.file)) await vscode.commands.executeCommand('vscode.openWith', uri, 'jupyter-notebook')
      else {
        const line = Math.max(0, (o.line || 1) - 1)
        const pos = new vscode.Position(line, 0)
        await vscode.window.showTextDocument(uri, { selection: new vscode.Range(pos, pos), preview: false })
      }
    } catch (e) {
      vscode.window.showWarningMessage(`mille-X couldn't open ${o.file}: ${e.message}`)
    }
  }
}

function deactivate() {
  stopped = true
}

module.exports = { activate, deactivate, _lastActive: () => lastActive }
