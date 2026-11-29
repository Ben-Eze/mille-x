// mille-X for VS Code (P6, "VS Code extension"): clip selections to the mille-X shelf with file:line, and tell
// mille-X which workspace/file is active. Talks only to mille-X on this computer (http://127.0.0.1:<port>).
// Plain JavaScript, no dependencies, no build step: mille-X installs it by copying this folder.
const vscode = require('vscode')
const http = require('http')
const path = require('path')

let status
let lastActive = ''

function port() {
  return vscode.workspace.getConfiguration('millex').get('port') || 4321
}

function post(route, body) {
  return new Promise((resolve) => {
    const data = Buffer.from(JSON.stringify(body))
    const req = http.request(
      { host: '127.0.0.1', port: port(), path: `/api/vscode/${route}`, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': data.length }, timeout: 3000 },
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

function activate(ctx) {
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50)
  status.command = 'millex.clip'
  setStatus(false)
  status.show()
  ctx.subscriptions.push(
    status,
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
}

function deactivate() {}

module.exports = { activate, deactivate, _lastActive: () => lastActive }
