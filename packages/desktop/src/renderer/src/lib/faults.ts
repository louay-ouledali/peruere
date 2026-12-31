/** One fault from a look at the changes. */
export interface Fault { file: string; line?: number; name: string; text: string }

const SIGN = /^(\s*)([-*+]\s+|\d{1,2}[.)]\s+|#{1,6}\s+)?(?:\*\*|__)?\s*(?:(?:in|file)\s+)?(.*)$/i
/** Between two signs a name may hold anything, such as `app/[id]/page.tsx` or a space. Without them it ends at the first space. */
const QUOTED = /^[`"“]([^`"”]+)[`"”]/, BARE = /^((?:[\p{L}\p{N}_@.+()[\]~$-]+[\\/])*[\p{L}\p{N}_@.+()[\]~$-]*[\p{L}\p{N}_\])-]\.[A-Za-z]\w{0,9})(?![\w\\/])/u
const NUMBER = String.raw`\s*(?::|,?\s*\(?(?:at\s+|on\s+)?lines?\s*:?\s*)(\d+)(?:\s*[-–]\s*\d+)?\)?`, AFTER = new RegExp(`^${NUMBER}`, 'i'), WITHIN = new RegExp(`${NUMBER}$`, 'i')
const KNOWN = /\.(?:[cm]?[jt]sx?|py|rs|go|java|kts?|c|h|cc|cpp|hpp|cs|rb|php|swift|s?css|less|html?|vue|svelte|astro|json|ya?ml|toml|md|sql|sh|ps1|bat|xml|gradle|lua|dart)$/i
/** A line that begins with a place: "- `src/a.ts:12` It breaks", "2. **src/a.ts, line 12**: It breaks". Without the number of a line it has to look like a file beyond doubt. */
function placeAt(line: string): { indent: number; file: string; line?: number; rest: string } | null {
  const [, space = '', sign, words = ''] = SIGN.exec(line)!, quoted = QUOTED.exec(words), m = quoted ?? BARE.exec(words)
  if (!m) return null
  const within = quoted && WITHIN.exec(quoted[1]!), file = (within ? quoted[1]!.slice(0, within.index) : m[1]!).trim(), left = words.slice(m[0].length).replace(/^[`"”]/, ''), after = within ? null : AFTER.exec(left), n = within?.[1] ?? after?.[1]
  if (!file || (!n && !(sign && (quoted ? KNOWN.test(file) || /^\S+[\\/]\S+$/.test(file) : /[\\/]/.test(file))))) return null
  const rest = left.slice(after?.[0].length ?? 0).replace(/^(?:\*\*|__)/, '')
  // A name goes on after it: this was no place, but the beginning of something else.
  if (rest && !/^[\s:,.—–-]/.test(rest)) return null
  return { indent: space.length, file: file.replaceAll('\\', '/'), ...(n ? { line: Number(n) } : {}), rest: rest.replace(/^\s*[:,.—–-]*\s*/, '') }
}
const plain = (s: string): string => s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/^\s*(?:\*\*|__)+|(?:\*\*|__)+\s*$/g, '').trim()

/** The task that looks for faults, by the title the service gives it. */
export const LOOK = 'A look at the changes'
/** The same words for the chat: the name of each fault stands out, and its reason begins on a line of its own. Otherwise both run into one sentence. */
export function faultWords(answer: string): string {
  const lines = answer.split('\n')
  let code = false
  return lines.map((line, i) => {
    if (/^\s*(?:```|~~~)/.test(line)) code = !code
    const at = code ? null : placeAt(line), next = lines[i + 1] ?? ''
    if (!at?.rest || /[*_]{2}/.test(line) || !line.trimEnd().endsWith(at.rest.trimEnd())) return line
    const name = at.rest.trimEnd(), begin = line.trimEnd().slice(0, -name.length)
    return `${begin}**${name}**${/^\s+(?![-*+]\s|\d+[.)]\s)\S/.test(next) ? '  ' : ''}`
  }).join('\n')
}

/** What the model wrote about the changes, as a list. Models don't keep to a form exactly, so every line counts that begins with a place. */
export function readFaults(answer: string): Fault[] {
  const out: Fault[] = [], body = answer.replace(/\n+Not read, because it didn't fit:[^]*$/, '')
  let code = false, set = 3
  for (const line of body.split('\n')) {
    if (/^\s*(?:```|~~~)/.test(line)) code = !code
    const at = code ? null : placeAt(line), last = out.at(-1)
    // One that is set in further than the fault above it belongs to that one.
    if (at && at.indent <= set) { set = at.indent; out.push({ file: at.file, ...(at.line ? { line: at.line } : {}), name: plain(at.rest), text: '' }) } else if (last) last.text += `${line}\n`
  }
  return out.slice(0, 20).map((f) => {
    let { name, text } = f
    text = text.replace(/^(?: {2,4}|\t)/gm, '').trim()
    // Without words of its own the first line of the reason is the name.
    if (!name) { const [first = '', ...rest] = text.split('\n'); name = plain(first.replace(/^[-*+]\s+/, '')); text = rest.join('\n').trim() }
    const end = name.length > 100 ? /^.{20,}?[.!?](?=\s)/.exec(name)?.[0] : undefined
    if (end) { text = `${name.slice(end.length).trim()}${text ? `\n\n${text}` : ''}`; name = end }
    return { ...f, name: name.replace(/[.:]$/, '') || 'Look at this place', text }
  })
}
export const placeOf = (f: Fault): string => `${f.file}${f.line ? `:${f.line}` : ''}`
/** What goes into the message when a fault, or all that are left, shall be mended. */
export const mendWords = (all: Fault[]): string => `${all.length === 1 ? 'Look at this fault. If it is real, mend it' : 'Look at these faults, one after the other. Mend those that are real'}, and say how you checked it.\n\n${all.map((f) => `- \`${placeOf(f)}\` ${f.name}${f.text ? `\n${f.text.replace(/^(?=.)/gm, '  ')}` : ''}`).join('\n')}`
