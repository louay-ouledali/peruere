import { contextBridge, ipcRenderer } from 'electron'

/** All that the small window may do. */
const bridge = {
  service: (): Promise<{ port: number; key: string }> => ipcRenderer.invoke('service'),
  fit: (height: number): void => ipcRenderer.send('quick-fit', height),
  hide: (): void => ipcRenderer.send('quick-hide'),
  /** Shows this chat in the window of the app. */
  open: (sessionId: string): void => ipcRenderer.send('quick-open', sessionId),
  onShown: (run: () => void): void => { ipcRenderer.on('quick-shown', () => run()) },
  onLook: (run: (colours: Record<string, string>) => void): void => { ipcRenderer.on('look', (_, colours: Record<string, string>) => run(colours)) },
}
contextBridge.exposeInMainWorld('quick', bridge)
export type QuickBridge = typeof bridge
