import { isBuiltin } from 'node:module'
import { isAbsolute, posix, relative, resolve } from 'node:path'
import type { Plugin } from 'vite'

const repo = resolve(import.meta.dirname, '../..')

export function packInventory(part: string): Plugin {
  return {
    name: 'peruere-pack-inventory',
    apply: 'build',
    generateBundle(_, bundle) {
      const modules = new Set<string>()
      const external = new Set<string>()
      const chunks = Object.values(bundle).filter((entry) => entry.type === 'chunk')
      const outputs = new Set(Object.keys(bundle))
      for (const chunk of chunks) {
        for (const id of Object.keys(chunk.modules)) modules.add(id)
        for (const id of [...chunk.imports, ...chunk.dynamicImports]) {
          const output = id.startsWith('.') ? posix.join(posix.dirname(chunk.fileName), id) : id
          if (!outputs.has(output) && !isBuiltin(id) && id !== 'electron') external.add(id)
        }
        if (part !== 'main') continue
        // These calls do not become Rollup imports.
        if (/\bcreateRequire\b/.test(chunk.code) && /['"]koffi['"]/.test(chunk.code)) external.add('koffi')
        if (chunk.code.includes('@fontsource-variable/') && chunk.code.includes('latin-ext-wght-normal.woff2')) {
          external.add('@fontsource-variable/inter')
          external.add('@fontsource-variable/outfit')
        }
      }
      // Vite can extract CSS to an asset and remove its JavaScript chunk.
      for (const id of this.getModuleIds()) {
        if (/\.css(?:\?|$)/.test(id)) modules.add(id)
      }
      const inputs = [...modules].map((id) => id.replace(/^\0/, '').split('?')[0]!)
        .filter(isAbsolute).map((id) => relative(repo, id).replaceAll('\\', '/'))
        .filter((id) => !isAbsolute(id) && !id.startsWith('../')).sort()
      this.emitFile({
        type: 'asset',
        fileName: 'pack-inventory.json',
        source: JSON.stringify({ inputs, external: [...external].sort() }),
      })
    },
  }
}
