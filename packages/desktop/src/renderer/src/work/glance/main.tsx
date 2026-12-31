import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/outfit/wght.css'
import '@fontsource-variable/inter/wght.css'
import '@fontsource-variable/jetbrains-mono/wght.css'
import '../../styles.css'
import { Look } from './Look.tsx'

for (const e of ['dragover', 'drop']) addEventListener(e, (x) => x.preventDefault())
createRoot(document.getElementById('root')!).render(<StrictMode><Look /></StrictMode>)
