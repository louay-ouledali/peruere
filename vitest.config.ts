import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Tests started from here, as the check of everything does, find the window's files under the same short name as in packages/desktop.
  resolve: { alias: { '@desk': fileURLToPath(new URL('./packages/desktop/src/renderer/src', import.meta.url)) } },
  // The server has tests of its own for `node --test`, see `npm test`.
  test: { include: ['packages/*/test/**/*.test.ts'], exclude: ['**/node_modules/**', 'packages/server/**'], testTimeout: 15_000 },
})
