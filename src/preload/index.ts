import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import { IPC, type LogEvent, type MillexApi } from '../shared/api'

function sub<T>(channel: string, cb: (v: T) => void): () => void {
  const h = (_e: IpcRendererEvent, v: T): void => cb(v)
  ipcRenderer.on(channel, h)
  return () => ipcRenderer.removeListener(channel, h)
}

const api: MillexApi = {
  invoke: (ch, ...args) => ipcRenderer.invoke(ch, ...args),
  on: (ch, cb) => sub(ch, cb),
  send: (ch, ...args) => ipcRenderer.send(ch, ...args),
  pathForFile: (f) => webUtils.getPathForFile(f),
  getConfig: () => ipcRenderer.invoke(IPC.getConfig),
  suggestRoots: () => ipcRenderer.invoke(IPC.suggestRoots),
  checkRoots: (r, c) => ipcRenderer.invoke(IPC.checkRoots, r, c),
  saveRoots: (r, c) => ipcRenderer.invoke(IPC.saveRoots, r, c),
  skipRoots: () => ipcRenderer.invoke(IPC.skipRoots),
  pickFolder: (p) => ipcRenderer.invoke(IPC.pickFolder, p),
  env: () => ipcRenderer.invoke(IPC.env),
  log: (e: LogEvent) => ipcRenderer.send(IPC.log, e),
  mainLogs: () => ipcRenderer.invoke(IPC.mainLogs),
  onMainLog: (cb) => sub(IPC.mainLog, cb),
  onCommand: (cb) => sub(IPC.command, cb),
  setFullScreen: (on) => ipcRenderer.send(IPC.fullScreen, on),
  captureScreenshot: () => ipcRenderer.invoke(IPC.screenshot),
  writeReport: (slug, md, png) => ipcRenderer.invoke(IPC.writeReport, slug, md, png),
  openCompanionPreview: () => ipcRenderer.send(IPC.companionPreview),
  showInFolder: (p) => ipcRenderer.send(IPC.showInFolder, p),
  onShot: (cb) => sub(IPC.shot, cb),
  shotReady: (s) => ipcRenderer.send(IPC.shotReady, s),
  shotScenes: (ids) => ipcRenderer.send(IPC.shotScenes, ids)
}

contextBridge.exposeInMainWorld('millex', api)
