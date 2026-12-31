import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parseAst } from 'vite'
import { describe, expect, it } from 'vitest'

/**
 * Every text the user reads is short and plain. Read out of the code: what stands between tags, in the attributes a user
 * sees or hears, in notices, and in the errors that reach the window.
 */
const root = join(import.meta.dirname, '../..')
const SEEN = new Set(['title', 'text', 'tip', 'placeholder', 'aria-label', 'lead', 'label', 'alt'])
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) && !f.endsWith('.d.ts') ? [p] : [] })

type Node = { type: string; start: number; [k: string]: unknown }
/** The words written out inside an expression: a text, the fixed parts of a template, both ends of a choice. */
function written(n: Node | null | undefined): Node[] {
  if (!n) return []
  if (n.type === 'Literal') return typeof n.value === 'string' ? [n] : []
  if (n.type === 'TemplateLiteral') return [{ type: 'Literal', start: n.start, value: (n.quasis as { value: { cooked: string } }[]).map((q) => q.value.cooked).join('X') }]
  if (n.type === 'ConditionalExpression') return [...written(n.consequent as Node), ...written(n.alternate as Node)]
  if (n.type === 'LogicalExpression') return [...written(n.left as Node), ...written(n.right as Node)]
  if (n.type === 'BinaryExpression' && n.operator === '+') return [...written(n.left as Node), ...written(n.right as Node)]
  return []
}
function texts(path: string): { at: string; text: string }[] {
  const code = readFileSync(path, 'utf8'), out: { at: string; text: string }[] = []
  const put = (all: Node[]): void => { for (const n of all) out.push({ at: `${relative(root, path).replaceAll('\\', '/')}:${code.slice(0, n.start).split('\n').length}`, text: String(n.value).replace(/\s+/g, ' ').trim() }) }
  const walk = (n: unknown, child = false): void => {
    if (Array.isArray(n)) { for (const x of n) walk(x, child); return }
    if (!n || typeof n !== 'object') return
    const node = n as Node
    if (node.type === 'JSXText') put([node])
    if (node.type === 'JSXExpressionContainer' && child) put(written(node.expression as Node))
    if (node.type === 'JSXAttribute' && SEEN.has((node.name as { name: string }).name)) {
      const v = node.value as Node | null
      put(written(v?.type === 'JSXExpressionContainer' ? (v.expression as Node) : v))
    }
    if ((node.type === 'NewExpression' || node.type === 'CallExpression') && ['Error', 'notify'].includes((node.callee as { name?: string }).name ?? '')) put(written((node.arguments as Node[])[0]))
    for (const [k, v] of Object.entries(node)) if (v && typeof v === 'object') walk(v, k === 'children')
  }
  walk(parseAst(code, { lang: path.endsWith('x') ? 'tsx' : 'ts' }))
  return out
}

const wrong = (t: string): string | null =>
  /[—–]/.test(t) ? 'a long dash' : /[←-⇿➔-➾·•]/.test(t) ? 'an arrow or a dot in the middle' : /\b[A-Z]{3,} [A-Z]{3,}\b/.test(t) ? 'all capitals'
    : /\b(sessions?|schedules?|scheduled)\b/i.test(t) && /\s/.test(t) ? 'a word of the code' : /\b(please|oops)\b/i.test(t) ? 'Please or Oops' : /(\.\.\.|…)$/.test(t) && t !== 'X…' /* the mark of a cut */ ? 'three dots at the end' : t.length > 220 && !t.startsWith('X [') /* a note to the model under what a command printed */ ? 'too long' : null

describe('the words on the screen', () => {
  it('are short and plain', () => {
    const all = ['desktop/src/renderer/src', 'desktop/src/main', 'android/web/src', 'core/src', 'shared/src'].flatMap((d) => files(join(root, d))).flatMap(texts)
    expect(all.length).toBeGreaterThan(2_000)
    expect(all.flatMap(({ at, text }) => { const why = wrong(text); return why ? [`${at} ${why}: ${text.slice(0, 260)}`] : [] })).toEqual([])
  })
})
