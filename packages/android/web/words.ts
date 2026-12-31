import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Plugin } from 'vite'
import { ALSO, kotlin, resources } from '../../desktop/words/said.ts'

const main = resolve(import.meta.dirname, '../app/src/main'), languages = resolve(import.meta.dirname, '../../desktop/words')
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.kt$|[\\/]strings\.xml$/.test(p) ? [p] : [] })

/** What the phone says itself in one language: only its own texts, so the app doesn't carry every sentence of the computer a second time. */
export function ownIn(all: Record<string, string>): Record<string, string> {
  const own = new Set([...ALSO, ...files(main).flatMap((p) => { const text = readFileSync(p, 'utf8'); return (p.endsWith('.kt') ? kotlin(text) : resources(text)).map((s) => s.key) })])
  return Object.fromEntries(Object.entries(all).filter(([key, text]) => text && own.has(key)))
}
/** Puts them beside the screens. Gradle packs both, and Tongue.kt reads them. */
export function ownWords(): Plugin {
  return {
    name: 'own-words',
    closeBundle() {
      const to = resolve(import.meta.dirname, 'out/words')
      mkdirSync(to, { recursive: true })
      for (const l of ['de', 'fr']) { const from = join(languages, `said.${l}.json`); writeFileSync(join(to, `${l}.json`), JSON.stringify(existsSync(from) ? ownIn(JSON.parse(readFileSync(from, 'utf8')) as Record<string, string>) : {})) }
    },
  }
}
