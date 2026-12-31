import type { WebItem, WebService } from '@app/shared'
import { COLLECTIONS } from './collections.ts'
import { cookbookRecipe, dishOf } from './cookbook.ts'
import { day, type RecipeFacts } from './facts.ts'
import { asksForNews, headlines, type Item } from './feeds.ts'
import { cut, isCommon, terms } from './passages.ts'
import type { Spot } from './places.ts'
import type { Gate, Rules } from './gate.ts'
import { USER_AGENT } from './net.ts'
import { siteOf, type Page } from './page.ts'
import type { SignIn } from './signin.ts'
import { ABOUT_CODE, at, FILLER, hit, isName, json, known, list, matter, num, pages, text, tool, web, wiki, WIKIMEDIA, type Thing } from './shape.ts'
import type { Where } from './where.ts'

export type What = 'anything' | 'recipes' | 'places' | 'pictures' | 'news'
export interface Hit { title: string; address: string; /** The best pieces, when the service brings them. */ passages: string[]; date?: string; /** The address of a picture of this page. */ picture?: string; /** When the service brings the whole recipe. */ recipe?: RecipeFacts; /** What a card shows of a thing out of a collection. */ item?: Omit<WebItem, 'n' | 'title' | 'picture'> }
export interface Shot { /** A small copy. */ address: string; page: string; title?: string; width?: number; height?: number; by?: string; licence?: { name: string; address?: string }; /** It shows a work of art, not the place where that hangs. */ art?: true; /** It shows a building or a place from outside or as a whole. */ view?: true }
export interface Asking { gate: Gate; address: string; key?: string; /** The key came from signing in, so it is one for a while and not one of the account. */ signed?: true; signal?: AbortSignal; /** The headlines of a publisher, from the web or from what is kept for a few minutes. */ feed?: (address: string) => Promise<Item[]>; /** Where a place lies, for a collection that wants to know. */ spot?: (name: string) => Promise<Spot | undefined> }
export interface Query { text: string; what: What; language: string; most: number; /** The place of the tool `search` that was chosen. Without it the question goes to the whole web. */ place?: Where }

export interface Source {
  id: string
  name: string
  what: string
  address: string
  /** Off until the user enters it. */
  needs?: 'key' | 'address'
  /** Works without a key, and gives more to whoever enters one. */
  takes?: 'key'
  rules: Rules
  /** How much its order counts. */
  weight: number
  /** The user can sign in through the browser instead of pasting a key. */
  signIn?: SignIn
  /** It also answers without an account, as far as this many words say. Only after the user chose that. */
  bare?: string
  /** Searches the whole web, not one collection. Of these, one is asked after the other, and only those the user connected. What they answer is never kept on the disk, because most of them forbid it. */
  whole?: boolean
  /** Works at once, but belongs to a company with terms of its own. So the user turns it on, or it is not asked. */
  asks?: boolean
  /** Works through a program on this computer, but only after the user turned it on, because it uses their account there. */
  local?: string
  /** The places of the tool `search` it stands behind. With them and without `fits` it is asked only for these. */
  kinds?: Where[]
  /** No program could read the terms of this site, so it is written but not asked, and the user can't turn it on. Whoever read them takes this out. */
  unread?: boolean
  /** What it brings is new enough for so long, in ms. Without it a day. */
  fresh?: number
  /** Whether this question is one for it. Others are not sent there. */
  fits?(q: { text: string; what: What }): boolean
  search?(q: Query, a: Asking): Promise<Hit[]>
  pictures?(q: Query, a: Asking): Promise<Shot[]>
}

export interface WikiPage { title: string; address: string; about: string; picture?: string }
function wikiPages(a: Asking, raw: string): WikiPage[] {
  return pages(a, raw).flatMap((p) => { const address = web(p['fullurl']); return address && !p['missing'] ? [known({ title: text(p['title']) ?? '', address, about: text(p['extract'], 1_500) ?? '', picture: web(at(p, 'thumbnail', 'source')) })] : [] })
}
const ABOUT = { prop: 'extracts|pageimages|info', exintro: '1', explaintext: '1', exlimit: 'max', piprop: 'thumbnail', pithumbsize: '640', inprop: 'url' }
/** Pages that only list what a word can mean say so with this. */
const MEANINGS = { prop: `${ABOUT.prop}|pageprops`, ppprop: 'disambiguation' }
const meanings = (j: unknown): Set<string | undefined> => new Set(list(at(j, 'query', 'pages')).filter((p) => p['pageprops']).map((p) => text(p['title'])))
/** The page with exactly this title. This way stays open when their search is too busy. */
export async function wikiPage(a: Asking, title: string): Promise<WikiPage | null> { return wikiPages(a, await wiki(a, { ...ABOUT, titles: title, redirects: '1' }))[0] ?? null }

/** Every group of up to six words, the longest first, as a title may be written. */
export function titlesIn(question: string): string[] {
  const words = (question.match(/[\p{L}\p{M}\p{N}.+#'’-]+/gu) ?? []).map((w) => w.replace(/^[.'’-]+|[.'’-]+$/g, '')).filter(Boolean).slice(0, 14), out = new Set<string>()
  for (let n = Math.min(6, words.length); n > 0; n--) for (let i = 0; i + n <= words.length; i++) {
    const group = words.slice(i, i + n)
    if (group.every((w) => isCommon(w) || FILLER.test(w)) && n < words.length || (n > 1 && n < words.length && isCommon(group[0]!) && isCommon(group.at(-1)!))) continue
    out.add(group.join(' ')); out.add(group.map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' '))
  }
  return [...out].slice(0, 50)
}
const plainly = (s: string): string => s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase()
/** The words a question is about that stand in none of these texts, when so many are missing that the texts are about something else: half of them, or a name. */
export function lacking(question: string, texts: string[]): string[] {
  const all = matter(question), held = texts.map(plainly), lost = all.filter((w) => terms(w).some((t) => !held.some((h) => h.includes(t))))
  return lost.length * 2 >= all.length || lost.some((w) => isName(w, question)) ? lost : []
}
/** Finds pages by their titles. The encyclopedia knows millions of other names for them, and this works while its search is too busy. */
async function byTitle(a: Asking, question: string, most: number): Promise<WikiPage[]> {
  const wanted = titlesIn(question)
  if (!wanted.length) return []
  const raw = await wiki(a, { ...ABOUT, ...MEANINGS, titles: wanted.join('|'), redirects: '1' }), query = at(json(raw), 'query')
  const goes = new Map([...list(at(query, 'normalized')), ...list(at(query, 'redirects'))].map((r) => [String(r['from']), String(r['to'])]))
  const order = [...new Set(wanted.map((t) => { let to = t; for (let i = 0; i < 3 && goes.has(to); i++) to = goes.get(to)!; return to }))]
  const lists = meanings({ query })
  const found = wikiPages(a, raw).filter((p) => !lists.has(p.title) && order.includes(p.title)).sort((x, y) => order.indexOf(x.title) - order.indexOf(y.title))
  // Beside "Eiffel Tower" an article about towers only takes the room.
  return found.filter((p, i) => !found.slice(0, i).some((b) => ` ${b.title.toLowerCase()} `.includes(` ${p.title.toLowerCase()} `))).slice(0, most)
}

// Their collections hold everything, and a free service has no safe search. Whoever wants such pictures says so.
const BARE = /(?<![\p{L}])(?:nud(?:e|es|ity|ist|ists|ism)|naked|topless|genitals?|vulvas?|vaginas?|penis(?:es)?|erotic\w*|porn\w*|sexual\w*|intercourse|masturbat\w*|ejaculat\w*|fetish\w*|origin[- ]of[- ]the[- ]world|origine du monde)(?![\p{L}])/iu
/** Whether a picture may be shown for these words. */
export const decent = (about: string, asked = ''): boolean => !BARE.test(about.replaceAll('_', ' ')) || BARE.test(asked)
const ART = /\b(?:PD-Art|artworks?|paintings?|sculptures?|statues?|drawings?|engravings?|etchings?|prints|portraits?|manuscripts?|busts|reliefs|posters?|coins|medals|statuettes?|(?:in|at) the (?:Mus[eé]|Louvre|National Gallery))/i
const VIEW = /\b(?:exteriors?|fa[cç]ades?|views? (?:of|from)|vues? (?:de|du)|buildings?|architecture|panoram\w*|aerial|skylines?|squares|streets|fronts?|main hall|at night)\b/i
const PHOTO = { prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '640', iiextmetadatafilter: 'LicenseShortName|LicenseUrl|Artist|ObjectName|Categories' }
function photos(all: Thing[], asked = ''): Shot[] {
  return all.flatMap((p) => {
    const i = list(p['imageinfo'])[0], address = web(i?.['thumburl']), page = web(i?.['descriptionurl']), meta = (k: string, most = 200): string | undefined => text(at(i, 'extmetadata', k, 'value'), most)
    const licence = meta('LicenseShortName'), about = `${text(p['title']) ?? ''} ${meta('ObjectName') ?? ''} ${meta('Categories', 4_000) ?? ''}`
    return address && page && decent(about, asked) ? [known({ address, page, title: meta('ObjectName') ?? text(p['title'])?.replace(/^[^:]+:|\.\w+$/g, ''), width: num(i?.['thumbwidth']), height: num(i?.['thumbheight']), by: meta('Artist'), licence: licence ? known({ name: licence, address: web(at(i, 'extmetadata', 'LicenseUrl', 'value')) }) : undefined, art: ART.test(about) || undefined, view: VIEW.test(about) || undefined })] : []
  })
}
/** The photos of a place on its page of Wikipedia, without their search. Maps, flags and signs are drawings, and the page of a museum is full of its paintings: both stay out. What carries the name comes first. */
export async function wikiPhotos(a: Asking, title: string, most: number): Promise<Shot[]> {
  const all = pages(a, await wiki(a, { generator: 'images', titles: title, redirects: '1', gimlimit: '50', ...PHOTO }))
  const found = photos(all.filter((p) => { const i = list(p['imageinfo'])[0]; return i?.['mime'] === 'image/jpeg' && Number(i['width']) >= 1_000 })).filter((p) => !p.art)
  return found.map((p) => ({ p, fits: named(p, title) + (p.view ? 1 : 0) })).sort((x, y) => y.fits - x.fits).map((x) => x.p).slice(0, most)
}
const letters = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
/** How much of a name the title of a picture carries, from 0 to 1. */
export function named(p: Shot, name: string): number {
  const words = letters(name).match(/[\p{L}\p{N}]{3,}/gu) ?? [], title = letters(`${p.title ?? ''} ${file(p.address)}`)
  return words.length ? words.filter((w) => title.includes(w)).length / words.length : 0
}
/** A drawing of a logo or a map is no photo. */
export const drawn = (address: string): boolean => /\.svg\b/i.test(address) || /logo/i.test(file(address))
/** The same photo comes in many sizes. */
export const file = (address: string): string => { try { return decodeURIComponent(new URL(address).pathname.split('/').at(-1)!).replace(/^\d+px-/, '') } catch { return address } }

/** What an app calls itself there. The first part of the name every site gets. */
const APP = USER_AGENT.split('/')[0]!
const keenable = (a: Asking, what: 'search' | 'fetch', body: Thing): Promise<string> => a.gate.ask(`${a.address}/v1/${what}${a.key ? '' : '/public'}`, { signal: a.signal, ...(what === 'fetch' ? { about: true, ms: 9_000 } : {}), headers: a.key ? { 'x-api-key': a.key } : { 'x-keenable-title': APP }, body })
/** Markdown as the blocks of a page: headings, lists and paragraphs without their signs. */
const blocksOf = (markdown: string): string[] => markdown.slice(0, 400_000).replace(/!\[[^\]]{0,500}\]\([^()\s]{0,2000}\)/g, '').replace(/\[([^[\]]{0,500})\]\((?:[^()\s]{0,2000})\)/g, '$1').split(/\n{2,}|\n(?=#{1,6} |[-*] )/).map((b) => b.trim().replace(/^#{1,6} +/, '## ').replace(/^\* /, '- ').replace(/\*\*/g, '')).filter((b) => /[\p{L}\p{N}]/u.test(b))
/** The copy a search engine has of a page that is empty without a full browser. Their crawler keeps to what a site allows. */
export async function copyOf(a: Asking, address: string): Promise<Page | null> {
  const p = list(at(json(await keenable(a, 'fetch', { urls: [address] })), 'results'))[0], blocks = typeof p?.['content'] === 'string' ? blocksOf(p['content']) : []
  if (blocks.join('').length < 300) return null
  return { address, title: text(p!['title']) ?? siteOf(address), site: siteOf(address), blocks, links: [], facts: { recipes: [], places: [], products: [], questions: [] }, bare: false, ...known({ date: day(text(p!['published_at'])), by: text(p!['author'], 100), picture: web(p!['image']) }) }
}
const bearer = (a: Asking): Record<string, string> => (a.key ? { authorization: `Bearer ${a.key}` } : {})
/** What the servers for assistants write: one block for each page, with its title, its address and the pieces. Some answer in JSON instead. */
export function titled(raw: string): Hit[] {
  if (raw.trimStart().startsWith('{')) return list(at(json(raw), 'results')).flatMap((r) => hit(r['title'], r['url'], Array.isArray(r['highlights']) ? r['highlights'] : cut(blocksOf(String(r['content'] ?? r['text'] ?? '')), 400), { date: r['published_date'] ?? r['publishedDate'] }))
  return raw.slice(0, 400_000).split(/\n(?=Title: )/).flatMap((b) => {
    const line = (name: string): string | undefined => new RegExp(`^${name}: (.+)$`, 'm').exec(b)?.[1]?.trim(), body = /^(?:Highlights|Content|Text|Summary):\s*([\s\S]*)/m.exec(b)?.[1]?.replace(/\n-{3,}\s*$/, '') ?? ''
    return hit(line('Title'), line('URL'), cut(blocksOf(body), 400), { date: line('Published(?: Date)?') })
  })
}
/** The sign-in of You.com belongs to one app there, which has this long name. */
const YOU = 'https://auth.you.com/', YOU_APP = 'v1/apps/agentic/P2jInttRMuXpyYZMbVcsc4C9Z0RT/MS3BitzWFxlSigWFUNJHHNsIYt5qp'
export const SOURCES: Source[] = [
  {
    // A search engine of its own. Its documents invite apps to ask without a key: they give their name, and each internet line has 1,000 questions an hour (read and tried on 26 December 2026).
    // They say that they store the words of a search and the internet address, and name no end. The settings say so as well.
    id: 'keenable', name: 'Keenable', what: 'Pages from the whole web. It stores the words of a search and your internet address', address: 'https://api.keenable.ai', takes: 'key', asks: true, bare: '1,000 questions an hour, shared by everybody on your internet line',
    signIn: { how: 'code', begin: 'https://api.keenable.ai/v1/auth/agent/code', token: 'https://api.keenable.ai/v1/auth/agent/token', site: 'app.keenable.ai' }, rules: { gap: 110, atOnce: 3, perMinute: 60, ms: 5_000 }, weight: 1, whole: true,
    async search(q, a) {
      const raw = await keenable(a, 'search', { query: q.text.slice(0, 400), max_results: Math.min(20, q.most), snippet_max_length: 1_200, ...(q.what === 'news' ? { published_after: '30d' } : {}) })
      return list(at(json(raw), 'results')).flatMap((r) => hit(r['title'], r['url'], cut(blocksOf(String(r['snippet'] ?? '')), 400), { date: r['published_at'] }))
    },
  },
  {
    // Their documents offer this address without a key, for assistants, with 100 questions a day (read on 26 December 2026).
    // They don't mention that a second question within a second is refused.
    id: 'you', name: 'You.com', what: 'Pages from the whole web', address: 'https://api.you.com/mcp/free', asks: true, bare: '100 questions a day',
    signIn: { how: 'browser', begin: `${YOU}oauth2/${YOU_APP}/authorize`, token: `${YOU}oauth2/${YOU_APP}/token`, register: `${YOU}v1/mgmt/mcp/client/${YOU_APP.replace('v1/apps/agentic/', '')}/register`, revoke: `${YOU}oauth2/v1/apps/revoke`, site: 'auth.you.com', scope: 'Tools offline_access', resource: 'https://api.you.com/mcp', issuer: `${YOU}${YOU_APP}`, asks: 'https://api.you.com/mcp' }, rules: { gap: 1_500, atOnce: 1, perMinute: 15, perDay: 100, ms: 5_000 }, weight: 1, whole: true,
    async search(q, a) {
      const raw = await tool(a, 'you-search', { query: q.text.split(/\s+/).slice(0, 45).join(' ').slice(0, 380), count: q.most, ...(q.what === 'news' ? { freshness: 'month' } : {}) }, bearer(a))
      const found = at(json(raw), 'results')
      return [...(q.what === 'news' ? list(at(found, 'news')) : []), ...list(at(found, 'web'))].flatMap((r) => hit(r['title'], r['url'], [...(Array.isArray(r['snippets']) ? r['snippets'] : []), r['description']], { date: r['page_age'], picture: r['thumbnail_url'] }))
    },
  },
  {
    id: 'feeds', name: 'News sites', what: 'The newest headlines, straight from the publishers', address: '', rules: { gap: 0, atOnce: 8, ms: 3_000 }, weight: 0.6, fits: (q) => q.what === 'news' || (q.what === 'anything' && asksForNews(q.text)),
    async search(q, a) { return (await headlines(q.text, q.language, q.most, a.feed!)).map((i) => known({ title: i.title, address: i.address, passages: i.about ? [i.about] : [], date: i.date, picture: i.picture })) },
  },
  {
    // Free without a key as well, but that limit is used up quickly, and their terms ask for more than a user without an account can agree to. So only with the user's own key.
    id: 'exa', name: 'Exa', what: 'Pages from the whole web', address: 'https://api.exa.ai/search', needs: 'key',
    signIn: { how: 'browser', begin: 'https://auth.exa.ai/oauth/authorize', token: 'https://auth.exa.ai/api/oauth/token', register: 'https://auth.exa.ai/api/oauth/register', revoke: 'https://auth.exa.ai/api/oauth/revoke', site: 'auth.exa.ai', scope: 'mcp:tools', resource: 'https://mcp.exa.ai/mcp', issuer: 'https://auth.exa.ai', asks: 'https://mcp.exa.ai/mcp' }, rules: { gap: 200, atOnce: 2, ms: 5_000 }, weight: 1, whole: true,
    async search(q, a) {
      // What signing in brings works only at their server for assistants.
      if (a.signed) return titled(await tool(a, 'web_search_exa', { query: q.text.slice(0, 1_000), numResults: q.most }, bearer(a)))
      const raw = await a.gate.ask(a.address, { signal: a.signal, headers: { 'x-api-key': a.key! }, body: { query: q.text, numResults: q.most, contents: { highlights: true } } })
      return list(at(json(raw), 'results')).flatMap((r) => hit(r['title'], r['url'], Array.isArray(r['highlights']) ? r['highlights'] : [], { date: r['publishedDate'], picture: r['image'] }))
    },
  },
  {
    // A basic question costs one of the 1,000 free ones of a month (read on 26 December 2026).
    id: 'tavily', name: 'Tavily', what: 'Pages from the whole web', address: 'https://api.tavily.com/search', needs: 'key', bare: 'a small number of questions, which they don\'t name',
    signIn: { how: 'browser', begin: 'https://mcp.tavily.com/authorize', token: 'https://mcp.tavily.com/token', register: 'https://mcp.tavily.com/register', site: 'mcp.tavily.com', scope: 'openid offline_access', resource: 'https://mcp.tavily.com/mcp/', issuer: 'https://mcp.tavily.com', asks: 'https://mcp.tavily.com/mcp/' }, rules: { gap: 200, atOnce: 2, ms: 6_000 }, weight: 1, whole: true,
    async search(q, a) {
      if (a.signed) return titled(await tool(a, 'tavily_search', { query: q.text.slice(0, 400), max_results: Math.min(20, q.most), ...(q.what === 'news' ? { topic: 'news', time_range: 'month' } : {}) }, bearer(a)))
      const raw = await a.gate.ask(a.address, { signal: a.signal, headers: a.key ? bearer(a) : { 'x-tavily-access-mode': 'keyless' }, body: { query: q.text.slice(0, 400), search_depth: 'basic', max_results: Math.min(20, q.most), include_published_date: true, ...(q.what === 'news' ? { topic: 'news', time_range: 'month' } : {}) } })
      return list(at(json(raw), 'results')).flatMap((r) => hit(r['title'], r['url'], cut(blocksOf(String(r['content'] ?? '')), 400), { date: r['published_date'] }))
    },
  },
  {
    // A search costs credits. A free account has 1,000 of them (read on 28 December 2026).
    id: 'firecrawl', name: 'Firecrawl', what: 'Pages from the whole web', address: 'https://api.firecrawl.dev/v2/search', needs: 'key', bare: 'a small number of questions a day for your internet line, which they don\'t name',
    signIn: { how: 'browser', begin: 'https://www.firecrawl.dev/api/oauth/authorize', token: 'https://www.firecrawl.dev/api/oauth/token', register: 'https://www.firecrawl.dev/api/oauth/register', revoke: 'https://www.firecrawl.dev/api/oauth/revoke', site: 'www.firecrawl.dev', scope: 'firecrawl:global offline_access', resource: 'https://api.firecrawl.dev/', issuer: 'https://www.firecrawl.dev' },
    rules: { gap: 300, atOnce: 2, ms: 9_000 }, weight: 0.9, whole: true,
    async search(q, a) {
      const news = q.what === 'news', data = at(json(await a.gate.ask(a.address, { signal: a.signal, headers: bearer(a), body: { query: q.text.slice(0, 500), limit: Math.min(20, q.most), sources: [{ type: news ? 'news' : 'web' }] } })), 'data')
      return list(at(data, news ? 'news' : 'web')).flatMap((r) => hit(r['title'], r['url'], [r['description'] ?? r['snippet']], { date: r['date'], picture: r['imageUrl'] }))
    },
  },
  {
    id: 'parallel', name: 'Parallel', what: 'Pages from the whole web', address: 'https://api.parallel.ai/v1/search', needs: 'key', bare: 'a small number of questions, for trying it',
    signIn: { how: 'code', begin: 'https://platform.parallel.ai/getServiceKeys/device/code', token: 'https://platform.parallel.ai/getServiceKeys/token', register: 'https://platform.parallel.ai/getServiceKeys/register', revoke: 'https://platform.parallel.ai/getServiceKeys/token/revoke', site: 'platform.parallel.ai', scope: '*', resource: 'https://api.parallel.ai' },
    rules: { gap: 200, atOnce: 2, ms: 6_000 }, weight: 1, whole: true,
    async search(q, a) {
      const ask = { objective: q.text.slice(0, 1_000), search_queries: [matter(q.text).slice(0, 6).join(' ') || q.text.slice(0, 200)] }
      // Without an account it answers only at the server for assistants, and that one has the address in its documents.
      const raw = a.key ? await a.gate.ask(a.address, { signal: a.signal, headers: a.signed ? bearer(a) : { 'x-api-key': a.key }, body: ask }) : await tool({ ...a, address: 'https://mcp.parallel.ai/mcp' }, 'web_search', ask)
      return list(at(json(raw), 'results')).slice(0, q.most).flatMap((r) => hit(r['title'], r['url'], Array.isArray(r['excerpts']) ? r['excerpts'] : [], { date: r['publish_date'], picture: r['image_url'] }))
    },
  },
  {
    // Their terms let nobody pass the access on, so it is only for the user's own key or their own line.
    id: 'anysearch', name: 'AnySearch', what: 'Pages from the whole web', address: 'https://api.anysearch.com/v1/search', needs: 'key', bare: '20 questions a day', rules: { gap: 250, atOnce: 2, ms: 6_000 }, weight: 0.9, whole: true,
    async search(q, a) {
      const j = json(await a.gate.ask(a.address, { signal: a.signal, headers: bearer(a), body: { query: q.text.slice(0, 500), max_results: Math.min(10, q.most) } })), found = at(j, 'data', 'results')
      return list(found).flatMap((r) => hit(r['title'], r['url'], [r['content'], r['snippet'], r['description']].filter(Boolean).slice(0, 1).flatMap((t) => cut(blocksOf(String(t)), 400)), { date: r['published_at'] }))
    },
  },
  {
    id: 'brave', name: 'Brave Search', what: 'Pages from the whole web', address: 'https://api.search.brave.com/res/v1/web/search', needs: 'key', rules: { gap: 1_050, atOnce: 1, ms: 5_000 }, weight: 1, whole: true,
    async search(q, a) {
      const raw = await a.gate.ask(`${a.address}?${new URLSearchParams({ q: q.text.slice(0, 400), count: String(Math.min(20, q.most)), extra_snippets: 'true', ...(q.what === 'news' ? { freshness: 'pm' } : {}) })}`, { signal: a.signal, headers: { 'x-subscription-token': a.key! } })
      return list(at(json(raw), 'web', 'results')).flatMap((r) => hit(r['title'], r['url'], [r['description'], ...(Array.isArray(r['extra_snippets']) ? r['extra_snippets'] : [])], { date: r['page_age'], picture: at(r, 'thumbnail', 'original') }))
    },
  },
  {
    id: 'ollama', name: 'Ollama web search', what: 'Pages from the whole web, with a key or through Ollama on this computer', address: 'https://ollama.com/api/web_search', needs: 'key', rules: { gap: 200, atOnce: 2, ms: 6_000 }, weight: 0.9, whole: true, local: 'http://127.0.0.1:11434/api/experimental/web_search',
    async search(q, a) {
      const raw = await a.gate.ask(a.address, { signal: a.signal, headers: a.key ? { authorization: `Bearer ${a.key}` } : {}, body: { query: q.text, max_results: Math.min(10, q.most) } })
      return list(at(json(raw), 'results')).flatMap((r) => hit(r['title'], r['url'], [r['content']]))
    },
  },
  {
    id: 'searxng', name: 'SearXNG', what: 'A search server of your own', address: '', needs: 'address', rules: { gap: 200, atOnce: 2, ms: 6_000 }, weight: 0.9, whole: true,
    async search(q, a) {
      const raw = await a.gate.ask(`${a.address.replace(/\/+$/, '')}/search?${new URLSearchParams({ q: q.text, format: 'json', ...(q.what === 'news' ? { categories: 'news' } : {}) })}`, { signal: a.signal })
      return list(at(json(raw), 'results')).slice(0, q.most).flatMap((r) => hit(r['title'], r['url'], [r['content']], { date: r['publishedDate'], picture: r['img_src'] }))
    },
  },
  {
    // One after the other, as their rules ask.
    id: 'wikipedia', name: 'Wikipedia', what: 'Facts', address: 'https://{language}.wikipedia.org/w/api.php', rules: WIKIMEDIA, weight: 0.6, kinds: ['wikipedia', 'films', 'music', 'books'], fits: (q) => q.what !== 'news',
    async search(q, a) {
      // Titles first: one request that hits what a question is about, also when their search is too busy.
      let found = await byTitle(a, q.text, 3)
      const words = matter(q.text), told = (p: WikiPage): string => `${p.title} ${p.about}`
      // "Latest Claude model" has a page called Model, and that is no answer. So their search is asked too when the titles miss what the question is about.
      // The same when a name stands in no title: the page about a company mentions its product, but the answer is on the page about that.
      if (!found.length || lacking(q.text, found.map(told)).length || words.some((w) => isName(w, q.text) && !found.some((p) => plainly(p.title).includes(plainly(w))))) {
        const more = await wiki(a, { ...ABOUT, ...MEANINGS, generator: 'search', gsrsearch: words.join(' ').slice(0, 280), gsrlimit: '4' }).then((raw) => { const lists = meanings(json(raw)); return wikiPages(a, raw).filter((p) => !lists.has(p.title)) }).catch((e: unknown) => { if (!found.length) throw e; return [] })
        found = [...new Map([...more, ...found].map((p) => [p.title, p])).values()]
      }
      // What has more of the question comes first: a banana before a night club called The Fridge.
      const met = (p: WikiPage): number => { const t = plainly(told(p)); return words.filter((w) => terms(w).every((x) => t.includes(x))).length }
      found = found.map((p) => ({ p, n: met(p) })).sort((x, y) => y.n - x.n).map((x) => x.p).slice(0, 3)
      return found.map((p) => known({ title: p.title, address: p.address, passages: p.about ? [p.about] : [], picture: p.picture }))
    },
  },
  {
    // Free recipes under an open licence. Its address by title stays open when the search is too busy.
    id: 'cookbook', name: 'Wikibooks Cookbook', what: 'Free recipes, in English', address: 'https://en.wikibooks.org/w/api.php', rules: WIKIMEDIA, weight: 0.7, fits: (q) => q.what === 'recipes',
    async search(q, a) {
      const dish = dishOf(q.text, isCommon)
      if (!dish) return []
      const raw = await wiki(a, { generator: 'prefixsearch', gpsnamespace: '102', gpslimit: '8', gpssearch: `Cookbook:${dish}`, prop: 'revisions|pageimages|info', rvprop: 'content', rvslots: 'main', piprop: 'thumbnail', pithumbsize: '640', pilimit: 'max', inprop: 'url' })
      return pages(a, raw).flatMap((p) => {
        const address = web(p['fullurl']), name = text(p['title']) ?? '', recipe = cookbookRecipe(name, String(at(list(p['revisions'])[0], 'slots', 'main', 'content') ?? ''))
        return address && recipe ? [known({ title: name.replace(/^Cookbook:/, ''), address, passages: [], picture: web(at(p, 'thumbnail', 'source')), recipe })] : []
      })
    },
  },
  {
    // Their documents allow programs without a key, 300 requests a day for one address, and ask that the source is visible.
    id: 'stackoverflow', name: 'Stack Overflow', what: 'Answers about programming', address: 'https://api.stackexchange.com/2.3/search/excerpts', rules: { gap: 1_000, atOnce: 1, perDay: 200, ms: 4_000 }, weight: 0.8, kinds: ['stackoverflow'], fits: (q) => q.what === 'anything' && ABOUT_CODE.test(q.text),
    async search(q, a) {
      const j = json(await a.gate.ask(`${a.address}?${new URLSearchParams({ order: 'desc', sort: 'relevance', q: q.text.slice(0, 200), site: 'stackoverflow', pagesize: '6' })}`, { signal: a.signal })), pause = num(at(j, 'backoff'))
      if (pause) a.gate.rest('it asked for a pause', pause * 1_000)
      const seen = new Set<unknown>()
      return list(at(j, 'items')).flatMap((i) => { const id = i['question_id']; if (!Number.isSafeInteger(id) || seen.has(id)) return []; seen.add(id); return hit(i['title'], `https://stackoverflow.com/questions/${String(id)}`, [i['excerpt']]) }).slice(0, 3)
    },
  },
  {
    id: 'commons', name: 'Wikimedia Commons', what: 'Pictures with their licence', address: 'https://commons.wikimedia.org/w/api.php', rules: WIKIMEDIA, weight: 1,
    async pictures(q, a) {
      const raw = await wiki(a, { generator: 'search', gsrnamespace: '6', gsrlimit: String(q.most), gsrsearch: `${q.text.slice(0, 250)} filetype:bitmap`, ...PHOTO })
      return photos(pages(a, raw), q.text)
    },
  },
  {
    id: 'openverse', name: 'Openverse', what: 'Pictures with their licence', address: 'https://api.openverse.org/v1/images/', rules: { gap: 1_000, atOnce: 1, perDay: 100, ms: 5_000 }, weight: 0.8,
    async pictures(q, a) {
      const raw = await a.gate.ask(`${a.address}?${new URLSearchParams({ q: q.text.slice(0, 200), page_size: String(Math.min(20, q.most)) })}`, { signal: a.signal })
      return list(at(json(raw), 'results')).filter((r) => !r['mature'] && decent(`${text(r['title'], 300) ?? ''} ${list(r['tags']).map((t) => text(t['name'], 60)).join(', ')}`, q.text)).flatMap((r) => {
        const address = web(r['thumbnail']), page = web(r['foreign_landing_url']), kind = text(r['license'], 20)
        const name = kind === 'cc0' ? 'CC0' : kind === 'pdm' ? 'Public domain' : kind ? `CC ${kind.toUpperCase()} ${text(r['license_version'], 5) ?? ''}`.trim() : undefined
        return address && page ? [known({ address, page, title: text(r['title'], 200), width: num(r['width']), height: num(r['height']), by: text(r['creator'], 200), licence: name ? known({ name, address: web(r['license_url']) }) : undefined })] : []
      })
    },
  },
  ...COLLECTIONS,
  // CC BY 4.0. They ask for a name in every request, few digits in the coordinates, and that an answer is used again for a while.
  { id: 'metno', name: 'MET Norway', what: 'The weather', address: 'https://api.met.no/weatherapi/locationforecast/2.0/compact', kinds: ['weather'], rules: { gap: 200, atOnce: 1, perMinute: 20, ms: 6_000 }, weight: 1 },
  { id: 'frankfurter', name: 'Frankfurter', what: 'Exchange rates of central banks', address: 'https://api.frankfurter.dev', kinds: ['money'], rules: { gap: 100, atOnce: 1, perMinute: 30, ms: 5_000 }, weight: 1 },
  // Says whether a video is there and may be shown elsewhere. Only addresses a search found are looked up.
  { id: 'youtube', name: 'YouTube', what: 'Title and picture of a video, when one was found', address: 'https://www.youtube.com/oembed', kinds: ['videos'], rules: { gap: 50, atOnce: 4, perMinute: 60, ms: 4_000 }, weight: 1 },
  { id: 'photon', name: 'Photon', what: 'Finds places', address: 'https://photon.komoot.io/api/', rules: { gap: 1_000, atOnce: 1, ms: 5_000 }, weight: 1 },
  // At most one request a second, and only when a person asked for a place.
  { id: 'nominatim', name: 'Nominatim', what: 'Opening hours and addresses of places', address: 'https://nominatim.openstreetmap.org', rules: { gap: 1_100, atOnce: 1, ms: 5_000 }, weight: 1 },
  { id: 'tiles', name: 'OpenStreetMap', what: 'Maps', address: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', rules: { gap: 0, atOnce: 2, ms: 8_000 }, weight: 1 },
]
export type { WebService }

const HINTS: [string, RegExp][] = [
  ['ja', /[\p{sc=Hiragana}\p{sc=Katakana}]/u], ['ko', /\p{sc=Hangul}/u], ['zh', /\p{sc=Han}/u], ['ar', /\p{sc=Arabic}/u], ['he', /\p{sc=Hebrew}/u], ['ru', /\p{sc=Cyrillic}/u], ['el', /\p{sc=Greek}/u], ['th', /\p{sc=Thai}/u], ['hi', /\p{sc=Devanagari}/u],
  // First among those with our letters, so it wins when both sides have as many: "How do" is no Portuguese, and "plants die" no German.
  ['en', /^do\b|\b(?:the|and|of|to|for|with|by|from|how|what|when|where|why|who|which|are|does|did|can|that|this|than|they|their|an)\b/iu],
  ['fr', /\b(?:le|les|des|du|une|est|quel(?:le)?s?|qui|où|comment|pourquoi|recette|avec|dans|combien|sont|aux?|taux|prix|actualités|actu|loi|meilleure?s?|entre|sans|semaine)\b|[œ]/iu], ['de', /\b(?:der|die|das|ist|und|wie|wo|wann|warum|welche[rs]?|rezept|mit|für|ein(?:e|en)?|von|nicht)\b|ß/iu], ['es', /\b(?:el|los|las|cómo|cuándo|dónde|qué|receta|una|cuál|cuánt[oa]s?|del)\b|[ñ¿¡]/iu], ['it', /\b(?:il|gli|della?|dove|quando|perché|ricetta|quanto|sono|che|di)\b/iu], ['pt', /\b(?:os|uma|não|onde|quando|receita|são|qual|quanto|do|da)\b|[ãõ]/iu], ['nl', /\b(?:het|een|waar|wanneer|waarom|hoe|welke|recept|van)\b/iu],
]
/** A guess from a few words, for choosing the right Wikipedia. English when unsure. */
export function languageOf(text: string): string { let best = 'en', most = 0; for (const [l, hint] of HINTS) { const n = text.match(new RegExp(hint.source, `${hint.flags}g`))?.length ?? 0; if (n > most) { best = l; most = n } if (n && most === n && HINTS.findIndex(([x]) => x === l) < 9) return l } return best }
