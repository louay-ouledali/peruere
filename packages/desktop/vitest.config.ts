import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// The phone's screens take much from the window, under this name.
export default defineConfig({ resolve: { alias: { '@desk': fileURLToPath(new URL('./src/renderer/src', import.meta.url)) } } })
