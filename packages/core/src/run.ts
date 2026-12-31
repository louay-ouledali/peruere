import { existsSync, writeFileSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { BRAND, type ControlStatus, type ScreenOn, type Settings } from '@app/shared'
import type { Screen } from './app/computer.ts'
import type { SideDoor } from './control/browser/side.ts'
import { readHardware } from './hardware/index.ts'
import { Service } from './service.ts'
import { serve } from './server/server.ts'
import { openShelf } from './store/index.ts'
import { bundledProgram, readBundle } from './store/bundled.ts'
import { PROGRAM } from './draw/program.ts'
import { openTerminals } from './terminal/index.ts'
import { openUndo } from './undo/index.ts'
import { dataFolder, ensure } from './util/paths.ts'

export const VERSION = '0.1.0'

/** What is at work. `screen`: a model on this computer, so the screen should stay on, and when. */
export interface Work { busy: boolean; screen: ScreenOn }
/** What a small bar over other windows has to know. */
export interface Bar { state: ControlStatus['state']; doing: string; /** It has a question for the user. */ asks: boolean }

/** Starts the whole service. Used by the desktop app, and by `npm run core` without any window. */
export async function runCore(options: { dev?: boolean; port?: number; resources?: string; onBusy?: (work: Work) => void; onBar?: (bar: Bar) => void; /** Goes on when the window is closed. */ onStay?: (stay: boolean) => void; /** The line to the browser beside the chat, when there is a window. */ side?: SideDoor; workerFile?: string; readerFile?: string; voiceFile?: string; screens?: () => Screen[] } = {}): Promise<{ port: number; key: string; bar(press: 'stop' | 'resume'): void; close(): Promise<void> }> {
  const folder = ensure(dataFolder())
  const bundled = await readBundle(options.resources, join(folder, 'bundled-seen.json'))
  const shelf = await openShelf(join(folder, 'store'), { bundled })
  const pictures = bundled.find((part) => part.kind === 'pictures')
  const program = pictures && await bundledProgram(pictures, join(folder, 'draw', 'bundled'), async (dir) => {
    const entries = await readdir(dir, { withFileTypes: true })
    const candidates = [PROGRAM, ...entries.filter((entry) => entry.isDirectory()).map((entry) => join(entry.name, PROGRAM))]
    const found = candidates.find((candidate) => existsSync(join(dir, candidate)))
    if (!found) throw new Error('The bundled picture program was not found.')
    return found
  }).then(({ folder: at, program }) => ({ folder: join(at, program, '..'), bytes: pictures.files.reduce((sum, file) => sum + file.bytes, 0), version: pictures.version }), () => undefined)
  const service: Service = new Service({ titles: 400, folder, programs: {}, works: () => join(service.preferences.all().downloadsFolder, BRAND.name), version: VERSION, shelf, readHardware, undo: await openUndo(join(folder, 'undo')), terminals: openTerminals(), control: { workerFile: options.workerFile, side: options.side }, readerFile: options.readerFile, voiceFile: options.voiceFile, screens: options.screens, voice: { bundled }, talk: { bundled }, draw: { bundledProgram: program } })
  options.onStay?.(service.preferences.all().stayOpen)
  let last: Work = { busy: false, screen: 'never' }
  service.onPush((topic, data) => {
    if (topic === 'settings') options.onStay?.((data as Settings).stayOpen)
    if (topic === 'control' || topic === 'sessions') {
      const { state, doing, sessionId } = service.control.status()
      if (topic === 'control' || sessionId) options.onBar?.({ state, doing, asks: service.sessions.list().some((s) => s.id === sessionId && s.state === 'needs-you') })
    }
    if (topic !== 'engine' && topic !== 'sessions' && topic !== 'settings') return
    // A session that runs a command is at work too. One that waits for the user is not.
    // The app's own small tasks don't keep the computer awake.
    const busy = (service.engine.status.state === 'answering' && !service.tries.running) || service.engine.status.state === 'starting' || service.sessions.list(true).some((s) => s.state === 'answering')
    const screen = busy && service.worksHere() ? service.preferences.all().screenOn : 'never'
    if (busy !== last.busy || screen !== last.screen) options.onBusy?.((last = { busy, screen }))
  })
  const server = await serve(service, { port: options.port, origins: options.dev ? ['http://localhost:5190', 'http://127.0.0.1:5190'] : [] })
  let closing: Promise<void> | null = null
  const bar = (press: 'stop' | 'resume'): void => { const { sessionId } = service.control.status(); if (press === 'resume') service.control.resume(); else if (sessionId) service.chat.stop(sessionId) }
  return { port: server.port, key: server.key, bar, close: () => (closing ??= server.close().then(() => shelf.close()).then(() => service.close())) }
}

/** Writes the address where another program of the same user can find it. */
export function publishAddress(address: { port: number; key: string }): string {
  const file = join(dataFolder(), 'service.json')
  writeFileSync(file, JSON.stringify({ ...address, pid: process.pid }), { mode: 0o600 })
  return file
}
