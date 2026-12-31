import { join } from 'node:path'
import { runCore, SideDoor, type Screen } from '@app/core'
import type { FromSide } from '@app/shared'

/** The background service, in a process of its own. The window asks for the address and the key once. */
const port = process.parentPort
/** Only the window can see the screens. It tells them when it starts and when one changes. */
let screens: Screen[] = []
/** The pages beside the chat belong to the window. */
const side = new SideDoor((m) => port.postMessage({ side: m }))
port.on('message', (e) => { const { screens: now, side: news } = e.data as { screens?: Screen[]; side?: FromSide }; if (now) screens = now; if (news) side.hear(news) })
runCore({ resources: process.resourcesPath, dev: process.env.APP_DEV === '1', workerFile: join(import.meta.dirname, 'worker.js'), readerFile: join(import.meta.dirname, 'reader.js'), voiceFile: join(import.meta.dirname, 'voice.js'), screens: () => screens, side, onBusy: (work) => port.postMessage({ work }), onBar: (bar) => port.postMessage({ bar }), onStay: (stay) => port.postMessage({ stay }) }).then(
  ({ port: at, key, close, bar }) => {
    port.postMessage({ ready: true, port: at, key })
    port.on('message', async (e) => { if (e.data === 'stop' || e.data === 'resume') bar(e.data); if (e.data === 'close') { await close(); process.exit(0) } })
  },
  (error: unknown) => { port.postMessage({ ready: false, error: error instanceof Error ? error.message : String(error) }) },
)
