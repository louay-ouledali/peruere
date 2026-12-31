import { parseAst } from 'vite'

/**
 * What the core says to a person: errors, notices, and the words the core and the window share. The core keeps its English, because a model reads much of it too.
 * The window looks these sentences up when it shows them. A sentence that is put together from pieces is written down whole, once for each way it can come out.
 */

type Node = { type: string; start: number; [k: string]: unknown }
const isNode = (x: unknown): x is Node => !!x && typeof x === 'object' && typeof (x as Node).type === 'string'

/** Fields that reach the window. The same as in find.ts, and `text` and `name` only where a person reads them. */
const FIELDS = new Set(['problem', 'error', 'why', 'note', 'reason', 'hint', 'fault', 'warning', 'label', 'line', 'title', 'does', 'says', 'lead', 'about', 'message'])
const FIELDS_IN: [RegExp, readonly string[]][] = [
  [/shared\/src\/(theme|services|mail|talk|voice|draw|schedule|hardware|connector)\.ts$/, ['name', 'text']],
  [/core\/src\/(accounts|news|schedule|follow|day|connect)\//, ['text']],
]
/** Only a model reads these. */
const FOR_MODELS = /core\/src\/(agent\/(slim|code)|better\/(exam|tasks)|plan\/exam|accounts\/(world|exam)|engine\/prompts?|measure)|\/tools?\.ts$|shared\/src\/(tuning|mix)\.ts$/
/** In the shared files every sentence that is given back is for a person, apart from these. */
const GIVES = /shared\/src\/(schedule|until|tests|shop|clash|theme|whole|chats|connector|team|day|conflicts)\.ts$|desktop\/src\/main\/(dictate|glance|quick|rewrite)\.ts$/
/** Nobody speaks to a person like this: such a sentence is for the model. */
const TO_MODEL = /\b[Tt]he user\b|\bthe user's\b|your (whole|final) answer|into your answer|belongs to your task|\b[a-z]+_[a-z]+\b|^(Mend|Repair|Write the words again)\b/
/** What stands inside another sentence as a value. */
export const ALSO = ['today at {0}', 'tomorrow at {0}', 'yesterday at {0}', 'a day', 'an hour', 'a minute', '{0} days', '{0} hours', '{0} minutes', 'Allow: {0}']

const MOST = 8, PLACE = '\u0000'
/** Every way this can come out, with a sign where a value stands. */
function ways(n: unknown): string[] {
  if (!isNode(n)) return [PLACE]
  switch (n.type) {
    case 'Literal': return [typeof n.value === 'string' || typeof n.value === 'number' ? String(n.value) : PLACE]
    case 'ParenthesizedExpression': case 'TSAsExpression': case 'TSNonNullExpression': case 'TSSatisfiesExpression': return ways(n.expression)
    case 'ConditionalExpression': return few([...ways(n.consequent), ...ways(n.alternate)])
    case 'LogicalExpression': return n.operator === '&&' ? [PLACE] : few([...ways(n.left), ...ways(n.right)])
    // With a number it is a sum, not a sentence.
    case 'BinaryExpression': return n.operator === '+' && ![n.left, n.right].some((x) => isNode(x) && typeof x.value === 'number') ? joined([ways(n.left), ways(n.right)]) : [PLACE]
    case 'TemplateLiteral': {
      const quasis = n.quasis as { value: { cooked: string | null } }[], values = n.expressions as Node[]
      return joined(quasis.flatMap((q, i) => [[q.value.cooked ?? ''], ...(i < values.length ? [ways(values[i])] : [])]))
    }
    default: return [PLACE]
  }
}
const few = (all: string[]): string[] => { const one = [...new Set(all)]; return one.length > MOST ? [PLACE] : one }
/** Side by side. With too many ways, the pieces that differ become places, the last ones first. */
function joined(parts: string[][]): string[] {
  const all = parts.map((p) => p)
  while (all.reduce((n, p) => n * p.length, 1) > MOST) { const at = all.findLastIndex((p) => p.length > 1); all[at] = [PLACE] }
  return all.reduce<string[]>((made, p) => made.flatMap((a) => p.map((b) => a + b)), [''])
}
/** With numbered places, or null when a person would find nothing to read in it. */
export function keyOf(way: string): string | null {
  let n = 0
  const text = way.replace(/\u0000+/g, PLACE).trim()
  if (/[{}]/.test(text) || TO_MODEL.test(text) || text.length > 500 || text.split('\n').length > 4) return null
  const words = text.replaceAll(PLACE, ' ').match(/\p{L}{2,}/gu) ?? [], letters = words.join('').length
  if (!text.includes(PLACE) ? !words.length || !/^[\p{Lu}\p{N}“"]/u.test(text) || (words.length < 2 && !/^\p{Lu}\p{Ll}+[.?!]?$/u.test(text)) : words.length < 2 || letters < 8 || !/^[\p{Lu}\p{N}“"\u0000]/u.test(text)) return null
  return text.replaceAll(PLACE, () => `{${n++}}`)
}

/** The phone app in Kotlin: what it asks before something risky, and why something didn't work. */
export function kotlin(code: string): { key: string; start: number }[] {
  const out = new Map<string, number>()
  for (const m of code.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) {
    const text = m[1]!.replace(/\$\{[^}]*\}|\$\w+/g, PLACE).replace(/\\n/g, '\n').replace(/\\(.)/g, '$1'), key = / /.test(text.trim()) ? keyOf(text) : null
    if (key && !out.has(key)) out.set(key, m.index)
  }
  return [...out].map(([key, start]) => ({ key, start }))
}

/** The texts of the phone app that Android asks for by a name: the lock and the notices. */
export const resources = (xml: string): { key: string; start: number }[] => [...xml.matchAll(/<string name="[^"]+">([^<]+)<\/string>/g)].map((m) => ({ key: m[1]!.replace(/\\(['"])/g, '$1').replaceAll('&lt;', '<').replaceAll('&amp;', '&'), start: m.index }))

export function sayings(code: string, file: string): { key: string; start: number }[] {
  const at = file.replaceAll('\\', '/'), out = new Map<string, number>()
  if (FOR_MODELS.test(at)) return []
  const shared = GIVES.test(at), fields = new Set([...FIELDS, ...FIELDS_IN.flatMap(([f, all]) => (f.test(at) ? all : []))])
  const take = (n: Node): void => { for (const w of ways(n)) { const key = keyOf(w); if (key && !out.has(key)) out.set(key, n.start) } }
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) { for (const y of x) walk(y); return }
    if (!isNode(x)) return
    if (x.type.startsWith('TS') && !/^TS(As|Satisfies|NonNull)Expression$/.test(x.type)) return
    // Whatever is thrown says why, whichever kind it is.
    if (x.type === 'ThrowStatement' && isNode(x.argument) && x.argument.type === 'NewExpression') for (const a of x.argument.arguments as Node[]) take(a)
    if (x.type === 'NewExpression' && /Error$/.test(String((x.callee as Node).name ?? ''))) for (const a of x.arguments as Node[]) take(a)
    if (x.type === 'CallExpression' && (x.callee as Node).type === 'Super') for (const a of x.arguments as Node[]) take(a)
    if (x.type === 'Property' && !x.computed && isNode(x.value)) { const k = x.key as Node; if (fields.has(String(k.name ?? k.value))) take(x.value) }
    if (x.type === 'AssignmentExpression' && isNode(x.left) && x.left.type === 'MemberExpression' && !x.left.computed && fields.has(String((x.left.property as Node).name))) take(x.right as Node)
    if (shared && x.type === 'ReturnStatement' && isNode(x.argument)) take(x.argument)
    if (shared && x.type === 'ArrowFunctionExpression' && x.expression) take(x.body as Node)
    for (const [k, v] of Object.entries(x)) if (k !== 'type' && v && typeof v === 'object') walk(v)
  }
  walk(parseAst(code, { lang: 'ts' }, file))
  return [...out].map(([key, start]) => ({ key, start }))
}
