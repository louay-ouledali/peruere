import { parseAst } from 'vite'

/**
 * Which literals in the code of the window a person reads. The plugin and the collector both use this and nothing else,
 * so what is collected is what gets looked up. Only literals that stand in the code count, never a value that comes in while it runs.
 * When it is not sure, it leaves the text as it is and says so.
 */

export interface Edit { start: number; end: number; put: string }
export interface Found { key: string; start: number }
export interface Unsure { start: number; text: string }

type Node = { type: string; start: number; end: number; [k: string]: unknown }
const isNode = (x: unknown): x is Node => !!x && typeof x === 'object' && typeof (x as Node).type === 'string'

/** Attributes and object fields a person sees or hears. Not `name` and not `words`: they hold ids and words for a model too. */
const SEEN = new Set(['title', 'text', 'tip', 'label', 'lead', 'placeholder', 'aria-label', 'aria-description', 'alt', 'says', 'does', 'what', 'hint', 'example', 'sub', 'note', 'why', 'ask'])
/** Attributes and fields that never hold anything to read, however much it looks like a sentence. */
const NEVER = new Set(['className', 'class', 'id', 'key', 'href', 'src', 'type', 'role', 'style', 'd', 'viewBox', 'htmlFor', 'rel', 'target', 'accept', 'pattern', 'autoComplete', 'data-kind', 'kind', 'icon', 'look', 'tipAt', 'method', 'fontFamily', 'font', 'transform', 'points', 'fill', 'stroke', 'mask', 'clipPath'])
/** Whatever is handed to these goes to the core, to a model, to the browser or into the console. Functions among it are still read. */
const SENDS = /^(call|send|ask|post|fetch|emit|push|invoke|say|putToChat|askAbout|writeWords|write|setItem|getItem|removeItem|querySelector|querySelectorAll|closest|matches|addEventListener|removeEventListener|dispatchEvent|getElementById|createElement|setAttribute|setProperty|log|warn|error|debug|test|match|replace|replaceAll|split|join|startsWith|endsWith|includes|indexOf|has|get|set|add|toLocaleString|toLocaleDateString|toLocaleTimeString|DateTimeFormat|NumberFormat|RegExp|URL)$/
const COMPARES = new Set(['==', '===', '!=', '!==', '<', '>', '<=', '>=', 'in', 'instanceof'])

const LETTER = /\p{L}/u
/** A value with small words around it, such as `${n} minutes`. Not a style, not the name of a class and nothing for the code. */
const phrase = (key: string): boolean => /(^|[\s}|])\p{Ll}{2,}(\s|$|[.,:|}])/u.test(key) && /\s/.test(key) && !/[<>=;/\\#[\]()`\n]|\d(px|s)\b|\}px\b/.test(key) && !CODES.has(key)
const CODES = new Set(['service {0}', 'group {0}', 'connect {0}', 'theme look design {0}', 'file {0} {1}', '{0} everything.zip', 'one {0}', 'made in {0}', 'chat {0}'])
/** Files whose sentences stay as they are, wherever they stand, each with why. What is marked as shown (between tags, a title) still counts. */
export const LEFT: Record<string, string> = {
  'lib/times.ts': 'Each language has its own words in it.',
  'lib/ask.ts': 'Goes to the model.',
  'lib/point.ts': 'Goes to the model.',
  'lib/remarks.ts': 'Goes to the model.',
  'lib/formula.ts': 'Names of functions in a table of figures.',
  'lib/walls.ts': 'Paths of drawings.',
  'lib/qr.ts': 'Paths of drawings.',
  'voice/stroke.ts': 'Paths of drawings.',
  'lib/paint.ts': 'Names of programming languages.',
}
/** Keys of the keyboard, as the browser names them. */
const KEY_NAMES = /^(Tab|Enter|Escape|Shift|Alt|Control|Meta|Arrow\w+|Home|End|PageUp|PageDown|Backspace|F\d+)$/
/** Sentences that leave the window or are compared in another file than the one they stand in. */
export const KEPT = new Set<string>([
  // Compared in another file than the one that makes them.
  'Stopped.', 'Ctrl K', 'Windows',
  // Sent to a model, or part of the name of a file.
  'Look at this fault. If it is real, mend it', 'Look at these faults, one after the other. Mend those that are real', 'What is this? Explain it in a few sentences.', 'What went wrong here, and what can I do about it?', 'Write down the text in this picture, as it stands there.', 'Translate the text in this picture into the language I usually write in.', 'Use the skill "{0}" for this: ', 'Part of the page.png', 'English', 'German', 'French', 'Spanish', 'Italian', 'Turkish', 'Arabic', 'Portuguese', 'Polish',
])
/** The same for one file alone, because the words are shown elsewhere. */
const KEPT_IN: Record<string, readonly string[]> = {
  // Two groups of the list of chats that have no heading. They are found by these names.
  'lib/days.ts': ['Today', 'Pinned'],
  // What the browser calls files that are dragged in.
  'lib/shelf.ts': ['Files'],
}
/** A letter, and either more than one word or a capital at the start. */
const readable = (s: string): boolean => LETTER.test(s) && (/\s/.test(s.trim()) || /^\s*\p{Lu}/u.test(s)) && !/^(https?:|[./#@]|[a-z]+(\.[a-z]+)+$)/.test(s)
/** Plain words, also a single small one. Only for places where nothing but words can stand. */
const spoken = (s: string): boolean => /^[.,;:\s]*\p{L}[\p{L}\s'’]*[.,;:\s]*$/u.test(s) && s.trim().length > 1
/** Fields whose words are always shown. The others may hold a name for the code as well. */
const SHOWN = new Set(['title', 'text', 'tip', 'label', 'placeholder', 'aria-label', 'alt', 'note'])
/** Looks like something to read, where nothing says whether it is shown. */
const sentence = (s: string): boolean => /^\p{Lu}[\p{Ll}']*[ ,:]\S/u.test(s) || /^\p{Lu}\p{Ll}+[.?!…]?$/u.test(s)

/** Text between tags, as React shows it: lines are trimmed where they break, empty ones go, and what is left is joined by one space. */
export function shownText(raw: string): string {
  const lines = raw.split(/\r\n|\n|\r/)
  return lines.map((l, i) => { let x = l.replace(/\t/g, ' '); if (i) x = x.replace(/^ +/, ''); if (i < lines.length - 1) x = x.replace(/ +$/, ''); return x }).filter(Boolean).join(' ')
}
const quoted = (s: string): string => JSON.stringify(s)
/** `_t` gives words, `_p` gives words with parts of the page among them. */
const CALL = '_t', PARTS = '_p'
/** `_s` looks up what the core says, `_l` gives numbers and dates the right language. */
const SAYS = '_s', PLACE = '_l'
/** Fields that hold a sentence of the core, or of what the core and the window share. `text` and `name` are not among them: they mostly hold what a person wrote. */
const SAID = new Set(['problem', 'error', 'why', 'note', 'reason', 'hint', 'fault', 'warning', 'label', 'line', 'title', 'does', 'says', 'lead', 'about', 'group'])
/** The others, in the few files where they hold such a sentence too. */
const SAID_IN: Record<string, readonly string[]> = {
  'ui/Tell.tsx': ['text', 'name'], 'screens/Accounts.tsx': ['text', 'name'], 'screens/Look.tsx': ['name'], 'ui/Themes.tsx': ['name'], 'screens/FirstLaunch.tsx': ['name', 'text'],
  'screens/Services.tsx': ['name', 'text'], 'screens/Abilities.tsx': ['name', 'text'], 'work/Begins.tsx': ['name'], 'ui/Clash.tsx': ['text'], 'work/Follow.tsx': ['text'],
}
/** What these give or hold is such a sentence. */
const SAID_BY = new Set(['wrongTimes', 'untilWords', 'lossOf', 'failedName', 'WHOLE_NAMES', 'FROM_WORDS', 'NOT_IN_IT', 'ARTS'])
/** Tags that stand inside a sentence. Any other tag, and every part of the app such as a button, ends it. */
const INLINE = new Set(['a', 'b', 'i', 'em', 'strong', 'u', 'code', 'kbd', 'span', 'small', 'mark', 'q', 'sub', 'sup', 'time', 'abbr', 'button'])

const bare = (n: Node): Node => (n.type === 'ParenthesizedExpression' ? bare(n.expression as Node) : n)
/** A name, or a field of one: it can be written down a second time without doing anything twice. */
const simple = (n: Node): boolean => n.type === 'Identifier' || (n.type === 'ChainExpression' && simple(n.expression as Node)) || (n.type === 'MemberExpression' && !n.computed && simple(n.object as Node))
const cookedOf = (n: Node): string[] => (n.quasis as { value: { cooked: string | null } }[]).map((q) => q.value.cooked ?? '')
/** One side of a choice between one and many: words, or words with plain values in them. */
const side = (n: Node): boolean => (n.type === 'Literal' ? typeof n.value === 'string' && !/[|{}]/.test(n.value) : n.type === 'TemplateLiteral' && (n.expressions as Node[]).every((x) => simple(bare(x))) && !cookedOf(n).some((s) => /[|{}]/.test(s)))

/** `n === 1 ? 'file' : 'files'` in any of its spellings. */
function oneOrMany(n: Node): { of: Node; one: Node; many: Node } | null {
  const c = bare(n), test = c.type === 'ConditionalExpression' ? bare(c.test as Node) : null
  if (test?.type !== 'BinaryExpression') return null
  const right = bare(test.right as Node), of = bare(test.left as Node), first = bare(c.consequent as Node), second = bare(c.alternate as Node), sign = String(test.operator)
  if (right.type !== 'Literal' || right.value !== 1 || !simple(of) || !side(first) || !side(second)) return null
  return sign === '===' || sign === '==' ? { of, one: first, many: second } : sign === '!==' || sign === '!=' || sign === '>' ? { of, one: second, many: first } : null
}

/** A sentence with places for its values, while it is put together from the code. */
class Whole {
  key = ''
  /** What is handed over. A plain value is written down, anything else stays where it stands in the code, because words inside it are looked up too. */
  readonly #args: { source: string; node?: Node }[] = []
  readonly #code: string
  readonly #core: (n: Node) => boolean
  constructor(code: string, core: (n: Node) => boolean) { this.#code = code; this.#core = core }

  #place(n: Node): number {
    if (!simple(bare(n))) return this.#args.push({ source: '', node: n }) - 1
    const plain = this.#code.slice(bare(n).start, bare(n).end), source = this.#core(n) ? `${SAYS}(${plain})` : plain, at = this.#args.findIndex((a) => a.source === source)
    return at >= 0 ? at : this.#args.push({ source }) - 1
  }
  value(n: Node): void {
    const pick = oneOrMany(n)
    if (!pick) { this.key += `{${this.#place(n)}}`; return }
    const at = this.#place(pick.of), text = (s: Node): string => (s.type === 'Literal' ? String(s.value) : cookedOf(s).map((q, i) => (i ? `{${this.#place((s.expressions as Node[])[i - 1]!)}}${q}` : q)).join(''))
    let one = text(pick.one), many = text(pick.many)
    // Only an ending is chosen, as in file and files: the whole word goes in.
    const word = /^\p{Ll}{0,3}$/u.test(one) && /^\p{Ll}{0,3}$/u.test(many) ? /\p{L}+$/u.exec(this.key)?.[0] ?? '' : ''
    if (word) { this.key = this.key.slice(0, -word.length); one = word + one; many = word + many }
    this.key += `{${at}|${one}|${many}}`
  }
  /** The call, laid around what stays in the code between these two places. */
  edits(start: number, end: number, open: string, close: string): Edit[] {
    const out: Edit[] = []
    let from = start, put = open
    for (const a of this.#args) {
      if (!a.node) { put += `, ${a.source}`; continue }
      out.push({ start: from, end: a.node.start, put: `${put}, ` })
      from = a.node.end; put = ''
    }
    out.push({ start: from, end, put: put + close })
    return out
  }
}

export function find(code: string, file: string): { edits: Edit[]; found: Found[]; unsure: Unsure[] } {
  const edits: Edit[] = [], found: Found[] = [], unsure: Unsure[] = []
  const tree = parseAst(code, { lang: file.endsWith('.tsx') ? 'tsx' : 'ts' }, file) as unknown as Node
  const lib = /[\\/]lib[\\/]/.test(file)
  const is = (f: string): boolean => file.replaceAll('\\', '/').endsWith(f), left = Object.keys(LEFT).some(is)
  const told = is('lib/told.ts')
  const toldWords = /^(?:this folder|the folder above|the internet|this computer|something|what this project needs|that|the packages of this project|this project|the parts of this project)$/
  const toldPhrase = (text: string): boolean => told && (/^(?:,? |\. )\p{L}/u.test(text) || toldWords.test(text) || /^(?:what |the folder |\{0\} and )/.test(text))
  const isSentence = (text: string): boolean => sentence(told ? text.replace(/^[~!]/, '') : text)
  // What this file compares with, so it must stay as it is written here.
  const compared = new Set<string>(Object.entries(KEPT_IN).flatMap(([f, all]) => (is(f) ? all : [])))
  const gather = (n: unknown): void => {
    if (Array.isArray(n)) { for (const x of n) gather(x); return }
    if (!n || typeof n !== 'object') return
    const node = n as Node
    for (const x of node.type === 'BinaryExpression' && COMPARES.has(String(node.operator)) ? [node.left, node.right] : node.type === 'SwitchCase' ? [node.test] : []) if (isNode(x) && x.type === 'Literal' && typeof x.value === 'string') compared.add(x.value)
    // A list by these names, as in `{ 'Needs you': 0 }`.
    if (node.type === 'Property' && !node.computed && isNode(node.key) && node.key.type === 'Literal' && typeof node.key.value === 'string') compared.add(node.key.value)
    for (const v of Object.values(node)) if (v && typeof v === 'object') gather(v)
  }
  gather(tree)
  const asked = new Set([...SAID, ...Object.entries(SAID_IN).flatMap(([f, all]) => (is(f) ? all : []))])
  /** It comes from the core while the window runs, so it is looked up then. */
  const core = (n: Node): boolean => {
    const c = bare(n)
    if (c.type === 'ChainExpression' || c.type === 'TSNonNullExpression') return core(c.expression as Node)
    if (c.type === 'Identifier') return SAID_BY.has(String(c.name))
    if (c.type === 'CallExpression') return core(c.callee as Node) && (c.callee as Node).type === 'Identifier'
    return c.type === 'MemberExpression' && (c.computed ? core(c.object as Node) && (c.object as Node).type === 'Identifier' : asked.has(String((c.property as Node).name)))
  }
  /** A sentence that is handed around before it is shown. It is taken unless there is a reason not to. */
  const promoted = (text: string): boolean => !left && (isSentence(text) || toldPhrase(text)) && !compared.has(text) && !KEPT.has(text) && !KEY_NAMES.test(text)
  const doubt = (start: number, text: string): void => { if (isSentence(text)) unsure.push({ start, text }) }
  const loose = (n: Node): void => { if (typeof n.value !== 'string') return; if (promoted(n.value)) edits.push({ start: n.start, end: n.end, put: `${word(n, n.value)})` }); else doubt(n.start, n.value) }
  const word = (n: Node, key: string): string => { found.push({ key, start: n.start }); return `${CALL}(${quoted(key)}` }

  /** `seen`: a person reads what this gives. `sure`: and nothing but words can stand here, so a single small word counts too. */
  const take = (n: unknown, seen: boolean, attr = false, sure = false): void => {
    if (!isNode(n)) return
    switch (n.type) {
      case 'Literal': {
        if (typeof n.value !== 'string') return
        if (seen && (readable(n.value) || (sure && spoken(n.value)))) { const put = `${word(n, n.value)})`; edits.push({ start: n.start, end: n.end, put: attr ? `{${put}}` : put }) }
        else if (!seen) loose(n)
        else if (LETTER.test(n.value) && n.value.length > 1) unsure.push({ start: n.start, text: n.value })
        return
      }
      case 'TemplateLiteral': {
        const fixed = cookedOf(n), values = n.expressions as Node[], all = new Whole(code, core)
        fixed.forEach((s, i) => { if (i) all.value(values[i - 1]!); all.key += s })
        const { key } = all, whole = key.replace(/\{\d+\|([^|]*)\|[^|]*?\}(?!\s*[^|{}]*\|)/g, '$1').replace(/\{\d+\}/g, ' ').replace(/\s+/g, ' ').trim()
        if ((seen ? (readable(whole) || phrase(key)) && /\p{L}{2}/u.test(whole) : (promoted(whole) || (told ? toldPhrase(key) : !left && phrase(key))) && !KEPT.has(key) && !/^I mean version|\nI mean version/.test(key)) && !fixed.some((s) => /[{}]/.test(s))) {
          edits.push(...all.edits(n.start, n.end, word(n, key), ')'))
          // A plain value is written down in the call already.
          for (const v of values) if (!oneOrMany(v) && !simple(bare(v))) take(v, seen, false, seen)
          return
        }
        if (isSentence(whole)) unsure.push({ start: n.start, text: key })
        // Values side by side with nothing between them: small words among them are shown too.
        for (const v of values) take(v, seen, false, seen && !LETTER.test(whole))
        return
      }
      case 'ConditionalExpression': visit(n.test); take(n.consequent, seen, false, sure); take(n.alternate, seen, false, sure); return
      case 'LogicalExpression': if (n.operator === '&&') visit(n.left); else take(n.left, seen, false, sure); take(n.right, seen, false, sure); return
      case 'BinaryExpression': if (n.operator === '+') { take(n.left, seen); take(n.right, seen) } else visit(n); return
      case 'ArrayExpression': for (const x of n.elements as unknown[]) take(x, seen); return
      case 'TSAsExpression': case 'TSSatisfiesExpression': case 'TSNonNullExpression': case 'ParenthesizedExpression': case 'JSXExpressionContainer': take(n.expression, seen, false, sure); return
      default:
        if (seen && core(n)) edits.push({ start: n.start, end: n.start, put: `${SAYS}(` }, { start: n.end, end: n.end, put: ')' })
        visit(n)
    }
  }

  const calleeName = (c: Node): string => (c.type === 'Identifier' ? String(c.name) : c.type === 'MemberExpression' && isNode(c.property) ? String(c.property.name ?? '') : '')

  function visit(n: unknown): void {
    if (Array.isArray(n)) { for (const x of n) visit(x); return }
    if (!isNode(n)) return
    if (n.type.startsWith('TS') && !['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSEnumDeclaration', 'TSModuleDeclaration'].includes(n.type)) return
    switch (n.type) {
      case 'ImportDeclaration': case 'ExportAllDeclaration': case 'ImportExpression': return
      case 'ExportNamedDeclaration': if (n.declaration) visit(n.declaration); return
      case 'PropertyDefinition': visit(n.value); return
      case 'Literal': loose(n); return
      case 'TemplateLiteral': take(n, false); return
      case 'BinaryExpression': if (COMPARES.has(String(n.operator))) { for (const x of [n.left, n.right]) if (isNode(x) && x.type !== 'Literal') visit(x); return } break
      case 'SwitchCase': visit(n.consequent); return
      case 'MemberExpression': visit(n.object); if (n.computed && isNode(n.property) && n.property.type !== 'Literal') visit(n.property); return
      case 'Property': {
        const k = n.key as Node, name = k.type === 'Identifier' ? String(k.name) : k.type === 'Literal' ? String(k.value) : ''
        if (n.computed) visit(k)
        if (NEVER.has(name)) { if (isNode(n.value) && n.value.type !== 'Literal' && n.value.type !== 'TemplateLiteral') visit(n.value); return }
        if (SEEN.has(name) && !lib) take(n.value, true, false, SHOWN.has(name)); else visit(n.value)
        return
      }
      case 'JSXElement': {
        const open = n.openingElement as Node, tag = String((open.name as Node).name ?? '')
        // What a part of the app is handed under any name, it shows. A tag of the browser only shows what is listed above.
        if (/^\p{Lu}/u.test(tag)) for (const a of open.attributes as Node[]) {
          const v = a.value
          if (a.type === 'JSXAttribute' && isNode(v) && v.type === 'Literal' && typeof v.value === 'string' && !SEEN.has(String((a.name as Node).name)) && !NEVER.has(String((a.name as Node).name)) && promoted(v.value)) edits.push({ start: v.start, end: v.end, put: `{${word(v, v.value)})}` })
          else visit(a)
        }
        else visit(open.attributes)
        if (tag === 'style' || tag === 'script' || tag === 'code') { for (const c of n.children as Node[]) if (c.type === 'JSXElement') visit(c); return }
        children(n.children as Node[], tag === 'option' || tag === 'title')
        return
      }
      case 'JSXFragment': children(n.children as Node[]); return
      case 'JSXAttribute': {
        const name = String((n.name as Node).name ?? ''), v = n.value
        if (!isNode(v) || NEVER.has(name)) { if (isNode(v) && v.type === 'JSXExpressionContainer' && isNode(v.expression) && v.expression.type !== 'Literal' && v.expression.type !== 'TemplateLiteral') visit(v.expression); return }
        if (SEEN.has(name)) take(v, true, v.type === 'Literal', SHOWN.has(name))
        else if (v.type === 'JSXExpressionContainer') visit(v.expression)
        else if (v.type === 'Literal') doubt(v.start, String(v.value))
        else visit(v)
        return
      }
      case 'NewExpression': {
        const name = calleeName(n.callee as Node), args = n.arguments as Node[]
        // What an error says is shown to the user.
        if (name === 'Error' && !lib) { if (args[0]?.type !== 'Literal' || (!compared.has(String(args[0].value)) && !KEPT.has(String(args[0].value)))) take(args[0], true); return }
        if (name === 'RegExp' || name === 'URL' || name.endsWith('Format') || name.endsWith('Event')) return
        break
      }
      case 'CallExpression': {
        const callee = n.callee as Node, name = calleeName(callee), args = n.arguments as Node[]
        visit(callee)
        if (/^toLocale(Date|Time)?String$/.test(name)) {
          const [where] = args
          // Without a language, or with the English written down, it follows the window. Any other one is meant.
          if (!where) edits.push({ start: n.end - 1, end: n.end - 1, put: `${PLACE}()` })
          else if (code.slice(where.start, where.end) === '[]' || (where.type === 'Literal' && /^en\b/.test(String(where.value)))) edits.push({ start: where.start, end: where.end, put: `${PLACE}(${code.slice(where.start, where.end)})` })
          return
        }
        if (name === 'notify') { take(args[0], true); visit(args.slice(1)); return }
        // A setter of the window: a whole sentence in it is something to show.
        if (/^set[A-Z]/.test(name) && !lib && !/^set(Item|Attribute|Property|Timeout|Interval)/.test(name)) {
          for (const a of args) if (a.type === 'Literal' && typeof a.value === 'string') take(a, /^\p{Lu}[^ ]* /u.test(a.value)); else take(a, false)
          return
        }
        if (SENDS.test(name)) { for (const a of args) if (a.type === 'ArrowFunctionExpression' || a.type === 'FunctionExpression' || a.type === 'CallExpression') visit(a); return }
        visit(args)
        return
      }
    }
    for (const [k, v] of Object.entries(n)) if (k !== 'type' && v && typeof v === 'object') visit(v)
  }

  /** One thing between two tags, on its own. */
  function alone(c: Node): void {
    if (c.type === 'JSXText') {
      const text = shownText(String(c.value)), key = text.trim()
      if (!LETTER.test(key)) return
      const lead = text.slice(0, text.indexOf(key)), trail = text.slice(lead.length + key.length)
      edits.push({ start: c.start, end: c.end, put: `{${lead ? `${quoted(lead)} + ` : ''}${word(c, key)})${trail ? ` + ${quoted(trail)}` : ''}}` })
    } else if (c.type === 'JSXExpressionContainer') take(c.expression, true, false, true)
    else visit(c)
  }

  /** The words of one thing between two tags, or null when it is a value or a tag. */
  const wordsOf = (c: Node): string | null => {
    if (c.type === 'JSXText') return shownText(String(c.value))
    const inner = c.type === 'JSXExpressionContainer' ? (c.expression as Node) : null
    return inner?.type === 'Literal' && typeof inner.value === 'string' ? inner.value : null
  }
  const picks = (c: Node): boolean => c.type === 'JSXExpressionContainer' && !!oneOrMany(c.expression as Node)

  /**
   * A sentence with values or tags in the middle, such as `Open <a>the page</a> and type in <b>{code}</b>.`, is one text with places,
   * because other languages put them elsewhere. What only stands before or after a sentence stays outside of it.
   */
  function joined(run: Node[], plain: boolean): boolean {
    const speaks = (c: Node): boolean => picks(c) || LETTER.test(wordsOf(c) ?? '')
    const first = run.findIndex(speaks), last = run.findLastIndex(speaks)
    if (first < 0) return false
    const head = wordsOf(run[first]!), tail = wordsOf(run[last]!)
    const from = head !== null && (/^\s*\p{Lu}/u.test(head) || /^\p{L}/u.test(head)) ? first : 0
    const to = tail !== null && /(?:[\p{L}\p{N}]|[.?!:…]\s*)$/u.test(tail) ? last : run.length - 1
    const mine = run.slice(from, to + 1)
    if (mine.every((c) => wordsOf(c) !== null) || mine.some((c) => /[{}]/.test(wordsOf(c) ?? ''))) return false
    const all = new Whole(code, core)
    for (const c of mine) { const text = wordsOf(c); if (text !== null) all.key += text; else all.value(c.type === 'JSXExpressionContainer' ? (c.expression as Node) : c) }
    const key = all.key.trim(), lead = all.key.slice(0, all.key.indexOf(key)), trail = all.key.slice(lead.length + key.length)
    for (const c of run.slice(0, from)) alone(c)
    found.push({ key, start: mine[0]!.start })
    edits.push(...all.edits(mine[0]!.start, mine.at(-1)!.end, `${lead ? `{${quoted(lead)}}` : ''}{${plain ? CALL : PARTS}(${quoted(key)}`, `)}${trail ? `{${quoted(trail)}}` : ''}`))
    for (const c of mine) if (wordsOf(c) === null && !picks(c) && !(c.type === 'JSXExpressionContainer' && simple(bare(c.expression as Node)))) alone(c)
    for (const c of run.slice(to + 1)) alone(c)
    return true
  }

  /** `plain`: only words may stand here, no parts of the page. */
  function children(all: Node[], plain = false): void {
    let run: Node[] = []
    const end = (): void => { if (run.length && !joined(run, plain)) for (const c of run) alone(c); run = [] }
    for (const c of all) {
      const inner = c.type === 'JSXExpressionContainer' ? (c.expression as Node).type : ''
      if (c.type === 'JSXText' || (inner && inner !== 'JSXEmptyExpression' && inner !== 'SequenceExpression') || (c.type === 'JSXElement' && INLINE.has(String(((c.openingElement as Node).name as Node).name ?? '')))) run.push(c)
      else { end(); visit(c) }
    }
    end()
  }

  visit(tree)
  return { edits: edits.sort((a, b) => a.start - b.start || a.end - b.end), found: found.sort((a, b) => a.start - b.start), unsure: unsure.sort((a, b) => a.start - b.start) }
}
