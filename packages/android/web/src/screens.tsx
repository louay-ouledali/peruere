import { StrictMode } from 'react'
import { followPages } from '@desk/lib/goto.ts'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/outfit/wght.css'
import '@fontsource-variable/inter/wght.css'
import '@fontsource-variable/jetbrains-mono/wght.css'
import '@desk/styles.css'
import './app.css'
import type { Bridge } from '../../../desktop/src/preload/index.ts'
import { tongue } from '@desk/lib/lang.ts'
import { followLook } from '@desk/lib/look.ts'
import { followNews } from '@desk/lib/tell.ts'
import { App } from './App.tsx'
import { pickFolder } from './Folders.tsx'
import { begin } from './link.ts'
import { native } from './native.ts'

// The desktop's screens ask their window for a folder. Here the computer is asked. Files are opened and saved in another way (`hands`).
const no = (): never => { throw new Error('This works only at the computer.') }
window.bridge = { pick: () => pickFolder(), pathOf: () => '', service: no, saveAs: no, openFile: no, loading: () => {}, look: () => {}, side: null, name: null, quick: undefined, dictate: undefined, rewrite: undefined, glance: undefined, perch: undefined, shown: undefined, onServiceRestart: () => {} } satisfies Bridge
followLook()
followNews('phone')
followPages('phone')
native.tell('language', { language: tongue() })
void begin()
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
