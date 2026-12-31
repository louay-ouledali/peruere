import { plain } from './entities.ts'

/** One element of a page. Text is a string among the children. */
export interface Node { tag: string; attrs: Record<string, string>; children: (Node | string)[]; up: Node | null }

const EMPTY = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])
/** Their content is no HTML. */
const RAW = new Set(['script', 'style', 'textarea', 'title', 'noscript', 'iframe', 'xmp', 'noembed', 'noframes'])
/** Opening one of these ends an open one of the same family, because many pages leave out the end. */
const ENDS: Record<string, string[]> = { li: ['li'], dt: ['dt', 'dd'], dd: ['dt', 'dd'], tr: ['tr', 'td', 'th'], td: ['td', 'th'], th: ['td', 'th'], option: ['option'], thead: ['tr', 'td', 'th'], tbody: ['thead', 'tr', 'td', 'th'], tfoot: ['tbody', 'tr', 'td', 'th'] }
const FENCE: Record<string, string[]> = { li: ['ul', 'ol'], dt: ['dl'], dd: ['dl'] }
const CLOSES_P = new Set(['p', 'div', 'ul', 'ol', 'dl', 'table', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'section', 'article', 'blockquote', 'pre', 'figure', 'form', 'header', 'footer', 'nav', 'main', 'aside', 'hr'])
/** Deeper than this nothing is nested any more, only added. No honest page needs it. */
const DEEPEST = 256, MOST_NODES = 150_000
const isName = (c: number): boolean => (c >= 97 && c <= 122) || (c >= 65 && c <= 90)

/** Reads HTML the way browsers do in the usual cases: missing ends, wrong ends, bare attributes. Never fails and takes time only in proportion to the length. */
export function parse(html: string): Node {
  const root: Node = { tag: '#root', attrs: {}, children: [], up: null }
  // For each raw element, whether an end was missing once: then it is missing for all later ones as well.
  const endless = new Set<string>()
  let open = root, depth = 0, at = 0, count = 0
  const text = (s: string): void => { if (s) open.children.push(plain(s)) }
  const close = (tags: string[], fence: string[] = ['table']): void => {
    for (let n: Node | null = open, up = 0; n && n !== root; n = n.up, up++) {
      if (tags.includes(n.tag)) { open = n.up!; depth -= up + 1; return close(tags, fence) }
      if (fence.includes(n.tag)) return
    }
  }
  while (at < html.length && count < MOST_NODES) {
    const lt = html.indexOf('<', at)
    if (lt < 0) { text(html.slice(at)); break }
    const c = html.charCodeAt(lt + 1)
    if (c === 33 || c === 63) {
      text(html.slice(at, lt))
      const note = html.startsWith('<!--', lt), end = html.indexOf(note ? '-->' : '>', lt + 2)
      if (end < 0) break
      at = end + (note ? 3 : 1)
      continue
    }
    if (c === 47) {
      text(html.slice(at, lt))
      const end = html.indexOf('>', lt)
      if (end < 0) break
      const tag = /^[a-zA-Z][\w:-]*/.exec(html.slice(lt + 2, Math.min(end, lt + 40)))?.[0].toLowerCase()
      at = end + 1
      if (!tag) continue
      let n: Node | null = open, up = 0
      while (n && n !== root && n.tag !== tag && up < DEEPEST) { n = n.up; up++ }
      // An end inside a cell doesn't close what was opened outside of the table.
      if (n && n !== root && n.tag === tag) { open = n.up!; depth -= up + 1 }
      continue
    }
    if (!isName(c)) { text(html.slice(at, lt + 1)); at = lt + 1; continue }
    text(html.slice(at, lt))
    const [node, next, self] = tagAt(html, lt + 1)
    at = next
    count++
    const { tag } = node
    if (CLOSES_P.has(tag)) { if (open.tag === 'p') { open = open.up!; depth-- } }
    else if (ENDS[tag]) close(ENDS[tag], FENCE[tag])
    node.up = open
    open.children.push(node)
    if (RAW.has(tag)) {
      const end = endless.has(tag) ? -1 : endOf(html, tag, at)
      if (end < 0) { endless.add(tag); if (tag === 'script' || tag === 'style') break; continue }
      const inside = html.slice(at, end)
      node.children.push(tag === 'title' || tag === 'textarea' ? plain(inside) : inside)
      at = html.indexOf('>', end) + 1 || html.length
    } else if (!EMPTY.has(tag) && !self && depth < DEEPEST) { open = node; depth++ }
  }
  return root
}
function endOf(html: string, tag: string, from: number): number {
  for (let i = html.indexOf('</', from); i >= 0; i = html.indexOf('</', i + 2)) if (html.slice(i + 2, i + 2 + tag.length).toLowerCase() === tag) return i
  return -1
}
function tagAt(html: string, from: number): [Node, number, boolean] {
  const space = (i: number): boolean => { const c = html.charCodeAt(i); return c === 32 || (c >= 9 && c <= 13) }
  let i = from
  while (i < html.length && !space(i) && html[i] !== '>' && html[i] !== '/') i++
  const node: Node = { tag: html.slice(from, Math.min(i, from + 40)).toLowerCase(), attrs: {}, children: [], up: null }
  let self = false
  while (i < html.length) {
    while (i < html.length && space(i)) i++
    if (html[i] === '>') return [node, i + 1, self]
    if (html[i] === '/' ) { self = html[i + 1] === '>'; i++; continue }
    const a = i
    while (i < html.length && !space(i) && html[i] !== '=' && html[i] !== '>' && !(html[i] === '/' && html[i + 1] === '>')) i++
    const name = html.slice(a, Math.min(i, a + 60)).toLowerCase()
    while (i < html.length && space(i)) i++
    let value = ''
    if (html[i] === '=') {
      i++
      while (i < html.length && space(i)) i++
      const q = html[i]
      if (q === '"' || q === '\'') { const e = html.indexOf(q, i + 1); if (e < 0) return [node, html.length, false]; value = html.slice(i + 1, e); i = e + 1 } else { const b = i; while (i < html.length && !space(i) && html[i] !== '>') i++; value = html.slice(b, i) }
    } else if (i === a) i++
    if (name && name !== '__proto__' && !Object.hasOwn(node.attrs, name)) node.attrs[name] = plain(value)
  }
  return [node, i, self]
}

/** Every element in the order of the page. Without calling itself, so a deep page is no danger. */
export function* walk(from: Node): Generator<Node> {
  const next: Node[] = [from]
  for (let n = next.pop(); n; n = next.pop()) {
    yield n
    for (let i = n.children.length - 1; i >= 0; i--) { const c = n.children[i]!; if (typeof c !== 'string') next.push(c) }
  }
}
/** All words below an element, in the order of the page. */
export function wordsOf(from: Node): string {
  const next: (Node | string)[] = [from], out: string[] = []
  for (let n = next.pop(); n !== undefined; n = next.pop()) {
    if (typeof n === 'string') { out.push(n); continue }
    if (n.tag === 'script' || n.tag === 'style' || n.tag === 'noscript') continue
    for (let i = n.children.length - 1; i >= 0; i--) next.push(n.children[i]!)
    if (n !== from && !INLINE.has(n.tag)) out.push(' ')
  }
  return out.join('').replace(/\s+/g, ' ').trim()
}
/** Words go on through these without a gap. */
export const INLINE = new Set(['a', 'abbr', 'b', 'bdi', 'bdo', 'big', 'cite', 'code', 'data', 'del', 'dfn', 'em', 'font', 'i', 'ins', 'kbd', 'mark', 'q', 's', 'samp', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'tt', 'u', 'var', 'wbr'])
