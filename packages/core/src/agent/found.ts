import type { AppEvent } from '@app/shared'

/**
 * Names in an answer that stand in nothing the model read. Asked for a list of repositories, a model once gave ten, and six of them were made up although the
 * true list lay before it. Words are compared, no model is asked. Only what claims to be found counts: general knowledge is never touched.
 */

/** Everything that tells a name apart from others, and nothing about how it is written. */
const bare = (t: string): string => t.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\s_\-`*"'“”„«»‘’]+/g, '')
/** Names of things everybody knows, which look like names of files or projects. */
const KNOWN = new Set('github gitlab bitbucket javascript typescript postgresql mysql mariadb sqlite nosql mongodb graphql nodejs node.js next.js nuxt.js vue.js react.js express.js three.js d3.js deno.js asp.net .net vb.net youtube linkedin facebook whatsapp iphone ipad macos ios powershell powerpoint onenote onedrive openai chatgpt deepseek pytorch tensorflow scikit-learn numpy fastapi django flask laravel springboot intellij pycharm webstorm phpstorm vscode visualstudio devops oauth oauth2 utf-8 utf8 iso-8601 cicd ci/cd tcp/ip and/or i/o a/b client/server input/output html5 css3 es6 http/2 http/3 json/xml w3schools stackoverflow wordpress woocommerce bigquery dynamodb cloudflare digitalocean airtable e-mail package.json tsconfig.json readme.md license.md index.html index.js index.ts requirements.txt pyproject.toml main.py app.py style.css styles.css config.json settings.json docker-compose.yml'.split(' ').map(bare))
/** One word that a person would not write in a sentence: with an underline, a dot, a slash, a digit between letters, or a capital in the middle. */
const ODD = /^(?=.*\p{L})[\p{L}\p{N}](?:[\p{L}\p{N}]|[_./@+#-](?=[\p{L}\p{N}])){2,99}$/u
const marked = (w: string): boolean => /[_/]|\.\p{L}|\p{Ll}\p{Lu}|\p{L}-\p{L}+-|\p{L}\p{N}+\p{L}/u.test(w)
const FILE = /(?<![\p{L}\p{N}_./\\-])[\p{L}\p{N}_./\\-]*[\p{L}\p{N}_-]\.(?:txt|md|py|jsx?|tsx?|mjs|json|html?|css|csv|xlsx?|docx?|pptx?|pdf|java|kt|cpp|cs|go|rs|rb|php|sh|ps1|bat|sql|ya?ml|toml|xml|svg|png|jpe?g|ini|log|zip|exe)(?![\p{L}\p{N}_-])/giu
const ADDRESS = /\bhttps?:\/\/[^\s<>"'`)\]]+/gi, QUOTE = /[“„«]([^“”„«»\n]{25,300})[”“»]/g
/** The sentence proposes, gives an example or speaks of something that shall come. */
const IDEA = /(?<!\p{L})(?:could|would|should|suggest\w*|recommend\w*|propos\w*|idea|ideas|example|for instance|e\.g|such as|like this|call it|name it|rename|create|will be|new file|missing|not (?:there|found)|no file|könnte\w*|vorschlag\w*|vorschlage|empfehl\w*|zum beispiel|z\.\s?b|nenn\w*|neue datei|fehlt|pourrai\w*|propose\w*|recommand\w*|par exemple|nouveau fichier|manque|podrías?|sugier\w*|recomiend\w*|por ejemplo|nuevo archivo|falta|يمكن|أقترح|مثلا|مثال)(?!\p{L})/iu

/** What a line of a list is about: its first word when that is a name, or what stands in bold or in code there. */
export function headOf(line: string): string | null {
  const t = line.replace(/^\s*(?:[-*•+]|\d{1,3}[.)])\s+|^\s*\|\s*/, ''), m = /^\[?(?:\*\*|__|`)+\[?([^*`\]\n]{2,100}?)\]?(?:\*\*|(?<!\w)__|`)/.exec(t) ?? /^\[([^\]\n]{2,100})\]\(/.exec(t) ?? /^([^\s|:,(–—]{3,100})(?=\s*(?:$|[|:,(–—]|-\s))/u.exec(t)
  return m ? m[1]!.trim().replace(/[:.,;]+$/, '') : null
}
const LINE = /^\s*(?:(?:[-*•+]|\d{1,3}[.)])\s+|\|(?!\s*:?-{2,}))/

/** A quote in another language is a translation, so only one whose words mostly stand there is compared letter by letter. */
function wrongQuote(quote: string, all: string): boolean {
  const words = quote.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3), same = words.filter((w) => all.includes(bare(w))).length
  return words.length >= 4 && same * 10 >= words.length * 6 && !quote.split(/\s*(?:…|\.\.\.|\[[^\]]*\])\s*/).every((p) => all.includes(bare(p.replace(/[.,;:!?]+$/, ''))))
}
/** `read`: everything the model could have it from. Gives back what stands nowhere there, in the words of the answer. */
export function invented(answer: string, read: string[]): string[] {
  const text = answer.slice(0, 30_000).replace(/```[\s\S]*?(?:```|$)/g, '\n'), all = read.map(bare).join('\n'), there = (n: string): boolean => { const b = bare(n); return b.length < 3 || KNOWN.has(b) || all.includes(b) }, out = new Set<string>()
  const miss = (n: string): void => { if (!there(n)) out.add(n) }
  let list: string[] = [], idea = false
  const close = (): void => {
    // A list of things that were found: some of them stand in what was read. Then all should.
    const names = list.filter((n) => ODD.test(n)), known = names.filter((n) => !KNOWN.has(bare(n)) && there(n)).length
    if (!idea && names.length >= 3 && known >= 2 && known * 4 >= names.length) for (const n of names) if (marked(n)) miss(n)
    list = []
  }
  let before = ''
  for (const line of text.split('\n')) {
    if (LINE.test(line)) { if (!list.length) idea = IDEA.test(before); const h = headOf(line); if (h) list.push(h) } else if (line.trim() && !/^\s{2,}/.test(line)) { close(); before = line }
    if (IDEA.test(line) || (LINE.test(line) && idea)) continue
    for (const m of line.replace(ADDRESS, ' ').matchAll(FILE)) if (!/^\W*(?:\.|\/)*\w{1,2}\.\w+$/.test(m[0])) miss(m[0].replaceAll('\\', '/').split('/').at(-1)!)
    for (const m of line.matchAll(ADDRESS)) miss(m[0].replace(/[.,;:!?*]+$/, '').replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, ''))
    for (const m of line.matchAll(QUOTE)) if (wrongQuote(m[1]!, all)) out.add(m[1]!)
  }
  close()
  return [...out].slice(0, 20)
}
/** What the model wrote itself with these is there from then on. */
const WRITING = new Set(['write_file', 'edit_file', 'make_file', 'make_chart', 'make_pictures', 'run_command', 'download', 'github', 'save_report', 'give_work'])
/**
 * Everything a model had before it in this chat, also what no longer fits into its window: the words of the user, results and files, but not its own answers.
 * Null when nothing was read, because then there is nothing to compare with.
 */
export function wasRead(events: AppEvent[], file: (id: string) => string[]): string[] | null {
  const good = new Set(events.flatMap((e) => (e.type === 'tool.done' && e.ok ? [e.callId] : []))), out: string[] = []
  let any = false
  for (const e of events) {
    if (e.type === 'message.added') out.push(e.text)
    else if (e.type === 'message.user') { out.push(e.text); for (const f of e.files ?? []) { any = true; out.push(f.name, ...file(f.id)) } }
    else if (e.type === 'tool.done') { out.push(e.output); for (const f of e.files ?? []) out.push(f.name); if (e.web) out.push(JSON.stringify(e.web)) }
    else if (e.type === 'answer.step') { for (const c of e.calls.filter((x) => good.has(x.callId))) if (WRITING.has(c.tool)) out.push(c.input.replaceAll('\\\\', '/').replaceAll('\\n', ' ')); else any = true }
    else if (e.type === 'session.begun') { any = true; out.push(e.text) }
    else if (e.type === 'answer.changed') for (const f of e.files) out.push(f.path)
    else if (e.type === 'piece.changed') { any = true; out.push(e.piece.report ?? '') }
  }
  return any ? out : null
}
export const sayNotFound = (names: string[]): string => `(This note comes from the app, and the user doesn't see it or your last answer. These stand in nothing you read in this chat: ${names.map((n) => `“${n.slice(0, 120)}”`).join(', ')}. Look into what you read, or read it again with your tools. Then give the whole answer once more, with only what really stands there. If one of them is your own idea or general knowledge, say that it is.)`
