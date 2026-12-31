import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseAst } from 'vite'
import { expect, it } from 'vitest'

/** People read "chat", so the models read it too, or they answer "in this session". Names of tools, fields and tables stay. */
const SRC = resolve(import.meta.dirname, '../../src')
const SQL = /\b(?:SELECT|INSERT|DELETE FROM|UPDATE|CREATE (?:VIRTUAL )?TABLE|WHERE|PRAGMA|ALTER TABLE|CREATE INDEX)\b|session = \?/
/** Not read by a model: words a user says to end a live talk, and names of Windows and of a website. */
const NOT_FOR_MODELS = ['talk/bye.ts', 'engine/windows.ts', 'programs/programs.ts', 'github/names.ts']

function texts(code: string): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = []
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) return n.forEach(walk)
    if (!n || typeof n !== 'object') return
    const x = n as { type?: string; value?: unknown; start: number; end: number }
    if (x.type === 'Literal' && typeof x.value === 'string') out.push({ start: x.start, end: x.end, text: code.slice(x.start, x.end) })
    else if (x.type === 'TemplateLiteral') {
      const t = n as { quasis: { start: number; end: number }[]; expressions: unknown[] }, whole = t.quasis.map((q) => code.slice(q.start, q.end)).join(' ')
      // The parts are judged by the whole of it, a single word between two values is a text too.
      for (const q of t.quasis) out.push({ start: q.start, end: q.end, text: SQL.test(whole) ? '' : code.slice(q.start, q.end) })
      t.expressions.forEach(walk)
    } else for (const v of Object.values(n)) walk(v)
  }
  walk(parseAst(code, { lang: 'ts' }))
  return out
}

it('no text for a model says "session" outside of names', () => {
  const found: string[] = []
  for (const file of readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'))) {
    const name = file.replaceAll('\\', '/')
    if (NOT_FOR_MODELS.includes(name)) continue
    for (const { text } of texts(readFileSync(join(SRC, file), 'utf8')))
      if (/(?<![\w-]|\w\.)[Ss]essions?(?![\w(:-]|\.\w)/.test(text.slice(1, -1)) && /\s/.test(text) && !SQL.test(text)) found.push(`${name}: ${text.slice(0, 80)}`)
  }
  expect(found).toEqual([])
})
