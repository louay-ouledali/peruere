import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { words } from './words/plugin.ts'
import { packInventory } from './pack-inventory.ts'

export default defineConfig({
  main: {
    plugins: [packInventory('main')],
    build: {
      externalizeDeps: { exclude: ['@app/core', '@app/shared', 'ws', 'zod'] },
      rollupOptions: { input: { index: resolve('src/main/index.ts'), core: resolve('src/main/core.ts'), worker: resolve('src/main/worker.ts'), reader: resolve('src/main/reader.ts'), voice: resolve('src/main/voice.ts') }, external: ['koffi', /^pdfjs-dist/, 'node-pty', 'onnxruntime-node', 'bufferutil', 'utf-8-validate'] },
    },
  },
  preload: { plugins: [packInventory('preload')], build: { rollupOptions: { input: { index: resolve('src/preload/index.ts'), bar: resolve('src/preload/bar.ts'), quick: resolve('src/preload/quick.ts'), perch: resolve('src/preload/perch.ts'), dictate: resolve('src/preload/dictate.ts') }, output: { format: 'cjs', entryFileNames: '[name].cjs' } } } },
  // The tool leaves everything as it was written, with every remark. The window has to read all of it at each start.
  renderer: { build: { minify: true, rollupOptions: { input: { index: resolve('src/renderer/index.html'), bar: resolve('src/renderer/bar.html'), quick: resolve('src/renderer/quick.html'), perch: resolve('src/renderer/perch.html'), dictate: resolve('src/renderer/dictate.html'), rewrite: resolve('src/renderer/rewrite.html'), glance: resolve('src/renderer/glance.html') } } }, server: { port: 5190, strictPort: true }, plugins: [...(process.env['PERUERE_WORDS'] ? [words()] : []), react(), packInventory('renderer')] },
})
