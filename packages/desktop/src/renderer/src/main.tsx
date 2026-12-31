import type { Rehearsal } from '@app/shared'
import { followPages } from './lib/goto.ts'
import { openRehearsal } from './work/Rehearse.tsx'
import { followDictation } from './voice/anywhere.ts'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/outfit/wght.css'
import '@fontsource-variable/inter/wght.css'
import '@fontsource-variable/jetbrains-mono/wght.css'
import './styles.css'
import { App } from './App.tsx'
import { client } from './lib/client.ts'
import { openInside } from './lib/inside.ts'
import { followLook } from './lib/look.ts'
import { followBoard } from './lib/board.ts'
import { followLift, followShelf } from './lib/shelf.ts'
import { watchHere } from './lib/gone.ts'
import { followRuns, followWork, followSide } from './lib/side.ts'
import { begin, go, isLoading, notify, useApp, openSession } from './lib/store.ts'
import { followNews } from './lib/tell.ts'
import { refreshTalk } from './talk/state.ts'
import { watchForName } from './talk/wait.ts'
import { followQuick, followWords } from './work/index.ts'

followLook()
// A file dropped beside the chat must not open in the window.
for (const e of ['dragover', 'drop']) addEventListener(e, (x) => x.preventDefault())
// The ring in the taskbar turns together with the one in the window.
let turns: boolean | null = null
const tell = (): void => { const now = isLoading(useApp.getState()); if (now !== turns) window.bridge.loading(turns = now) }
useApp.subscribe(tell)
tell()
followNews()
followPages('window')
followSide()
watchHere()
followShelf()
followLift()
followBoard()
window.bridge.side?.onSeek(() => openInside(true))
followRuns()
followWork()
watchForName()
followQuick(); followWords(); followDictation()
begin()
// Whether its name is waited for is known only by the service.
useApp.subscribe((now, before) => { if (now.connected && !before.connected) void refreshTalk() })
// Only in a build for the walks, which open every page by its address. A build for people doesn't hold this line.
if (import.meta.env['VITE_LOOK'] === '1') Object.assign(window, { walk: { go, open: openSession, notify, rehearse: (one?: Rehearsal) => openRehearsal(undefined, [], one ?? null), state: () => { const s = useApp.getState(); return { screen: s.screen, deep: s.deep, open: s.open } } } })
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
