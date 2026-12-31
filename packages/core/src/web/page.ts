import { day, facts, type Facts } from './facts.ts'
import { INLINE, parse, walk, wordsOf, type Node } from './html.ts'

export interface Link { text: string; address: string }
/** A page after reading: only what a person came for. */
export interface Page {
  address: string
  title: string
  site: string
  date?: string
  by?: string
  /** The address of the picture the site shows for this page. */
  picture?: string
  /** One paragraph, heading ("## "), list item ("- ") or table row per entry. */
  blocks: string[]
  links: Link[]
  facts: Facts
  language?: string
  /** The page is nearly empty without its programs. */
  bare: boolean
  /** It says itself that it has to be paid, so nothing else is tried to read it. */
  paid?: true
}

const NEVER = new Set(['script', 'style', 'noscript', 'template', 'svg', 'math', 'iframe', 'object', 'canvas', 'video', 'audio', 'button', 'select', 'textarea', 'input', 'dialog', 'nav', 'head', 'form'])
const JUNK = new Set(['catlinks', 'nav', 'navbar', 'navigation', 'menu', 'sidebar', 'footer', 'cookie', 'cookies', 'consent', 'gdpr', 'onetrust', 'didomi', 'newsletter', 'subscribe', 'social', 'share', 'sharing', 'related', 'recommended', 'recommendations', 'promo', 'advert', 'advertisement', 'ads', 'ad', 'banner', 'popup', 'modal', 'breadcrumb', 'breadcrumbs', 'comments', 'respond', 'pagination', 'toolbar', 'skip', 'masthead', 'sponsored', 'paywall', 'editsection', 'navbox', 'toc', 'reflist', 'references'])
const MOST = 400_000

function hidden({ attrs: a }: Node): boolean {
  return 'hidden' in a || a['aria-hidden'] === 'true' || (!!a['style'] && /display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?![.\d])|opacity\s*:\s*0(?![.\d])|(?:left|top|text-indent)\s*:\s*-\d{4}/i.test(a['style']))
}
function junk({ tag, attrs: a }: Node): boolean {
  if (tag === 'aside' || tag === 'footer' || /^(navigation|banner|contentinfo|complementary|search|dialog|alertdialog)$/.test(a['role'] ?? '')) return true
  const names = `${(a['class'] ?? '').slice(0, 400)} ${(a['id'] ?? '').slice(0, 100)}`
  return names.length > 1 && names.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).some((w) => JUNK.has(w))
}

/** Reads one page. `address` is where it ended after redirects. */
export function readPage(html: string, address: string): Page {
  const root = parse(html), metas: Record<string, string> = {}, scripts: string[] = []
  let title = '', heading = '', base = address, language: string | undefined, time: string | undefined, body: Node = root
  const mains: Node[] = []
  for (const n of walk(root)) {
    const { attrs: a } = n
    if (n.tag === 'meta') { const k = (a['property'] ?? a['name'] ?? a['itemprop'] ?? '').toLowerCase(); if (k && a['content'] && !Object.hasOwn(metas, k)) metas[k] = a['content'].replace(/\s+/g, ' ').trim().slice(0, 1_000) }
    else if (n.tag === 'title' && !title) title = wordsOf(n)
    else if (n.tag === 'h1' && !heading) heading = wordsOf(n)
    else if (n.tag === 'html') language = a['lang']?.slice(0, 12)
    else if (n.tag === 'base' && a['href']) base = absolute(a['href'], address) ?? address
    else if (n.tag === 'body' && body === root) body = n
    else if (n.tag === 'time' && !time) time = day(a['datetime'])
    else if (n.tag === 'script' && /^application\/ld\+json/i.test(a['type'] ?? '')) scripts.push(String(n.children[0] ?? ''))
    if (n.tag === 'main' || n.tag === 'article' || a['role'] === 'main' || a['itemprop'] === 'articleBody') mains.push(n)
  }
  const known = facts(scripts), all = flow(body, base, true)
  // The part the page itself calls the main one, unless it holds only a little of what is there.
  let best = all
  for (const m of mains.slice(0, 12)) { const f = flow(m, base, true); if (f.size > all.size * 0.4 && (best === all || f.size > best.size)) best = f }
  // Some pages carry a name like "sidebar" around everything.
  if (best.size < 200) { const f = flow(body, base, false); if (f.size > best.size * 3) best = f }
  // An encyclopedia says when an article was begun. What counts there is the last change.
  const a = known.article, date = (/\.wiki[a-z]+\.org$/.test(new URL(address).hostname) ? a?.changed : undefined) ?? a?.date ?? day(metas['article:published_time'] ?? metas['datepublished'] ?? metas['date'] ?? metas['dc.date'] ?? metas['article:modified_time']) ?? time
  const by = a?.by ?? (metas['author'] && !/^https?:/.test(metas['author']) ? metas['author'].slice(0, 100) : undefined)
  const picture = [metas['og:image:secure_url'], metas['og:image'], metas['twitter:image'], a?.picture, known.recipes[0]?.picture].map((p) => p && absolute(p, base)).find(Boolean)
  return {
    address, title: (metas['og:title'] || heading || title || a?.title || new URL(address).hostname).slice(0, 300), site: siteOf(address), blocks: best.blocks, links: best.links, facts: known,
    bare: best.size < 300 && html.length > 2_000 && !known.recipes.length, ...(a?.paid ? { paid: true as const } : {}), ...(date ? { date } : {}), ...(by ? { by } : {}), ...(picture ? { picture } : {}), ...(language ? { language } : {}),
  }
}
export const siteOf = (address: string): string => new URL(address).hostname.replace(/^www\./, '')
export function absolute(href: string, base: string): string | null {
  try { const u = new URL(href.trim(), base); return (u.protocol === 'https:' || u.protocol === 'http:') && u.href.length <= 4_000 ? u.href : null } catch { return null }
}

/** A mail that is only a web page, as words. What a person wouldn't see is left out here too. */
export const letterOf = (html: string): string => flow(parse(html), 'https://mail.google.com/', false).blocks.join('\n')
/** The text below one element as blocks, and the links in it. */
function flow(from: Node, base: string, strict: boolean): { blocks: string[]; links: Link[]; size: number } {
  const blocks: string[] = [], links: Link[] = [], seen = new Set<string>()
  let line = '', linked = 0, size = 0, lead = ''
  const end = (): void => {
    const s = line.replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').trim()
    // A row of links is a menu, also when nobody calls it one.
    if (s && !(linked > 0 && s.length > 30 && linked / s.length > 0.85 && !lead)) { if (s !== blocks.at(-1)?.replace(/^(?:#+|-) /, '')) { blocks.push(lead + s); size += s.length } }
    line = ''; linked = 0; lead = ''
  }
  const next: (Node | string | (() => void))[] = [from]
  for (let n = next.pop(); n !== undefined && size < MOST; n = next.pop()) {
    if (typeof n === 'string') { line += n.replace(/\s+/g, ' '); continue }
    if (typeof n === 'function') { n(); continue }
    if (NEVER.has(n.tag) || hidden(n) || (strict && n !== from && n.tag !== 'body' && n.tag !== 'main' && n.tag !== 'article' && junk(n))) continue
    const push = (after?: () => void): void => { if (after) next.push(after); for (let i = (n as Node).children.length - 1; i >= 0; i--) next.push((n as Node).children[i]!) }
    if (n.tag === 'br') { line += '\n'; continue }
    if (n.tag === 'pre') { end(); line = wordsPre(n); const s = line.slice(0, 20_000).trimEnd(); line = ''; if (s.trim()) { blocks.push(s); size += s.length } continue }
    if (n.tag === 'a') {
      const at = n.attrs['href'] ? absolute(n.attrs['href'], base) : null, from = line.length
      push(() => {
        const words = line.slice(from).replace(/\s+/g, ' ').trim()
        linked += words.length
        const clean = at?.replace(/#.*$/, '')
        if (clean && words.length > 1 && !seen.has(clean) && links.length < 400 && clean !== base.replace(/#.*$/, '')) { seen.add(clean); links.push({ text: words.slice(0, 200), address: clean }) }
      })
      continue
    }
    if (INLINE.has(n.tag)) { push(); continue }
    if (n.tag === 'td' || n.tag === 'th') { if (line.trim()) line += ' | '; push(); continue }
    if (n.tag === 'tr') { end(); push(end); continue }
    // Cells may hold paragraphs. The row stays one line.
    if (inRow(n)) { line += ' '; push(); continue }
    end()
    if (/^h[1-6]$/.test(n.tag)) lead = '## '
    else if (n.tag === 'li') lead = '- '
    push(end)
  }
  end()
  // A heading with nothing below it says nothing.
  return { blocks: blocks.filter((b, i) => !(b.startsWith('## ') && (i === blocks.length - 1 || blocks[i + 1]!.startsWith('## ')) && b.length < 40)), links, size }
}
function inRow(n: Node): boolean { for (let u = n.up, i = 0; u && i < 6; u = u.up, i++) { if (u.tag === 'td' || u.tag === 'th') return wordsShort(u); if (u.tag === 'table') return false } return false }
/** Old pages build their whole layout from tables. Only a small cell is a cell. */
function wordsShort(cell: Node): boolean { let n = 0; for (const x of walk(cell)) for (const c of x.children) if (typeof c === 'string' && (n += c.length) > 400) return false; return true }
function wordsPre(from: Node): string { let out = ''; const next: (Node | string)[] = [from]; for (let n = next.pop(); n !== undefined; n = next.pop()) { if (typeof n === 'string') out += n; else if (n.tag === 'br') out += '\n'; else for (let i = n.children.length - 1; i >= 0; i--) next.push(n.children[i]!) } return out }
