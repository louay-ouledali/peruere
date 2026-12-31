import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/outfit/wght.css'
import '@fontsource-variable/inter/wght.css'
import '@fontsource-variable/jetbrains-mono/wght.css'
import '../../styles.css'
import { PROTOCOL } from '@app/core/protocol'
import { client, overSocket } from '../../lib/client.ts'
import type { QuickBridge } from '../../../../preload/quick.ts'
import { QuickQuestion } from './Quick.tsx'

const bridge = (window as unknown as { quick: QuickBridge }).quick
client.carrier = overSocket(async () => { const { port, key } = await bridge.service(); return { url: `ws://127.0.0.1:${port}`, protocols: [PROTOCOL, `key.${key}`] } })
bridge.onLook((all) => { for (const [name, value] of Object.entries(all)) document.documentElement.style.setProperty(name, value) })
for (const e of ['dragover', 'drop']) addEventListener(e, (x) => x.preventDefault())
createRoot(document.getElementById('root')!).render(<StrictMode><QuickQuestion bridge={bridge} /></StrictMode>)
