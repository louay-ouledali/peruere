import type { WebItem } from '@app/shared'
import { countriesIn } from './names.ts'
import { terms } from './passages.ts'
import type { Asking, Hit, Query, Source } from './services.ts'
import { ABOUT_CODE, at, hit, isName, json, known, list, matter, num, pages, text, tool, web, wiki, WIKIMEDIA, type Thing } from './shape.ts'

// Collections behind the places of the tool `search`. Each was asked one neutral question on 28 December 2026, and is read the way it answered. What they
// allow was read on their own pages before, each result names its source and links to it, and nobody is asked faster than their pages say.

const HOUR = 3_600_000, DAY = 86_400_000, SOON = 15 * 60_000
/** `about`: a no is about this one question, and the service goes on. */
const get = async (a: Asking, path: string, params: Record<string, string> = {}, about = false): Promise<unknown> => json(await a.gate.ask(`${a.address}${path}${Object.keys(params).length ? `?${new URLSearchParams(params)}` : ''}`, { signal: a.signal, ...(about ? { about } : {}) }))
const COUNT = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }), PLAIN = new Intl.NumberFormat('en', { maximumFractionDigits: 2 })
const count = (v: unknown, one: string, many = `${one}s`): string | undefined => { const n = num(v); return n === undefined ? undefined : `${COUNT.format(n)} ${n === 1 ? one : many}` }
const some = (all: (string | undefined | false | 0)[]): string[] => all.filter((x): x is string => !!x)
const words = (v: unknown, most = 5): string => (Array.isArray(v) ? v.map((x) => text(x, 80)).filter(Boolean).slice(0, most).join(', ') : text(v, 200) ?? '')
/** The words that name the thing, without those that only say what kind it is. */
function core(question: string, less?: RegExp): string[] { const all = matter(question), rest = less ? all.filter((w) => !less.test(w)) : all; return (rest.length ? rest : all).slice(0, 8) }
/** A thing with its card. What the model reads says the same as the card, and `more` beside it. */
function thing(title: unknown, address: unknown, item: Omit<WebItem, 'n' | 'title' | 'picture'>, more: { date?: unknown; picture?: unknown; said?: (string | undefined)[] } = {}): Hit[] {
  const about = item.about?.slice(0, 1_200)
  return hit(title, address, [some([about, some([item.by && `By ${item.by}`, ...item.facts]).join(', '), ...(more.said ?? [])]).join('. ')], more).map((h) => ({ ...h, item: known({ ...item, about: about && about.length > 300 ? `${about.slice(0, 299)}…` : about }) }))
}
/** Asks with all words, and with the longest one alone when that brings nothing: most of these want every word to be there. */
async function wider(all: string[], ask: (text: string) => Promise<Hit[]>): Promise<Hit[]> {
  const found = all.length ? await ask(all.join(' ')) : []
  return found.length || all.length < 2 ? found : ask(all.toSorted((x, y) => y.length - x.length)[0]!)
}
const iso = (ms: number): string => new Date(ms).toISOString()
const dated = (v: unknown): string | undefined => { const t = text(v, 40), ms = t ? Date.parse(t) : NaN; return Number.isNaN(ms) ? undefined : new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) }
const inside = (xml: string, tag: string): string | undefined => { const from = xml.indexOf(`<${tag}`), open = xml.indexOf('>', from), end = xml.indexOf(`</${tag}>`, open); return from < 0 || open < 0 || end < 0 ? undefined : xml.slice(open + 1, end) }

const PACKAGE = /^(?:npm|pypi|pip|crates?|cargo|docker|container|images?|packages?|librar(?:y|ies)|modules?|python|javascript|typescript|rust|node|official(?:ly)?|install|parses?|datasets?|hugging\s?face|find|popular|download)$/i
/** What a model is for, as Hugging Face sorts them. "speech to text" in a name says less than the task does. */
const TASKS: [RegExp, string][] = [
  [/\b(?:speech[- ]to[- ]text|speech recognition|transcri(?:be|bing|ption)|asr|stt)\b/i, 'automatic-speech-recognition'], [/\b(?:text[- ]to[- ]speech|speech synthesis|tts)\b/i, 'text-to-speech'], [/\b(?:text[- ]to[- ]image|image generation|image generator)\b/i, 'text-to-image'], [/\b(?:text[- ]to[- ]video|video generation)\b/i, 'text-to-video'],
  [/\b(?:translation|translate|translator)\b/i, 'translation'], [/\b(?:summari[sz]ation|summari[sz]e)\b/i, 'summarization'], [/\b(?:embeddings?|sentence similarity)\b/i, 'sentence-similarity'], [/\brerank(?:er|ing)\b/i, 'text-ranking'], [/\bimage classification\b/i, 'image-classification'], [/\bobject detection\b/i, 'object-detection'], [/\b(?:image segmentation|background removal)\b/i, 'image-segmentation'], [/\bdepth estimation\b/i, 'depth-estimation'],
]
const VERSIONED = /\b(?:end[- ]of[- ](?:life|support)|eol|supported until|(?:security )?support|lts|(?:latest|newest|current) (?:stable )?(?:version|release))\b/i
const WISH = /^(?:small|tiny|light(?:weight)?|big|large|fast|quick|good|best|better|free|new|newest|latest|recent|multilingual|offline|on-device|laptop)$/i
const VIDEO = /^(?:videos?|youtube|watch|show|search|find|clips?|tutorials?)$/i
const PAPER = /\b(?:papers?|stud(?:y|ies)|research|preprint|arxiv|doi|scientific|meta-?analys[ie]s|trials?)\b/i
const TRAVEL = /\b(?:travel|trip|visit|sights?|sightseeing|things to (?:do|see)|itinerary|vacation|holiday in|weekend in)\b/i
const QUAKE = /^(?:earth)?quakes?$|^(?:near|magnitude|recent|strong(?:est)?|there|was|week|today|yesterday|month)$/i

/** What World Bank calls the numbers people ask for. */
const INDICATORS: [RegExp, string, string, string][] = [
  [/gdp per (?:capita|person|head)|income per/i, 'NY.GDP.PCAP.CD', 'GDP per person', 'US dollars'], [/(?:gdp|econom\w*) growth|growth of (?:the )?(?:gdp|economy)/i, 'NY.GDP.MKTP.KD.ZG', 'Growth of the economy', '% a year'], [/\bgdp\b|econom|gross domestic/i, 'NY.GDP.MKTP.CD', 'GDP', 'US dollars'], [/inflation|consumer prices/i, 'FP.CPI.TOTL.ZG', 'Inflation', '% a year'], [/unemploy|jobless/i, 'SL.UEM.TOTL.ZS', 'Unemployment', '% of the labour force'],
  [/life expect/i, 'SP.DYN.LE00.IN', 'Life expectancy at birth', 'years'], [/litera/i, 'SE.ADT.LITR.ZS', 'Adults who can read', '%'], [/internet/i, 'IT.NET.USER.ZS', 'People who use the internet', '%'], [/co2|carbon|emission/i, 'EN.GHG.CO2.PC.CE.AR5', 'CO2 per person', 'tonnes'], [/surface|area|how (?:big|large)/i, 'AG.SRF.TOTL.K2', 'Area', 'square km'], [/population|people|inhabitants|how many live/i, 'SP.POP.TOTL', 'Population', 'people'],
]
/** The properties of Wikidata worth telling. Those with `true` name another thing, and its name has to be fetched. */
const PROPS: Record<string, [string, boolean?]> = {
  P31: ['What it is', true], P569: ['Born'], P570: ['Died'], P19: ['Born in', true], P27: ['Citizen of', true], P106: ['Occupation', true], P571: ['Founded'], P112: ['Founded by', true], P169: ['Chief executive', true], P159: ['Headquarters', true], P1128: ['Employees'], P2139: ['Revenue'], P1082: ['Population'], P36: ['Capital', true], P35: ['Head of state', true], P6: ['Head of government', true], P17: ['Country', true],
  P2048: ['Height'], P2044: ['Height above the sea'], P2046: ['Area'], P2043: ['Length'], P2067: ['Weight'], P577: ['Came out'], P348: ['Version'], P50: ['Author', true], P57: ['Director', true], P175: ['Performer', true], P361: ['Part of', true], P178: ['Made by', true], P277: ['Written in', true], P275: ['Licence', true], P856: ['Official website'], P1324: ['Source code'],
}
/** When the thing itself says it: the best rank, and of these the newest. */
function claim(c: unknown): Thing | undefined {
  const all = list(c).filter((x) => x['rank'] !== 'deprecated'), first = all.filter((x) => x['rank'] === 'preferred')
  const when = (x: Thing): string => { const q = list(at(x, 'qualifiers', 'P585'))[0] ?? list(at(x, 'qualifiers', 'P577'))[0]; return String(at(q, 'datavalue', 'value', 'time') ?? '') }
  return (first.length ? first : all).toSorted((x, y) => when(y).localeCompare(when(x)))[0]
}
function said(value: unknown, names: Map<string, string>): string | undefined {
  if (typeof value === 'string') return value.slice(0, 300)
  const time = text(at(value, 'time'), 40), amount = text(at(value, 'amount'), 40), id = text(at(value, 'id'), 20)
  if (time) { const m = /^\+?(-?\d+)-(\d\d)-(\d\d)/.exec(time), exact = Number(at(value, 'precision')); return m ? (exact >= 11 ? `${Number(m[3])} ${new Date(Date.UTC(2000, Number(m[2]) - 1)).toLocaleDateString('en', { month: 'long', timeZone: 'UTC' })} ${m[1]}` : exact === 10 ? `${m[2]}/${m[1]}` : m[1]!.replace(/^-(\d+)$/, '$1 BC')) : undefined }
  if (amount) { const unit = /(Q\d+)$/.exec(text(at(value, 'unit'), 80) ?? '')?.[1]; return `${PLAIN.format(Number(amount))}${unit && names.has(unit) ? ` ${names.get(unit)!}` : ''}` }
  return id ? names.get(id) : undefined
}
const LABEL = (e: unknown, most = 120): string | undefined => { for (const v of Object.values((at(e, 'labels') ?? {}) as Thing)) { const t = text(at(v, 'value'), most); if (t) return t } return undefined }
async function entities(a: Asking, ids: string[], props: string, language: string): Promise<Record<string, unknown>> {
  if (!ids.length) return {}
  const j = json(await a.gate.ask(`${a.address}?${new URLSearchParams({ action: 'wbgetentities', format: 'json', ids: [...new Set(ids)].slice(0, 50).join('|'), props, languages: [...new Set([language, 'en', 'mul'])].join('|'), sitefilter: 'enwiki', maxlag: '5' })}`, { signal: a.signal }))
  if (at(j, 'error')) pages(a, JSON.stringify(j))
  return (at(j, 'entities') ?? {}) as Record<string, unknown>
}
async function wikidata(q: Query, a: Asking): Promise<Hit[]> {
  const name = core(q.text, /^(?:exact|number|date|born|died|founded|population|height|website|official|company|filings?|revenue|ceo|annual|yearly|reports?|earnings|profits?|employees|shares?|stock)$/i).join(' ')
  if (!name) return []
  const j = json(await a.gate.ask(`${a.address}?${new URLSearchParams({ action: 'wbsearchentities', format: 'json', search: name, language: q.language, uselang: q.language, limit: '3', maxlag: '5' })}`, { signal: a.signal }))
  if (at(j, 'error')) pages(a, JSON.stringify(j))
  const ids = list(at(j, 'search')).map((x) => text(x['id'], 20)).filter((x): x is string => !!x && /^Q\d+$/.test(x)).slice(0, q.place ? 2 : 1), all = await entities(a, ids, 'labels|descriptions|claims', q.language)
  // For a question to the whole web only the official addresses count.
  if (!q.place) return ids.flatMap((id) => ['P856', 'P1324'].flatMap((p) => { const v = at(claim(at(all[id], 'claims', p)), 'mainsnak', 'datavalue', 'value'); return hit(`${LABEL(all[id]) ?? name}, ${p === 'P856' ? 'official website' : 'source code'}`, v, [text(Object.values((at(all[id], 'descriptions') ?? {}) as Record<string, Thing>)[0]?.['value'])]) }))
  const facts = ids.map((id) => Object.entries(PROPS).flatMap(([p, [label]]) => { const v = at(claim(at(all[id], 'claims', p)), 'mainsnak', 'datavalue', 'value'); return v === undefined ? [] : [{ label, v }] }))
  const others = facts.flat().flatMap(({ v }) => some([text(at(v, 'id'), 20), /(Q\d+)$/.exec(text(at(v, 'unit'), 80) ?? '')?.[1]])), names = new Map(Object.entries(await entities(a, others, 'labels', q.language)).flatMap(([id, e]) => { const l = LABEL(e); return l ? [[id, l] as const] : [] }))
  return ids.flatMap((id, i) => hit(LABEL(all[id]) ?? name, `https://www.wikidata.org/wiki/${id}`, [some([text(Object.values((at(all[id], 'descriptions') ?? {}) as Record<string, Thing>)[0]?.['value']), ...facts[i]!.map(({ label, v }) => { const s = said(v, names); return s && `${label}: ${s}` })]).join('. ')]))
}

export const COLLECTIONS: Source[] = [
  {
    id: 'huggingface', name: 'Hugging Face', what: 'AI models and datasets', address: 'https://huggingface.co', kinds: ['huggingface'], fresh: HOUR, rules: { gap: 300, atOnce: 1, perMinute: 30, ms: 5_000 }, weight: 0.7,
    fits: (q) => q.what === 'anything' && /\bhugging\s?face\b|\bgguf\b/i.test(q.text),
    async search(q, a) {
      const kind = /\bdata\s?sets?\b/i.test(q.text) ? 'datasets' : 'models'
      const FILL = /^(?:models?|ai|llms?|open|source|weights|which|right|now|want|local|data|datasets?|hugging\s?face|find|popular|download|gguf)$/i, task = kind === 'models' ? TASKS.find(([says]) => says.test(q.text)) : undefined
      const look = async (search: string): Promise<Hit[]> => list(await get(a, `/api/${kind}`, { ...(search ? { search } : {}), ...(task ? { pipeline_tag: task[1] } : {}), sort: 'downloads', direction: '-1', limit: '8' })).flatMap((m) => {
        const id = text(m['id'], 200)
        if (!id || m['private']) return []
        const licence = Array.isArray(m['tags']) ? m['tags'].map((t) => /^license:(.+)$/.exec(String(t))?.[1]).find(Boolean) : undefined
        return thing(id, `https://huggingface.co/${kind === 'datasets' ? 'datasets/' : ''}${id}`, { what: 'model', facts: some([words(m['pipeline_tag']).replaceAll('-', ' '), count(m['downloads'], 'download'), count(m['likes'], 'like'), licence && `licence ${licence.slice(0, 40)}`]) }, { date: m['lastModified'] ?? m['createdAt'] })
      })
      if (!task) return wider(core(q.text, FILL), look)
      // What is left besides the task may be a name, such as whisper, or only a wish, such as small.
      const rest = matter(q.text.replace(task[0], ' ')).filter((w) => !FILL.test(w) && !WISH.test(w)).join(' '), named = rest ? await look(rest) : []
      return named.length ? named : look('')
    },
  },
  {
    id: 'npm', name: 'npm', what: 'JavaScript packages', address: 'https://registry.npmjs.org', kinds: ['npm'], fresh: HOUR, rules: { gap: 200, atOnce: 1, perMinute: 30, ms: 5_000 }, weight: 0.7, fits: (q) => q.what === 'anything' && /\bnpm\b/i.test(q.text),
    async search(q, a) {
      return list(at(await get(a, '/-/v1/search', { text: core(q.text, PACKAGE).join(' '), size: '8' }), 'objects')).flatMap((o) => {
        const p = o['package'], name = text(at(p, 'name'), 214), repository = web(String(at(p, 'links', 'repository') ?? '').replace(/^git\+/, '').replace(/\.git$/, ''))
        return name ? thing(name, `https://www.npmjs.com/package/${name}`, known({ what: 'package' as const, about: text(at(p, 'description'), 400), facts: some([`Version ${words(at(p, 'version'))}`, text(at(p, 'license'), 40), count(at(o, 'downloads', 'weekly'), 'download a week', 'downloads a week')]) }), { date: at(p, 'date'), said: [repository && `Source code: ${repository}`] }) : []
      })
    },
  },
  {
    // They have no search for programs, only a page for each name. So each word that can be a name is tried.
    id: 'pypi', name: 'PyPI', what: 'Python packages, by their exact name', address: 'https://pypi.org', kinds: ['pypi'], fresh: HOUR, rules: { gap: 100, atOnce: 3, perMinute: 30, ms: 5_000 }, weight: 0.7, fits: (q) => q.what === 'anything' && /\bpypi\b|\bpip install\b/i.test(q.text),
    async search(q, a) {
      const all = core(q.text, PACKAGE).filter((w) => /^[a-z\d](?:[\w.-]{0,80}[a-z\d])?$/i.test(w)), names = [...new Set([...(all.length > 1 && all.length < 4 ? [all.join('-')] : []), ...all])].slice(0, 4)
      // PyPI has no search. Nearly every word is the name of some package, so with several words a package has to be about the others too. Else a stranger's "read" would answer for "read excel files".
      const about = (i: unknown, own: string): boolean => { const says = ['name', 'summary', 'keywords', 'description'].map((k) => String(at(i, k) ?? '')).join(' ').toLowerCase().replace(/[-_.]/g, ' '), there = new Set(says.match(/[\p{L}\p{N}]+/gu)); return all.every((w) => w.toLowerCase() === own.toLowerCase() || w.toLowerCase().split(/[-_.]/).every((x) => there.has(x) || there.has(`${x}s`) || there.has(x.replace(/s$/, '')))) }
      return (await Promise.all(names.map((n) => get(a, `/pypi/${encodeURIComponent(n)}/json`, {}, true).catch(() => null)))).flatMap((j) => {
        const i = at(j, 'info'), name = text(at(i, 'name'), 120), version = text(at(i, 'version'), 60)
        const links = Object.values((at(i, 'project_urls') ?? {}) as Thing).map(web).filter(Boolean)
        return name && about(i, name) ? thing(name, `https://pypi.org/project/${encodeURIComponent(name)}/`, known({ what: 'package' as const, about: text(at(i, 'summary'), 400), facts: some([version && `Version ${version}`, text(at(i, 'license_expression') ?? at(i, 'license'), 40), text(at(i, 'requires_python'), 40) && `Python ${text(at(i, 'requires_python'), 40)!}`]) }), { date: at(list(at(j, 'urls'))[0], 'upload_time_iso_8601'), said: [links[0] && `Links: ${links.slice(0, 3).join(' ')}`] }) : []
      })
    },
  },
  {
    // At most one request a second, as they ask of everybody.
    id: 'crates', name: 'crates.io', what: 'Rust packages', address: 'https://crates.io', kinds: ['crates'], fresh: HOUR, rules: { gap: 1_000, atOnce: 1, ms: 5_000 }, weight: 0.7, fits: (q) => q.what === 'anything' && /\bcrates?\b|\bcargo add\b/i.test(q.text),
    search: (q, a) => wider(core(q.text, PACKAGE), async (text_) => list(at(await get(a, '/api/v1/crates', { q: text_, per_page: '50' }), 'crates'))
      // Of those that fit, the ones people use. The one with this very name stays first.
      .toSorted((x, y) => Number(y['name'] === text_.replaceAll(' ', '-')) - Number(x['name'] === text_.replaceAll(' ', '-')) || (num(y['recent_downloads']) ?? 0) - (num(x['recent_downloads']) ?? 0)).slice(0, 8).flatMap((c) => {
      const name = text(c['name'], 100)
      return name ? thing(name, `https://crates.io/crates/${name}`, known({ what: 'package' as const, about: text(c['description'], 400), facts: some([`Version ${words(c['max_stable_version'] ?? c['max_version'])}`, count(c['downloads'], 'download'), count(c['recent_downloads'], 'of them in the last 90 days', 'of them in the last 90 days')]) }), { date: c['updated_at'], said: [web(c['repository']) && `Source code: ${web(c['repository'])!}`] }) : []
    })),
  },
  {
    id: 'docker', name: 'Docker Hub', what: 'Container images', address: 'https://hub.docker.com', kinds: ['docker'], fresh: HOUR, rules: { gap: 300, atOnce: 1, perMinute: 20, ms: 5_000 }, weight: 0.7,
    search: (q, a) => wider(core(q.text, PACKAGE), async (query) => list(at(await get(a, '/v2/search/repositories/', { query, page_size: '8' }), 'results')).flatMap((r) => {
      const name = text(r['repo_name'], 200)
      return name ? thing(name, `https://hub.docker.com/${name.includes('/') ? 'r' : '_'}/${name}`, known({ what: 'image' as const, about: text(r['short_description'], 400), facts: some([r['is_official'] === true && 'Official', count(r['pull_count'], 'download'), count(r['star_count'], 'star')]) })) : []
    })),
  },
  {
    // Microsoft offers this address to assistants, without a sign-in. It is under the terms of Microsoft Learn, and those nobody has read for the app yet.
    id: 'microsoft_docs', name: 'Microsoft Learn', what: 'Documentation of Windows, Azure and .NET', address: 'https://learn.microsoft.com/api/mcp', kinds: ['microsoft_docs'], unread: true, rules: { gap: 500, atOnce: 1, perMinute: 20, ms: 8_000 }, weight: 0.8,
    async search(q, a) { return list(at(json(await tool(a, 'microsoft_docs_search', { query: q.text.slice(0, 400) })), 'results')).slice(0, q.most).flatMap((r) => hit(r['title'], r['contentUrl'], [r['content']])) },
  },
  {
    // The same: open for assistants, under the terms of the website of AWS.
    id: 'aws_docs', name: 'AWS documentation', what: 'Documentation of Amazon’s cloud', address: 'https://knowledge-mcp.global.api.aws', kinds: ['aws_docs'], unread: true, rules: { gap: 500, atOnce: 1, perMinute: 20, ms: 8_000 }, weight: 0.8,
    async search(q, a) { return list(at(json(await tool(a, 'aws___search_documentation', { search_phrase: q.text.slice(0, 400) })), 'content', 'result')).slice(0, q.most).flatMap((r) => hit(r['title'], r['url'], [r['context']])) },
  },
  {
    // CC BY-SA 2.5 or later, with the name of MDN and a link beside it.
    id: 'mdn', name: 'MDN', what: 'Documentation of HTML, CSS and browsers', address: 'https://developer.mozilla.org', kinds: ['mdn'], rules: { gap: 300, atOnce: 1, perMinute: 20, ms: 4_000 }, weight: 0.7, fits: (q) => q.what === 'anything' && /\b(?:css|html|svg|dom|browsers?|web api|mdn)\b/i.test(q.text),
    async search(q, a) { return list(at(await get(a, '/api/v1/search', { q: core(q.text, /^(?:css|html|property|element|work|firefox|chrome|safari|mdn)$/i).join(' '), locale: 'en-US', size: '5' }), 'documents')).flatMap((d) => hit(d['title'], typeof d['mdn_url'] === 'string' && d['mdn_url'].startsWith('/') ? `https://developer.mozilla.org${d['mdn_url']}` : undefined, [d['summary']])) },
  },
  {
    id: 'hackernews', name: 'Hacker News', what: 'What programmers discuss', address: 'https://hn.algolia.com', kinds: ['hackernews'], fresh: SOON, rules: { gap: 200, atOnce: 2, perMinute: 30, ms: 5_000 }, weight: 0.5, fits: (q) => q.what === 'anything' && (ABOUT_CODE.test(q.text) || /\b(?:software|open.?source|programming|llms?|startup|framework|hacker news)\b/i.test(q.text)),
    async search(q, a) {
      const talk = q.place === 'hackernews', all = core(q.text, /^(?:programmers?|say|discuss(?:ion)?|think|hacker|people|developers?)$/i), found = list(at(await get(a, '/api/v1/search', { query: all.join(' '), tags: 'story', hitsPerPage: talk ? '8' : '5', numericFilters: 'points>10' }), 'hits'))
      return found.flatMap((h) => {
        const id = text(h['objectID'], 20), there = web(h['url']), about = some([count(h['points'], 'point'), count(h['num_comments'], 'comment')]).join(', ')
        // For the whole web the page they talk about counts, and for this place what they say about it.
        return hit(h['title'], talk || !there ? (id && /^\d+$/.test(id) ? `https://news.ycombinator.com/item?id=${id}` : undefined) : there, [some([text(h['story_text'], 1_200), `Discussed on Hacker News: ${about}`, talk && there && `About ${there}`]).join('. ')], { date: h['created_at'] })
      })
    },
  },
  {
    // CC0. Its two requests count together with those to Wikipedia, so for the whole web it is asked only about a thing with a name.
    id: 'wikidata', name: 'Wikidata', what: 'Exact numbers, dates and official websites', address: 'https://www.wikidata.org/w/api.php', kinds: ['wikidata', 'companies'], rules: WIKIMEDIA, weight: 0.7,
    fits: (q) => { const all = matter(q.text); return q.what === 'anything' && all.length < 4 && all.some((w) => isName(w, q.text) || /[.\d]/.test(w)) }, search: wikidata,
  },
  {
    // CC BY-SA 4.0.
    id: 'wiktionary', name: 'Wiktionary', what: 'What words mean', address: 'https://en.wiktionary.org/w/api.php', kinds: ['dictionary'], rules: WIKIMEDIA, weight: 0.8,
    async search(q, a) {
      const quoted = [...q.text.matchAll(/["“”„«»']([^"“”„«»']{2,60})["“”„«»']/g)].map((m) => m[1]!), all = core(q.text, /^(?:word|words|means?|meaning|definition|define|dictionary|translate|english|synonyms?)$/i)
      // They give the whole text of one page only, so the words are tried together first and then the longest one.
      const ask = async (word: string): Promise<Thing[]> => (word ? pages(a, await wiki(a, { titles: [...new Set([word, word.toLowerCase()])].join('|'), prop: 'extracts|info', explaintext: '1', exlimit: '1', inprop: 'url', redirects: '1' })).filter((p) => !p['missing'] && typeof p['extract'] === 'string') : [])
      const first = await ask(quoted[0] ?? all.join(' ')), long = all.toSorted((x, y) => y.length - x.length)[0]
      return (first.length || !long || (all.length < 2 && !quoted[0]) ? first : await ask(long)).slice(0, 1).flatMap((p) => {
        const parts = String(p['extract']).split(/\n(?==+ )/).map((x) => x.replace(/^=+ *(.*?) *=+\s*/, '$1: ').replace(/\s+/g, ' ').trim()).filter((x) => /[^:]{3,}: \S/.test(x) && !/^(?:Translations|Derived terms|Related terms|References|Further reading|Anagrams|See also)\b/.test(x))
        return hit(p['title'], p['fullurl'], parts.slice(0, 8))
      })
    },
  },
  {
    // CC BY-SA 4.0.
    id: 'wikivoyage', name: 'Wikivoyage', what: 'Travel guides', address: 'https://en.wikivoyage.org/w/api.php', rules: WIKIMEDIA, weight: 0.8, kinds: [], fits: (q) => q.what === 'anything' && TRAVEL.test(q.text),
    async search(q, a) {
      return pages(a, await wiki(a, { generator: 'search', gsrsearch: core(q.text, /^(?:travel|trip|visit|sights?|sightseeing|things|do|see|itinerary|vacation|holiday|weekend|days?)$/i).join(' '), gsrlimit: '3', prop: 'extracts|info', exintro: '1', explaintext: '1', exlimit: 'max', inprop: 'url' })).flatMap((p) => hit(p['title'], p['fullurl'], [p['extract']]))
    },
  },
  {
    // One request a second without a contact address.
    id: 'openlibrary', name: 'Open Library', what: 'Books and who wrote them', address: 'https://openlibrary.org', kinds: ['books'], rules: { gap: 1_000, atOnce: 1, ms: 6_000 }, weight: 0.8,
    search: (q, a) => wider(core(q.text, /^(?:books?|novels?|authors?|wrote|written|write|read|published)$/i), async (text_) => list(at(await get(a, '/search.json', { q: text_, limit: '8', fields: 'key,title,author_name,first_publish_year,cover_i,edition_count' }), 'docs')).flatMap((d) => (typeof d['key'] === 'string' && d['key'].startsWith('/works/') ? thing(d['title'], `https://openlibrary.org${d['key']}`, known({ what: 'book' as const, by: words(d['author_name'], 3) || undefined, facts: some([num(d['first_publish_year']) && `First published ${String(d['first_publish_year'])}`, count(d['edition_count'], 'edition')]) }), { picture: Number.isSafeInteger(d['cover_i']) && Number(d['cover_i']) > 0 ? `https://covers.openlibrary.org/b/id/${String(d['cover_i'])}-M.jpg` : undefined }) : []))),
  },
  {
    // The free books of Project Gutenberg, at the Internet Archive: Gutenberg's own site doesn't want programs in its search.
    id: 'archive', name: 'Internet Archive', what: 'Free classic books', address: 'https://archive.org', kinds: ['gutenberg'], rules: { gap: 1_000, atOnce: 1, ms: 8_000 }, weight: 0.8,
    async search(q, a) {
      const all = core(q.text, /^(?:books?|read|free|classics?|by|gutenberg|project|want|download)$/i).map((w) => w.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean)
      if (!all.length) return []
      const ask = async (join: string): Promise<Hit[]> => list(at(await get(a, `/advancedsearch.php?${[['q', `(${all.map((w) => `(title:${w} OR creator:${w})`).join(join)}) AND collection:gutenberg AND mediatype:texts`], ['fl[]', 'identifier'], ['fl[]', 'title'], ['fl[]', 'creator'], ['fl[]', 'year'], ['rows', '6'], ['output', 'json']].map((p) => p.map((x) => encodeURIComponent(x!)).join('=')).join('&')}`), 'response', 'docs')).flatMap((d) => (/^[\w.-]{1,120}$/.test(String(d['identifier'])) ? thing(d['title'], `https://archive.org/details/${String(d['identifier'])}`, known({ what: 'book' as const, by: words(d['creator'], 3) || undefined, facts: ['Free to read'] })) : []))
      const found = await ask(' AND ')
      return found.length || all.length < 2 ? found : ask(' OR ')
    },
  },
  {
    // One question every three seconds. The descriptions are CC0, the papers themselves are only linked.
    id: 'arxiv', name: 'arXiv', what: 'Papers about computers, physics and mathematics', address: 'https://export.arxiv.org', kinds: ['papers'], rules: { gap: 3_000, atOnce: 1, ms: 8_000 }, weight: 0.8, fits: (q) => q.what === 'anything' && /\b(?:arxiv|papers?|preprint)\b/i.test(q.text),
    async search(q, a) {
      const all = core(q.text, PAPER).map((w) => w.replace(/[^\p{L}\p{N}.-]/gu, '')).filter(Boolean), newest = /\b(?:recent|newest|latest|new|20[2-9]\d)\b/i.test(q.text)
      if (!all.length) return []
      const xml = await a.gate.ask(`${a.address}/api/query?${new URLSearchParams({ search_query: all.map((w) => `all:${w}`).join(' AND '), max_results: '8', sortBy: newest ? 'submittedDate' : 'relevance', sortOrder: 'descending' })}`, { signal: a.signal })
      return xml.split('<entry>').slice(1, 9).flatMap((e) => {
        const id = /arxiv\.org\/abs\/([\w.\/-]{4,40})/.exec(inside(e, 'id') ?? '')?.[1], by = [...e.matchAll(/<name>([^<]{1,120})<\/name>/g)].map((m) => text(m[1])).slice(0, 4), date = inside(e, 'published')?.slice(0, 10)
        return id ? thing(inside(e, 'title'), `https://arxiv.org/abs/${id}`, known({ what: 'paper' as const, by: some(by).join(', ') || undefined, about: text(inside(e, 'summary'), 1_200), facts: some([date && date.slice(0, 4), 'arXiv']) }), { date }) : []
      })
    },
  },
  {
    id: 'crossref', name: 'Crossref', what: 'Papers of all fields', address: 'https://api.crossref.org', kinds: ['papers'], rules: { gap: 1_000, atOnce: 1, ms: 8_000 }, weight: 0.6,
    async search(q, a) {
      return list(at(await get(a, '/works', { query: core(q.text, PAPER).join(' '), rows: '6', select: 'DOI,title,author,issued,container-title,abstract,URL' }), 'message', 'items')).flatMap((w) => {
        const [year] = (at(w, 'issued', 'date-parts', '0') ?? []) as unknown[]
        // Entries with neither a year nor a journal are leftovers.
        if (!num(year) && !words(w['container-title'], 1)) return []
        return thing(words(w['title'], 1), w['URL'], known({ what: 'paper' as const, by: list(w['author']).slice(0, 4).map((p) => some([text(p['given'], 60), text(p['family'], 60)]).join(' ')).join(', ') || undefined, about: text(w['abstract'], 1_200), facts: some([num(year) && String(year), words(w['container-title'], 1)]) }))
      })
    },
  },
  {
    // Free for everybody up to a small sum a day. A search costs a hundredth of it.
    id: 'openalex', name: 'OpenAlex', what: 'Papers and how often they are cited', address: 'https://api.openalex.org', kinds: ['papers'], rules: { gap: 300, atOnce: 1, perDay: 80, ms: 6_000 }, weight: 1,
    async search(q, a) {
      return list(at(await get(a, '/works', { search: core(q.text, PAPER).join(' '), 'per-page': '6', select: 'id,doi,display_name,publication_year,authorships,open_access,cited_by_count' }), 'results')).flatMap((w) => thing(w['display_name'], w['doi'] ?? w['id'], known({ what: 'paper' as const, by: list(w['authorships']).slice(0, 4).map((x) => text(at(x, 'author', 'display_name'), 80)).filter(Boolean).join(', ') || undefined, facts: some([num(w['publication_year']) && String(w['publication_year']), count(w['cited_by_count'], 'citation'), at(w, 'open_access', 'is_oa') === true && 'Free to read']) }), { said: [web(at(w, 'open_access', 'oa_url')) && `Free copy: ${web(at(w, 'open_access', 'oa_url'))!}`] }))
    },
  },
  {
    id: 'europepmc', name: 'Europe PMC', what: 'Medical studies', address: 'https://www.ebi.ac.uk/europepmc/webservices/rest', kinds: ['medicine'], rules: { gap: 300, atOnce: 1, perMinute: 30, ms: 6_000 }, weight: 0.8, fits: (q) => q.what === 'anything' && /\b(?:stud(?:y|ies)|clinical|side effects?|meta-?analys[ie]s|pubmed)\b/i.test(q.text),
    async search(q, a) {
      return list(at(await get(a, '/search', { query: core(q.text, PAPER).join(' '), format: 'json', pageSize: '6', resultType: 'core' }), 'resultList', 'result')).flatMap((r) => (/^[A-Z]{2,5}$/.test(String(r['source'])) && /^[\w.-]{1,40}$/.test(String(r['id'])) ? thing(r['title'], `https://europepmc.org/article/${String(r['source'])}/${String(r['id'])}`, known({ what: 'paper' as const, by: text(r['authorString'], 160), about: text(r['abstractText'], 1_400), facts: some([text(r['pubYear'], 4), words(at(r, 'pubTypeList', 'pubType'), 2), r['isOpenAccess'] === 'Y' && 'Free to read']) }), { date: r['firstPublicationDate'] }) : []))
    },
  },
  {
    id: 'trials', name: 'ClinicalTrials.gov', what: 'Medical trials, running and finished', address: 'https://clinicaltrials.gov/api/v2', kinds: ['medicine'], rules: { gap: 500, atOnce: 1, perMinute: 20, ms: 6_000 }, weight: 0.5,
    async search(q, a) {
      return list(at(await get(a, '/studies', { 'query.term': core(q.text, PAPER).join(' '), pageSize: '3', fields: 'NCTId,BriefTitle,OverallStatus,BriefSummary,StartDate' }), 'studies')).flatMap((s) => {
        const p = s['protocolSection'], id = String(at(p, 'identificationModule', 'nctId')), status = text(at(p, 'statusModule', 'overallStatus'), 40)?.toLowerCase().replaceAll('_', ' ')
        return /^NCT\d+$/.test(id) ? thing(at(p, 'identificationModule', 'briefTitle'), `https://clinicaltrials.gov/study/${id}`, known({ what: 'paper' as const, about: text(at(p, 'descriptionModule', 'briefSummary'), 1_200), facts: some(['Trial', status, text(at(p, 'statusModule', 'startDateStruct', 'date'), 10) && `began ${text(at(p, 'statusModule', 'startDateStruct', 'date'), 10)!}`]) })) : []
      })
    },
  },
  {
    id: 'fyyd', name: 'fyyd', what: 'Podcasts', address: 'https://api.fyyd.de/0.2', kinds: ['podcasts'], unread: true, rules: { gap: 1_000, atOnce: 1, ms: 8_000 }, weight: 0.8,
    async search(q, a) { return list(at(await get(a, '/search/podcast', { term: core(q.text, /^(?:podcasts?|recommend|listen|episodes?|about)$/i).join(' '), count: '8' }), 'data')).flatMap((p) => thing(p['title'], p['htmlURL'], known({ what: 'podcast' as const, by: text(p['author'], 120), about: text(p['description'], 600), facts: some([count(p['episode_count'], 'episode')]) }), { picture: p['layoutImageURL'] })) },
  },
  {
    id: 'dailymotion', name: 'Dailymotion', what: 'Videos', address: 'https://api.dailymotion.com', kinds: ['videos'], unread: true, rules: { gap: 300, atOnce: 1, perMinute: 20, ms: 5_000 }, weight: 0.8,
    async search(q, a) { return list(at(await get(a, '/videos', { search: core(q.text, VIDEO).join(' '), limit: '6', fields: 'id,title,url,thumbnail_360_url,duration,owner.screenname,created_time' }), 'list')).flatMap((v) => hit(v['title'], v['url'], [some([text(v['owner.screenname'], 100) && `By ${text(v['owner.screenname'], 100)!}`, num(v['duration']) && `${Math.max(1, Math.round(Number(v['duration']) / 60))} minutes`]).join(', ')], { picture: v['thumbnail_360_url'], date: num(v['created_time']) ? iso(Number(v['created_time']) * 1_000) : undefined })) },
  },
  {
    id: 'sepia', name: 'SepiaSearch', what: 'Videos on PeerTube', address: 'https://sepiasearch.org', kinds: ['videos'], unread: true, rules: { gap: 500, atOnce: 1, perMinute: 20, ms: 6_000 }, weight: 0.6,
    async search(q, a) { return list(at(await get(a, '/api/v1/search/videos', { search: core(q.text, VIDEO).join(' '), count: '6', nsfw: 'false' }), 'data')).flatMap((v) => hit(v['name'], v['url'], [text(v['description'], 600), text(at(v, 'channel', 'displayName'), 100)], { picture: v['thumbnailUrl'], date: v['publishedAt'] })) },
  },
  {
    // A free collection that volunteers keep. Only stations that answered at the last check.
    id: 'radio', name: 'Radio Browser', what: 'Live radio stations', address: 'https://all.api.radio-browser.info', kinds: ['radio'], fresh: HOUR, rules: { gap: 300, atOnce: 1, perMinute: 20, ms: 6_000 }, weight: 0.8,
    async search(q, a) {
      const { codes: [country], rest } = countriesIn(q.text), all = core(rest, /^(?:radios?|stations?|play|live|listen|music|online)$/i).filter((w) => !/^(?:radios?|stations?)$/i.test(w)), base = { limit: '8', hidebroken: 'true', order: 'votes', reverse: 'true', ...(country ? { countrycode: country } : {}) }
      const ask = (by: Record<string, string>): Promise<unknown> => get(a, '/json/stations/search', { ...by, ...base })
      let found = all.length ? list(await ask({ name: all.join(' ') })) : country ? list(await ask({})) : []
      if (found.length < 4 && all.length) found = [...found, ...list(await ask({ tag: all[0]!.toLowerCase() }))]
      return [...new Map(found.map((s) => [s['stationuuid'], s])).values()].slice(0, 8).flatMap((s) => { const plays = web(s['url_resolved']); return thing(s['name'], web(s['homepage']) ?? plays, known({ what: 'radio' as const, facts: some([text(s['country'], 60), words(String(s['tags'] ?? '').split(',').slice(0, 3), 3), num(s['bitrate']) && `${String(s['bitrate'])} kbit/s`]) }), { said: [plays && `Plays at ${plays}`] }) })
    },
  },
  {
    // CC BY-SA 4.0. 20 requests in 10 seconds.
    id: 'tvmaze', name: 'TVmaze', what: 'Series', address: 'https://api.tvmaze.com', kinds: ['films'], rules: { gap: 500, atOnce: 1, ms: 5_000 }, weight: 0.7,
    async search(q, a) {
      return list(await get(a, '/search/shows', { q: core(q.text, /^(?:series|shows?|tv|films?|movies?|seasons?|episodes?|directed|director|actors?|cast|watch|who)$/i).join(' ') })).slice(0, 4).flatMap(({ show: s }) => thing(at(s, 'name'), at(s, 'url'), known({ what: 'film' as const, about: text(at(s, 'summary'), 900), facts: some(['Series', text(at(s, 'premiered'), 4) && `${text(at(s, 'premiered'), 4)!}${text(at(s, 'ended'), 4) ? ` to ${text(at(s, 'ended'), 4)!}` : ''}`, words(at(s, 'genres'), 3), text(at(s, 'network', 'name') ?? at(s, 'webChannel', 'name'), 60), num(at(s, 'rating', 'average')) && `${String(at(s, 'rating', 'average'))} of 10`]) }), { picture: at(s, 'image', 'medium') }))
    },
  },
  {
    // CC0. Only works that are free to show.
    id: 'met', name: 'Metropolitan Museum', what: 'Works of art', address: 'https://collectionapi.metmuseum.org/public/collection', kinds: ['art'], rules: { gap: 60, atOnce: 4, perMinute: 60, ms: 6_000 }, weight: 0.8,
    async search(q, a) {
      const ids = at(await get(a, '/v1.1/search', { q: core(q.text, /^(?:art|museums?|works?|paintings?|show|pictures?)$/i).join(' '), hasImages: 'true' }), 'objectIDs')
      const all = await Promise.all((Array.isArray(ids) ? ids : []).filter((x) => Number.isSafeInteger(x)).slice(0, 8).map((id) => get(a, `/v1/objects/${String(id)}`, {}, true).catch(() => null)))
      return all.filter((o) => at(o, 'isPublicDomain') === true).flatMap((o) => thing(at(o, 'title'), `https://www.metmuseum.org/art/collection/search/${String(at(o, 'objectID'))}`, known({ what: 'art' as const, by: text(at(o, 'artistDisplayName'), 120), facts: some([text(at(o, 'objectDate'), 60), text(at(o, 'medium'), 100), text(at(o, 'culture'), 60), 'Metropolitan Museum']) }), { picture: at(o, 'primaryImageSmall') }))
    },
  },
  {
    // CC BY 4.0.
    id: 'worldbank', name: 'World Bank', what: 'Numbers about countries', address: 'https://api.worldbank.org/v2', kinds: ['country_numbers'], rules: { gap: 200, atOnce: 2, perMinute: 30, ms: 8_000 }, weight: 0.8,
    async search(q, a) {
      const { codes } = countriesIn(q.text), i = INDICATORS.find(([r]) => r.test(q.text))
      if (!codes.length || !i) return []
      return (await Promise.all(codes.slice(0, 4).map((c) => get(a, `/country/${c}/indicator/${i[1]}`, { format: 'json', per_page: '12' })))).flatMap((j, n) => {
        const rows = list(at(j, '1')).filter((r) => typeof r['value'] === 'number')
        return rows.length ? hit(`${i[2]}, ${words(at(rows[0], 'country', 'value'))}`, `https://data.worldbank.org/indicator/${i[1]}?locations=${codes[n]!}`, [`${i[2]} in ${i[3]}: ${rows.map((r) => `${words(r['date'])}: ${PLAIN.format(Number(r['value']))}`).join('; ')}`]) : []
      })
    },
  },
  {
    // They have no search, only the newest postings of all. So the app looks through these itself, and the site learns nothing of the question.
    id: 'arbeitnow', name: 'Arbeitnow', what: 'Jobs in Europe', address: 'https://www.arbeitnow.com', kinds: ['jobs'], fresh: HOUR, rules: { gap: 1_000, atOnce: 1, perMinute: 4, ms: 10_000 }, weight: 0.7,
    async search(q, a) {
      const all = [...new Set(core(q.text, /^(?:jobs?|work|positions?|openings?|hiring|remote|as|looking)$/i).flatMap(terms))], far = /\bremote\b/i.test(q.text)
      return list(at(await get(a, '/api/job-board-api'), 'data')).map((j) => { const title = terms(String(j['title'])), where = terms(`${String(j['location'])} ${words(j['tags'])}`); return { j, title: all.filter((w) => title.includes(w)).length, n: all.filter((w) => title.includes(w) || where.includes(w)).length } })
        .filter((x) => x.title && (!far || x.j['remote'] === true)).sort((x, y) => y.n - x.n).slice(0, 8).flatMap(({ j }) => thing(j['title'], j['url'], known({ what: 'job' as const, by: text(j['company_name'], 120), about: text(j['description'], 500), facts: some([text(j['location'], 80), j['remote'] === true && 'Remote', words(j['job_types'], 2)]) }), { date: num(j['created_at']) ? iso(Number(j['created_at']) * 1_000) : undefined }))
    },
  },
  {
    id: 'cheapshark', name: 'CheapShark', what: 'Prices of games', address: 'https://www.cheapshark.com', kinds: ['games'], unread: true, fresh: HOUR, rules: { gap: 1_000, atOnce: 1, ms: 5_000 }, weight: 0.8,
    async search(q, a) { return list(await get(a, '/api/1.0/games', { title: core(q.text, /^(?:games?|deals?|cheapest|steam|buy|pc)$/i).join(' '), limit: '6' })).flatMap((g) => hit(g['external'], `https://www.cheapshark.com/redirect?dealID=${String(g['cheapestDealID'])}`, [`Cheapest now: ${words(g['cheapest'])} US dollars`])) },
  },
  {
    id: 'endoflife', name: 'endoflife.date', what: 'How long versions are supported', address: 'https://endoflife.date/api/v1', kinds: ['software_ends'], fresh: 6 * HOUR, rules: { gap: 100, atOnce: 2, perMinute: 30, ms: 5_000 }, weight: 0.9, fits: (q) => q.what === 'anything' && VERSIONED.test(q.text),
    async search(q, a) {
      const flat = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), all = matter(q.text).map(flat).filter(Boolean), pairs = all.slice(1).map((w, i) => all[i]! + w), asked = new Set([...pairs, ...all])
      const found = list(at(await get(a, '/products'), 'result')).flatMap((p) => { const names = [p['name'], p['label'], ...(Array.isArray(p['aliases']) ? p['aliases'] : [])].map((n) => flat(String(n))), long = Math.max(0, ...names.filter((n) => asked.has(n)).map((n) => n.length)); return long ? [{ name: String(p['name']), long }] : [] }).sort((x, y) => y.long - x.long)[0]
      if (!found || !/^[\w.-]{1,80}$/.test(found.name)) return []
      const p = at(await get(a, `/products/${found.name}`), 'result')
      const lines = list(at(p, 'releases')).slice(0, 12).map((r) => some([`${words(r['label'])}: came out ${words(r['releaseDate'])}`, text(r['eoasFrom'], 12) && `active support until ${text(r['eoasFrom'], 12)!}`, text(r['eolFrom'], 12) ? `security updates until ${text(r['eolFrom'], 12)!}` : r['isEol'] === true ? 'no longer supported' : 'supported', text(at(r, 'latest', 'name'), 40) && `newest is ${text(at(r, 'latest', 'name'), 40)!} of ${words(at(r, 'latest', 'date'))}`]).join(', '))
      return hit(`${words(at(p, 'label'))}, versions and support`, `https://endoflife.date/${found.name}`, [lines.slice(0, 6).join('. '), lines.slice(6).join('. ')].filter(Boolean), { date: at(p, 'releases', '0', 'latest', 'date') })
    },
  },
  {
    id: 'nager', name: 'Nager.Date', what: 'Public holidays', address: 'https://date.nager.at', kinds: ['holidays'], unread: true, rules: { gap: 300, atOnce: 1, ms: 5_000 }, weight: 0.8,
    async search(q, a) {
      const { codes: [c] } = countriesIn(q.text), year = /\b20\d\d\b/.exec(q.text)?.[0] ?? String(new Date().getFullYear())
      return c ? hit(`Public holidays ${year}, ${c}`, `https://date.nager.at/publicholiday/${year}/${c}`, [list(await get(a, `/api/v3/PublicHolidays/${year}/${c}`, {}, true)).map((h) => `${words(h['date'])} ${words(h['localName'])} (${words(h['name'])}${h['global'] === false ? ', not in the whole country' : ''})`).join('; ')]) : []
    },
  },
  {
    // The public data of a US authority.
    id: 'usgs', name: 'USGS', what: 'Earthquakes', address: 'https://earthquake.usgs.gov', kinds: ['earthquakes'], fresh: SOON, rules: { gap: 300, atOnce: 1, perMinute: 20, ms: 6_000 }, weight: 0.9,
    async search(q, a) {
      const name = matter(q.text).filter((w) => !QUAKE.test(w)).join(' '), spot = name ? await a.spot?.(name) : undefined, back = /\b(?:today|now|yesterday)\b/i.test(q.text) ? 2 : /\bweek\b/i.test(q.text) ? 8 : 31
      const found = list(at(await get(a, '/fdsnws/event/1/query', { format: 'geojson', limit: '10', orderby: 'time', starttime: iso(Date.now() - back * DAY), minmagnitude: spot ? '2.5' : '4.5', ...(spot ? { latitude: spot.lat.toFixed(2), longitude: spot.lon.toFixed(2), maxradiuskm: spot.zoom < 7 ? '700' : '300' } : {}) }), 'features'))
      const about = `Earthquakes of the last ${back} days${spot ? ` near ${spot.name}` : ' in the whole world'}, from magnitude ${spot ? '2.5' : '4.5'}`
      return hit(about, 'https://earthquake.usgs.gov/earthquakes/map/', [`${about}: ${found.map((f) => { const p = f['properties'], ms = Number(at(p, 'time')); return `${dated(ms > 0 ? iso(ms) : '') ?? ''} UTC, magnitude ${String(at(p, 'mag'))}, ${words(at(p, 'place'))}` }).join('; ') || 'none'}`])
    },
  },
  {
    // 15 requests an hour without an account.
    id: 'launches', name: 'The Space Devs', what: 'Rocket launches', address: 'https://ll.thespacedevs.com', kinds: ['space'], fresh: SOON, rules: { gap: 1_000, atOnce: 1, perMinute: 3, perDay: 100, ms: 8_000 }, weight: 0.8,
    async search(q, a) {
      const search = matter(q.text).filter((w) => !/^(?:space|rockets?|launch(?:es)?|next|upcoming|when|start)$/i.test(w)).join(' ')
      return list(at(await get(a, '/2.3.0/launches/upcoming/', { limit: '6', mode: 'list', ...(search ? { search } : {}) }), 'results')).flatMap((l) => (/^[\w-]{1,60}$/.test(String(l['id'])) ? thing(l['name'], `https://ll.thespacedevs.com/2.3.0/launches/${String(l['id'])}/`, known({ what: 'launch' as const, about: text(at(l, 'status', 'description'), 300), facts: some([dated(l['net']) && `${dated(l['net'])!} UTC`, text(at(l, 'status', 'name'), 60), text(at(l, 'net_precision', 'name'), 40) && `exact to the ${text(at(l, 'net_precision', 'name'), 40)!.toLowerCase()}`]) })) : []))
    },
  },
  {
    // Five requests in 30 seconds without a key.
    id: 'nvd', name: 'NVD', what: 'Known security holes', address: 'https://services.nvd.nist.gov', kinds: [], fresh: HOUR, rules: { gap: 6_000, atOnce: 1, ms: 10_000 }, weight: 0.8, fits: (q) => q.what === 'anything' && /\bCVE-\d{4}-\d+\b|\bvulnerabilit|\bsecurity (?:hole|flaw|issue)s?\b/i.test(q.text),
    async search(q, a) {
      const id = /\bCVE-\d{4}-\d{4,7}\b/i.exec(q.text)?.[0]?.toUpperCase(), word = core(q.text, /^(?:cves?|vulnerabilit\w*|security|holes?|flaws?|issues?)$/i).slice(0, 2).join(' ')
      const j = await get(a, '/rest/json/cves/2.0', id ? { cveId: id } : { keywordSearch: word, pubStartDate: iso(Date.now() - 119 * DAY), pubEndDate: iso(Date.now()), resultsPerPage: '20' }, true)
      return list(at(j, 'vulnerabilities')).map((v) => v['cve']).sort((x, y) => String(at(y, 'published')).localeCompare(String(at(x, 'published')))).slice(0, 5).flatMap((c) => {
        const name = String(at(c, 'id')), m = Object.values((at(c, 'metrics') ?? {}) as Record<string, unknown>).flatMap(list)[0]
        return /^CVE-[\d-]+$/.test(name) ? hit(name, `https://nvd.nist.gov/vuln/detail/${name}`, [some([text(list(at(c, 'descriptions')).find((d) => d['lang'] === 'en')?.['value'], 1_200), num(at(m, 'cvssData', 'baseScore')) && `Score ${String(at(m, 'cvssData', 'baseScore'))} of 10`]).join(' ')], { date: at(c, 'published') }) : []
      })
    },
  },
]
