/** The rule of the look: what does something is a button, and only a word inside a sentence is underlined. See the end of ui/clear.css. */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parseAst } from 'vite'
import { expect, it } from 'vitest'

const root = join(import.meta.dirname, '../..')
const files = ['desktop/src/renderer/src', 'android/web/src'].flatMap((d) => readdirSync(join(root, d), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx')).map((f) => join(root, d, f)))

interface Node { type: string; start: number; [key: string]: any }
const is = (x: unknown): x is Node => !!x && typeof (x as Node).type === 'string'
const inside = (x: Node): Node[] => Object.values(x).flatMap((v) => (Array.isArray(v) ? v.filter(is) : is(v) ? [v] : []))
const tag = (x: Node): string => (x.type === 'JSXElement' ? (x['openingElement'].name.name ?? '') : '')
const attribute = (x: Node, name: string): string | null => {
  const a = x['openingElement'].attributes.find((a: Node) => a.type === 'JSXAttribute' && a['name'].name === name)
  if (!a) return null
  return a.value?.type === 'Literal' ? String(a.value.value) : ''
}
const classes = (x: Node): string[] => (x.type === 'JSXElement' ? (attribute(x, 'className') ?? '').split(' ') : [])
const isLink = (x: Node): boolean => classes(x).includes('link')
/** Words of a sentence, also in one of the ways a line can go. A value that is only put in, such as a name, doesn't count. A link with such words around it is left alone. */
const words = (x: Node): boolean => {
  if (x.type === 'JSXText' || x.type === 'Literal') return typeof x['value'] === 'string' && /\p{L}/u.test(x['value'])
  if (x.type === 'JSXExpressionContainer') return words(x['expression'])
  if (x.type === 'ConditionalExpression') return words(x['consequent']) || words(x['alternate'])
  if (x.type === 'LogicalExpression') return words(x['right'])
  if (x.type === 'TemplateLiteral') return (x['quasis'] as Node[]).some((q) => /\p{L}/u.test(q['value'].raw))
  return (x.type === 'JSXElement' || x.type === 'JSXFragment') && !isLink(x) && (x['children'] as Node[]).some(words)
}
/** Words that stand there as they are, not in {braces}. */
const plain = (x: Node): boolean => (x.type === 'JSXText' && /\p{L}/u.test(x['value'])) || ((x.type === 'JSXElement' || x.type === 'JSXFragment') && !isLink(x) && (x['children'] as Node[]).some(plain))
/** How the words of a part can end, in each way a line can go. null when it has none, an empty list when nobody can say, as for a name that is put in. */
const ends = (x: Node): string[] | null => {
  if (x.type === 'JSXText' || x.type === 'Literal') return typeof x['value'] === 'string' && x['value'].trim() ? [x['value'].trim()] : null
  if (x.type === 'JSXEmptyExpression') return null
  if (x.type === 'JSXExpressionContainer') return ends(x['expression'])
  if (x.type === 'ConditionalExpression') { const a = ends(x['consequent']), b = ends(x['alternate']); return a || b ? [...(a ?? []), ...(b ?? [])] : null }
  if (x.type === 'LogicalExpression') return ends(x['right'])
  if (x.type === 'TemplateLiteral') { const last = (x['quasis'] as Node[]).at(-1)!['value'].raw.trim(); return last ? [last] : [] }
  if (x.type === 'JSXElement' || x.type === 'JSXFragment') {
    if (isLink(x)) return null
    for (const c of [...(x['children'] as Node[])].reverse()) { const e = ends(c); if (e) return e }
    return null
  }
  return []
}
/** Is the sentence over where this link stands, with nothing left to say after it? `path` goes from the sentence down to the link. */
const afterwards = (path: Node[]): boolean => {
  let before: string[] | null = null
  for (let i = path.length - 2; i >= 0; i--) {
    const kids = path[i]!['children'] as Node[] | undefined, at = kids?.indexOf(path[i + 1]!) ?? -1
    if (at < 0) continue
    if (kids!.slice(at + 1).some(words)) return false
    for (let k = at - 1; k >= 0 && !before; k--) before = ends(kids![k]!)
  }
  return !!before?.some((s) => /[.?!]$/.test(s))
}
/** A sign and words for the same act that are never on the screen at the same time. */
const APART = new Set(['desktop/src/renderer/src/ui/MyNotes.tsx: All notes'])

const bad: string[] = []
for (const file of files) {
  const code = readFileSync(file, 'utf8'), where = (x: Node): string => `${relative(root, file).replaceAll('\\', '/')}:${code.slice(0, x.start).split('\n').length}`
  const icons: [string, Node][] = [], buttons = new Map<string, Node>()
  const walk = (x: Node, sentence: Node | null, path: Node[]): void => {
    path = [...path, x]
    if (x.type === 'JSXElement') {
      const name = tag(x)
      if (name === 'p' || name === 'small') { sentence = x; path = [x] }
      if (name === 'IconButton') {
        const tip = attribute(x, 'tip')
        if (tip === null) bad.push(`${where(x)}: this IconButton says nothing when pointed at. Give it a tip.`)
        else if (tip) icons.push([tip, x])
      }
      if (name === 'Button') { const text = (x['children'] as Node[]).filter((c) => c.type === 'JSXText').map((c) => c['value'].trim()).join(''); if (text) buttons.set(text, x) }
      if (isLink(x) && sentence) {
        const around = (sentence['children'] as Node[]).some(words), alone = classes(x).includes('alone')
        if (afterwards(path) && !alone) bad.push(`${where(x)}: a link after a finished sentence. It is a button: make the <p> a <div> and put the words in a <span>.`)
        else if (!around && !alone) bad.push(`${where(x)}: a link with no words around it. Write className="link alone", or use <Button>.`)
        if (alone && (sentence['children'] as Node[]).some(plain)) bad.push(`${where(x)}: a link inside a sentence. Take "alone" away.`)
      }
    }
    for (const c of inside(x)) walk(c, sentence, path)
  }
  walk(parseAst(code, { lang: 'tsx' }) as unknown as Node, null, [])
  for (const [tip, x] of icons) if (buttons.has(tip) && !APART.has(`${where(x).split(':')[0]}: ${tip}`)) bad.push(`${where(x)}: “${tip}” is a sign here and a button with words at line ${where(buttons.get(tip)!).split(':')[1]}. Keep one of the two.`)
}

it('what does something looks like it, everywhere in the window and on the phone', () => {
  expect(files.length).toBeGreaterThan(80)
  expect(bad).toEqual([])
})
