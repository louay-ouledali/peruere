import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { BRAND } from '../../shared/src/brand.ts'
import { words } from '../../desktop/words/plugin.ts'
import { ownWords } from './words.ts'

/** The screens for the app. Gradle packs what lands in out/www. */
export default defineConfig({
  root: import.meta.dirname, base: '/', plugins: [...(process.env['PERUERE_WORDS'] ? [words(), ownWords()] : []), react(), { name: 'title', transformIndexHtml: () => [{ tag: 'title', children: BRAND.name }] }],
  resolve: { alias: { '@desk': resolve(import.meta.dirname, '../../desktop/src/renderer/src') }, dedupe: ['react', 'react-dom', 'zustand', 'motion'] },
  build: { outDir: 'out/www', emptyOutDir: true, target: 'chrome111', assetsInlineLimit: 0, modulePreload: { polyfill: false } },
})
