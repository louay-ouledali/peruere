import { fileURLToPath } from 'node:url'
import MagicString from 'magic-string'
import type { Plugin } from 'vite'
import { find } from './find.ts'

const root = fileURLToPath(new URL('../src/renderer/src/', import.meta.url)).replaceAll('\\', '/')
const lang = `${root}lib/lang.ts`
/** The pages of the phone app. They are built with the window's own code and need the same step. */
const phone = fileURLToPath(new URL('../../android/web/src/', import.meta.url)).replaceAll('\\', '/')

/** Puts `t` around the texts of the window while it is built. Only literals in the code change, never what comes in while it runs. */
export function words(): Plugin {
  return {
    name: 'words',
    enforce: 'pre',
    transform(code, id) {
      const file = id.split('?')[0]!.replaceAll('\\', '/')
      if (!(file.startsWith(root) || file.startsWith(phone)) || !/\.tsx?$/.test(file) || file.endsWith('.d.ts') || file === lang) return null
      const { edits } = find(code, file)
      if (!edits.length) return null
      const out = new MagicString(code)
      for (const e of edits) if (e.end > e.start) out.overwrite(e.start, e.end, e.put); else if (e.put) out.appendLeft(e.start, e.put)
      // On the first line, so the lines stay where they are.
      out.prepend(`import { t as _t, parts as _p, said as _s, local as _l } from ${JSON.stringify(lang)}; `)
      return { code: out.toString(), map: out.generateMap({ hires: 'boundary', source: file }) }
    },
  }
}
