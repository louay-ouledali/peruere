import { contextBridge, ipcRenderer } from 'electron'

/** The bar of the dictation only shows. It can ask for nothing. */
const bridge = {
  onShown: (run: (shown: boolean) => void): void => { ipcRenderer.on('shown', (_, shown: boolean) => run(shown)) },
  onNow: (run: (now: { state: 'listening' | 'writing' | 'idle'; problem?: string }) => void): void => { ipcRenderer.on('now', (_, now: { state: 'listening' | 'writing' | 'idle'; problem?: string }) => run(now)) },
  onLoud: (run: (loud: number) => void): void => { ipcRenderer.on('loud', (_, loud: number) => run(loud)) },
  onLook: (run: (colours: Record<string, string>) => void): void => { ipcRenderer.on('look', (_, colours: Record<string, string>) => run(colours)) },
}
contextBridge.exposeInMainWorld('dictate', bridge)
export type DictateBridge = typeof bridge
