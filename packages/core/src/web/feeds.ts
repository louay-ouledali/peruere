import { plain } from './entities.ts'
import { day } from './facts.ts'
import { terms, wanted } from './passages.ts'

/** One headline of a publisher. */
export interface Item { title: string; address: string; about: string; /** When it came out, in ms. */ at: number; date?: string; picture?: string }
export interface Feed { language: string; name: string; address: string; /** Only for questions about this. All its headlines count as fitting then. */ topic?: RegExp }

const TECH = /\b(?:tech\w*|software|computers?|ai|phones?|smartphones?|internet|apps?|chips?|robots?|cyber\w*|gadgets?)\b/i, SCIENCE = /\b(?:scien\w*|research\w*|stud(?:y|ies)|space|climate|physics|biology|astronomy|nasa)\b/i
const MONEY = /\b(?:business|econom\w*|inflation|markets?|stocks?|banks?|trade|prices?|interest rates?)\b/i, SPORT = /\b(?:sports?|football|soccer|tennis|basketball|olympics?|cricket|rugby|formula 1|f1)\b/i, HEALTH = /\b(?:health|medic\w*|disease|vaccin\w*|hospitals?|virus)\b/i
/** Feeds are made for programs: publishers put their newest headlines there for anybody to read, without a key and without a search company in between. All answered on 26 December 2026. */
export const FEEDS: Feed[] = [
  { language: 'en', name: 'BBC', address: 'https://feeds.bbci.co.uk/news/rss.xml' }, { language: 'en', name: 'BBC', address: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
  { language: 'en', name: 'Al Jazeera', address: 'https://www.aljazeera.com/xml/rss/all.xml' }, { language: 'en', name: 'The Guardian', address: 'https://www.theguardian.com/world/rss' },
  { language: 'en', name: 'NPR', address: 'https://feeds.npr.org/1001/rss.xml' }, { language: 'en', name: 'DW', address: 'https://rss.dw.com/rdf/rss-en-all' },
  { language: 'en', name: 'France 24', address: 'https://www.france24.com/en/rss' }, { language: 'en', name: 'Euronews', address: 'https://www.euronews.com/rss' },
  { language: 'en', name: 'Ars Technica', address: 'https://feeds.arstechnica.com/arstechnica/index', topic: TECH }, { language: 'en', name: 'BBC', address: 'https://feeds.bbci.co.uk/news/technology/rss.xml', topic: TECH },
  { language: 'en', name: 'ScienceDaily', address: 'https://www.sciencedaily.com/rss/top.xml', topic: SCIENCE }, { language: 'en', name: 'BBC', address: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml', topic: SCIENCE },
  { language: 'en', name: 'BBC', address: 'https://feeds.bbci.co.uk/news/business/rss.xml', topic: MONEY }, { language: 'en', name: 'BBC', address: 'https://feeds.bbci.co.uk/sport/rss.xml', topic: SPORT }, { language: 'en', name: 'BBC', address: 'https://feeds.bbci.co.uk/news/health/rss.xml', topic: HEALTH },
  { language: 'fr', name: 'France 24', address: 'https://www.france24.com/fr/rss' }, { language: 'fr', name: 'Le Monde', address: 'https://www.lemonde.fr/rss/une.xml' }, { language: 'fr', name: 'RFI', address: 'https://www.rfi.fr/fr/rss' }, { language: 'fr', name: 'franceinfo', address: 'https://www.franceinfo.fr/titres.rss' },
  { language: 'de', name: 'Tagesschau', address: 'https://www.tagesschau.de/index~rss2.xml' }, { language: 'de', name: 'DW', address: 'https://rss.dw.com/xml/rss-de-all' }, { language: 'de', name: 'Der Spiegel', address: 'https://www.spiegel.de/schlagzeilen/index.rss' }, { language: 'de', name: 'ORF', address: 'https://rss.orf.at/news.xml' },
  { language: 'es', name: 'El País', address: 'https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/portada' }, { language: 'es', name: 'BBC Mundo', address: 'https://feeds.bbci.co.uk/mundo/rss.xml' }, { language: 'es', name: 'France 24', address: 'https://www.france24.com/es/rss' },
  { language: 'it', name: 'ANSA', address: 'https://www.ansa.it/sito/ansait_rss.xml' }, { language: 'it', name: 'Rai News', address: 'https://www.rainews.it/rss/tutti' },
  { language: 'pt', name: 'BBC Brasil', address: 'https://feeds.bbci.co.uk/portuguese/rss.xml' }, { language: 'pt', name: 'Agência Brasil', address: 'https://agenciabrasil.ebc.com.br/rss/ultimasnoticias/feed.xml' },
  { language: 'nl', name: 'NOS', address: 'https://feeds.nos.nl/nosnieuwsalgemeen' },
  { language: 'ar', name: 'BBC عربي', address: 'https://feeds.bbci.co.uk/arabic/rss.xml' }, { language: 'ar', name: 'France 24', address: 'https://www.france24.com/ar/rss' }, { language: 'ar', name: 'الجزيرة', address: 'https://www.aljazeera.net/aljazeerarss/a7c186be-1baa-4bd4-9d80-a84db769f779/73d0e1b4-532f-45ef-b135-bfdff8b8cab9' },
  { language: 'ru', name: 'BBC Русская', address: 'https://feeds.bbci.co.uk/russian/rss.xml' }, { language: 'tr', name: 'BBC Türkçe', address: 'https://feeds.bbci.co.uk/turkce/rss.xml' }, { language: 'pl', name: 'TVN24', address: 'https://tvn24.pl/najnowsze.xml' },
  { language: 'ja', name: 'NHK', address: 'https://news.web.nhk/n-data/conf/na/rss/cat0.xml' }, { language: 'zh', name: 'BBC 中文', address: 'https://feeds.bbci.co.uk/zhongwen/trad/rss.xml' },
  { language: 'sr', name: 'N1', address: 'https://n1info.rs/feed/' }, { language: 'sr', name: 'RTS', address: 'https://www.rts.rs/vesti/rss.html' }, { language: 'uk', name: 'Українська правда', address: 'https://www.pravda.com.ua/rss/' },
]

/** What stands between the tags of the first element with one of these names. Only looks forward, so a broken feed costs no time. */
function inside(xml: string, ...names: string[]): string {
  for (const name of names) {
    let at = xml.indexOf(`<${name}`)
    while (at >= 0 && !/[\s>/]/.test(xml[at + name.length + 1] ?? '')) at = xml.indexOf(`<${name}`, at + 1)
    if (at < 0) continue
    const from = xml.indexOf('>', at), to = from < 0 || xml[from - 1] === '/' ? -1 : xml.indexOf(`</${name}>`, from)
    if (to > from) return xml.slice(from + 1, to)
  }
  return ''
}
const words = (raw: string, most: number): string => plain(plain(raw.replace(/<!\[CDATA\[|\]\]>/g, '')).replace(/<[^<>]*>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, most)
const web = (s: string | undefined): string | undefined => { const a = plain((s ?? '').replace(/<!\[CDATA\[|\]\]>/g, '')).trim(); return /^https?:\/\/[^\s<>"]+$/.test(a) && a.length < 2_000 ? a : undefined }
const attr = (tag: string, name: string): string | undefined => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1]

/** Reads RSS and Atom. Whatever is broken in it is left out. */
export function readFeed(xml: string): Item[] {
  const out: Item[] = [], name = /<item[\s>]/.test(xml) ? 'item' : 'entry'
  for (let at = xml.indexOf(`<${name}`); at >= 0 && out.length < 150;) {
    const end = xml.indexOf(`</${name}>`, at)
    if (end < 0) break
    const one = xml.slice(at, Math.min(end, at + 40_000)), tags = one.match(/<(?:link|media:thumbnail|media:content|enclosure)\s[^<>]*>/g) ?? []
    at = xml.indexOf(`<${name}`, end)
    const link = web(inside(one, 'link')) ?? web(attr(tags.find((t) => t.startsWith('<link') && !/rel=["'](?!alternate)/.test(t)) ?? '', 'href')) ?? web(inside(one, 'guid')), title = words(inside(one, 'title'), 300)
    if (!link || !title) continue
    const when = words(inside(one, 'pubDate', 'dc:date', 'published', 'updated'), 60), time = Date.parse(when)
    // A tiny picture looks bad on a card. The page itself has a larger one.
    const picture = tags.filter((t) => !t.startsWith('<link') && !/type=["'](?!image)/.test(t) && !/medium=["'](?!image)/.test(t) && !(Number(attr(t, 'width') ?? 999) < 400)).map((t) => web(attr(t, 'url'))).find(Boolean)
    const date = Number.isNaN(time) ? undefined : day(new Date(time).toISOString())
    out.push({ title, address: link, about: words(inside(one, 'description', 'summary', 'content:encoded', 'content'), 600), at: Number.isNaN(time) ? 0 : time, ...(date ? { date } : {}), ...(picture ? { picture } : {}) })
  }
  return out
}

/** Words that ask for news, but not about what. */
const NEWS = new Set(terms('news headline headlines actualité actualités nouvelles nachrichten schlagzeilen noticias titulares notizie notícias nieuws أخبار اخبار новости новини haber haberler haberleri wiadomości vesti vijesti ニュース 新闻 新聞'))
const TIME = new Set([...NEWS, ...terms('latest today tonight now current breaking recent this week month morning world top story stories update updates happening january february march april may june july august september october november december aujourd hui derniers dernières jour monde semaine heute aktuell aktuelle neueste welt woche hoy últimas mundo semana oggi ultime mondo hoje vandaag laatste اليوم آخر العالم сегодня последние сьогодні bugün son dakika dzisiaj najnowsze danas najnovije 今日 最新')])
/** Whether somebody asks for news in so many words. */
export const asksForNews = (question: string): boolean => terms(question).some((t) => NEWS.has(t))

const WEEK = 7 * 86_400_000
/** The headlines that fit a question, the newest first. Without a subject the newest of each publisher in turn. */
export async function headlines(question: string, language: string, most: number, open: (address: string) => Promise<Item[]>, feeds = FEEDS, now = Date.now()): Promise<Item[]> {
  const speaks = feeds.some((f) => f.language === language) ? language : 'en', mine = feeds.filter((f) => f.language === speaks), about = mine.filter((f) => f.topic?.test(question))
  const lists = (await Promise.all(mine.filter((f) => !f.topic || about.includes(f)).map(async (f) => { try { return { f, items: await open(f.address) } } catch { return { f, items: [] } } }))).map(({ f, items }) => ({ f, items: items.filter((i) => i.at > now - WEEK && i.at < now + 86_400_000).sort((a, b) => b.at - a.at) }))
  const subject = wanted(question).filter((t) => !TIME.has(t) && !/^(?:19|20)\d\d$/.test(t)), seen = new Set<string>(), out: Item[] = []
  const take = (i: Item | undefined): void => { if (i && !seen.has(i.address) && !seen.has(i.title)) { seen.add(i.address); seen.add(i.title); out.push(i) } }
  if (subject.length) {
    const fits = lists.flatMap(({ items }) => items).map((i) => { const title = new Set(terms(i.title)), all = new Set([...title, ...terms(i.about)]); return { i, met: subject.filter((t) => all.has(t)).length / subject.length, up: subject.filter((t) => title.has(t)).length } }).filter((x) => x.met >= 0.5)
    for (const x of fits.sort((a, b) => b.met - a.met || b.up - a.up || b.i.at - a.i.at)) take(x.i)
  }
  // Nothing about the words themselves, but the whole feed is about the subject, or there is none.
  if (!subject.length || (out.length < 3 && about.length)) { const from = about.length ? lists.filter(({ f }) => about.includes(f)) : lists; for (let n = 0; n < most; n++) for (const { items } of from) take(items[n]) }
  return out.slice(0, most)
}
