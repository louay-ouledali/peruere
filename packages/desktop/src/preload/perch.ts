import { contextBridge, ipcRenderer } from 'electron'

/** All that the bot on the screen may do. */
const bridge = {
  service: (): Promise<{ port: number; key: string }> => ipcRenderer.invoke('service'),
  state: (): Promise<Perched | null> => ipcRenderer.invoke('perch-told'),
  onState: (run: (state: Perched) => void): void => { ipcRenderer.on('perch-now', (_, state: Perched) => run(state)) },
  /** false while the mouse is on something of the bot, true elsewhere, so clicks go to the program below. */
  through: (on: boolean): void => ipcRenderer.send('perch-through', on),
  drag: (what: 'start' | 'move' | 'end'): void => ipcRenderer.send('perch-drag', what),
  /** Something is open beside the face. */
  opened: (on: boolean): void => ipcRenderer.send('perch-opened', on),
  onClose: (run: () => void): void => { ipcRenderer.on('perch-close', () => run()) },
  /** Brings the app to the front, at a place of it when one is named. */
  app: (to?: string, id?: string): void => ipcRenderer.send('perch-app', to, id),
  /** Back into the app. */
  home: (): void => ipcRenderer.send('perch-home'),
}
export interface Perched { botId: string | null; face: { x: number; y: number }; side: 'left' | 'right'; up: boolean; height: number; colours: Record<string, string> }
contextBridge.exposeInMainWorld('perch', bridge)
export type PerchBridge = typeof bridge
