import { contextBridge, ipcRenderer } from 'electron'
import type { Bar } from '@app/core'

const bridge = {
  onState: (run: (bar: Bar) => void): void => { ipcRenderer.on('bar', (_, bar: Bar) => run(bar)) },
  onLook: (run: (colours: Record<string, string>) => void): void => { ipcRenderer.on('look', (_, colours: Record<string, string>) => run(colours)) },
  press: (what: 'stop' | 'resume' | 'open'): void => ipcRenderer.send('bar', what),
}
contextBridge.exposeInMainWorld('bar', bridge)
export type BarBridge = typeof bridge
