import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FEEDS, headlines, readFeed, type Feed, type Item } from '../../src/web/feeds.ts'
import { same, Web, type Trail } from '../../src/web/web.ts'
import { keen, world, you, type World } from './helpers.ts'

const WIKI = { text: JSON.stringify({ query: { pages: [{ index: 1, title: 'Soup', fullurl: 'https://en.wikipedia.org/wiki/Soup', extract: 'Soup is food.' }] } }) }
let w: World
const trail = (): Trail => ({ asked: new Set(), opened: new Set() })
const pages = (from: string, n = 4): object[] => Array.from({ length: n }, (_, i) => ({ title: `${from} ${i}`, url: `http://${from}${i}.test/`, snippet: `# Soup\nGood soup from ${from}, number ${i}.`, snippets: [`Good soup from ${from}`], published_at: '2026-12-20T10:00:00Z' }))
const hosts = (): string[] => w.asked.map((a) => new URL(a.url).hostname).filter((h) => !/wiki/.test(h))
beforeEach(async () => { w = await world() })
afterEach(() => w.end())

describe('the search of the whole web', () => {
  it('asks one after the other, and nobody else once there is enough', async () => {
    w.services['api.keenable.ai'] = () => ({ text: keen(pages('keen')) })
    w.services['api.you.com'] = () => ({ text: you(pages('you')) })
    const t = trail(), { hits, note } = await w.web.search('good soup', 'anything', 6, t)
    expect([hits.length, note, hosts()]).toEqual([4, undefined, ['api.keenable.ai']])
    expect(hits[0]).toMatchObject({ title: 'keen 0', date: '2026-12-20', passages: ['## Soup Good soup from keen, number 0.'], from: ['Keenable'] })
    expect(t.asked.has('You.com')).toBe(false)
  })
  it('goes on to the next when one refuses, finds too little or takes too long', async () => {
    w.services['api.you.com'] = () => ({ text: you(pages('you')) })
    for (const [n, first] of [{ status: 429, text: '' }, { text: keen(pages('keen', 1)) }, { text: keen(pages('keen')), wait: 4_500 }].entries()) {
      w.services['api.keenable.ai'] = () => first
      w.web.set({ service: 'keenable', on: true })
      const from = performance.now(), { hits, note } = await w.web.search(`good soup ${n}`, 'anything', 6, trail())
      expect([hits.some((h) => h.from.includes('You.com')), note]).toEqual([true, undefined])
      expect(performance.now() - from).toBeLessThan(3_500)
    }
  })
  it('says that the whole web is missing while all of them rest', async () => {
    w.services['api.keenable.ai'] = w.services['api.you.com'] = () => ({ status: 429, text: '', retryAfter: '600' })
    w.services['en.wikipedia.org'] = () => WIKI
    const { hits, note, open } = await w.web.search('soup', 'anything', 6, trail())
    expect([hits.map((h) => h.title), note, open]).toEqual([['Soup'], "The search of the whole web didn't answer, so this comes only from Wikipedia.", undefined])
    expect([w.web.whole()! > 500_000, w.web.brisk]).toEqual([true, false])
  })
  it('asks what the user set up first, and never sends the key anywhere else', async () => {
    w.services['api.keenable.ai'] = () => ({ text: keen(pages('keen')) })
    w.services['api.exa.ai'] = () => ({ text: JSON.stringify({ results: pages('exa') }) })
    await w.web.set({ service: 'exa', key: 'secret-one' })
    await w.web.search('good soup', 'anything', 6, trail())
    expect(hosts()).toEqual(['api.exa.ai'])
    await w.web.set({ service: 'exa', on: false }); w.asked.length = 0
    const now = await w.web.set({ service: 'keenable', key: 'secret-two' })
    expect(now.services.find((s) => s.id === 'keenable')).toMatchObject({ state: 'ready', takes: 'key', hasKey: true })
    expect(JSON.stringify(now)).not.toContain('secret-two')
    await w.web.search('more soup', 'anything', 6, trail())
    const [ask] = w.asked.filter((a) => a.url.includes('keenable'))
    expect([ask!.url, ask!.headers['x-api-key'], ask!.headers['x-keenable-title']]).toEqual(['https://api.keenable.ai/v1/search', 'secret-two', undefined])
    await w.web.set({ service: 'keenable', key: '' }); w.asked.length = 0
    await w.web.search('other soup', 'anything', 6, trail())
    const [free] = w.asked.filter((a) => a.url.includes('keenable'))
    expect([free!.url, free!.headers['x-api-key'], free!.headers['x-keenable-title']]).toEqual(['https://api.keenable.ai/v1/search/public', undefined, 'LocalAssistant'])
  })
  it('stays off when the user turned it off', async () => {
    w.services['api.you.com'] = () => ({ text: you(pages('you')) })
    await w.web.set({ service: 'keenable', on: false })
    await w.web.search('good soup', 'anything', 6, trail())
    expect(hosts()).toEqual(['api.you.com'])
  })
  it('knows an article under both addresses of the encyclopedia', () => { expect(same('https://wikipedia.org/wiki/eiffel_tower')).toBe(same('https://en.wikipedia.org/wiki/Eiffel_Tower')); expect(same('https://x.test/A')).not.toBe(same('https://x.test/a')) })
})

describe('a page that is empty without a full browser', () => {
  const EMPTY = `<html><head><title>App</title></head><body><div id="root"></div><script>${'x'.repeat(3_000)}</script></body></html>`, COPY = { results: [{ url: 'http://keen0.test/', title: 'The app', author: 'A. Writer', published_at: '2026-12-01T00:00:00Z', content: `# The app\n\n![logo](http://x.test/l.png)It has [many](http://x.test/) **good** parts.\n\n* one\n* two\n\n${'It works well in winter. '.repeat(20)}` }] }
  const start = (copy: () => { status?: number; text: string }): void => { w.services['api.keenable.ai'] = (u) => (u.pathname.includes('fetch') ? copy() : { text: keen(pages('keen')) }); for (let i = 0; i < 4; i++) w.sites[`keen${i}.test/`] = EMPTY }
  it('is read from the copy of the search engine, when it came from a search', async () => {
    start(() => ({ text: JSON.stringify(COPY) }))
    await w.web.search('good soup', 'anything', 6, trail())
    const p = await w.web.read('http://keen0.test/', trail())
    expect(p).toMatchObject({ title: 'The app', by: 'A. Writer', date: '2026-12-01', bare: false })
    expect(p.blocks.slice(0, 4)).toEqual(['## The app', 'It has many good parts.', '- one', '- two'])
    expect(w.asked.at(-1)).toMatchObject({ url: 'https://api.keenable.ai/v1/fetch/public', body: { urls: ['http://keen0.test/'] } })
  })
  it('never sends an address there that the user wrote, nor a page whose site says no', async () => {
    start(() => ({ text: JSON.stringify(COPY) }))
    w.sites['private.test/secret?key=1'] = EMPTY; w.sites['keen1.test/'] = { status: 403 }
    await w.web.search('good soup', 'anything', 6, trail())
    expect((await w.web.read('http://private.test/secret?key=1', trail())).bare).toBe(true)
    await expect(w.web.read('http://keen1.test/', trail())).rejects.toThrow('does not let the app read')
    expect(w.asked.filter((a) => a.url.includes('fetch'))).toEqual([])
  })
  it('never sends an address there that only the own server found, and asks nothing when it is turned off', async () => {
    start(() => ({ text: JSON.stringify(COPY) }))
    w.services['home-search.test'] = () => ({ text: JSON.stringify({ results: [0, 1, 2, 3].map((n) => ({ title: `Plan ${n}`, url: `http://keen${n}.test/`, content: 'Good soup' })) }) })
    await w.web.set({ service: 'searxng', address: 'http://home-search.test' })
    expect((await w.web.search('good soup', 'anything', 6, trail())).hits[0]!.from).toEqual(['SearXNG'])
    expect((await w.web.read('http://keen0.test/', trail())).bare).toBe(true)
    await w.web.set({ service: 'searxng', on: false })
    await w.web.search('other soup', 'anything', 6, trail())
    await w.web.set({ service: 'keenable', on: false })
    expect((await w.web.read('http://keen2.test/', trail())).bare).toBe(true)
    expect(w.asked.filter((a) => a.url.includes('fetch'))).toEqual([])
  })
  it('stays empty when there is no copy, and the search goes on', async () => {
    start(() => ({ status: 403, text: '{"error":"blocked"}' }))
    await w.web.search('good soup', 'anything', 6, trail())
    for (const i of [0, 1, 2]) expect((await w.web.read(`http://keen${i}.test/`, trail())).bare).toBe(true)
    expect(w.web.status().services.find((s) => s.id === 'keenable')!.state).toBe('ready')
  })
})

describe('news from the publishers', () => {
  const NOW = Date.parse('2026-12-26T12:00:00Z'), item = (title: string, hours: number, more = ''): string => `<item><title><![CDATA[${title}]]></title><link>http://n.test/${encodeURIComponent(title)}</link><description>&lt;p&gt;About ${title} &amp;amp; more&lt;/p&gt;</description><pubDate>${new Date(NOW - hours * 3_600_000).toUTCString()}</pubDate>${more}</item>`
  const rss = (...items: string[]): string => `<?xml version="1.0"?><rss><channel><title>All</title><link>http://n.test/</link>${items.join('')}</channel></rss>`
  it('reads RSS and Atom, with date and picture', () => {
    const [a] = readFeed(rss(item('Vote > in Serbia', 2, '<media:thumbnail width="120" url="http://n.test/small.jpg"/><media:content medium="image" url="http://n.test/big.jpg?a=1&amp;b=2" width="1200"/>')))
    expect(a).toEqual({ title: 'Vote > in Serbia', address: 'http://n.test/Vote%20%3E%20in%20Serbia', about: 'About Vote > in Serbia & more', at: NOW - 7_200_000, date: '2026-12-26', picture: 'http://n.test/big.jpg?a=1&b=2' })
    expect(readFeed('<feed><entry><title type="html">Snow</title><link rel="self" href="http://n.test/api"/><link rel="alternate" href="http://n.test/snow"/><updated>2026-12-26T09:00:00+01:00</updated><summary>Much</summary></entry></feed>')).toEqual([{ title: 'Snow', address: 'http://n.test/snow', about: 'Much', at: Date.parse('2026-12-26T08:00:00Z'), date: '2026-12-26' }])
  })
  it('stays quick and calm with a feed made to hurt', () => {
    const from = performance.now()
    for (const bad of ['', '<item', '<item>'.repeat(200_000), '<item><title>'.repeat(50_000), `<item>${'<link '.repeat(100_000)}</item>`, `<item><title>${'<![CDATA['.repeat(50_000)}</title></item>`, '<item><title>x</title><link>javascript:alert(1)</link></item>', '<item><title>x</title><link>file:///c:/x</link></item>']) expect(readFeed(bad)).toEqual([])
    expect(performance.now() - from).toBeLessThan(2_000)
  })
  const feeds: Feed[] = [{ language: 'en', name: 'A', address: 'a' }, { language: 'en', name: 'B', address: 'b' }, { language: 'en', name: 'T', address: 't', topic: /tech/i }, { language: 'fr', name: 'F', address: 'f' }]
  const lists: Record<string, Item[]> = { a: readFeed(rss(item('Serbia votes for a president', 1), item('Rain in Rome', 3), item('Old Serbia vote', 24 * 9))), b: readFeed(rss(item('A president in Serbia is chosen', 5), item('Football', 2))), t: readFeed(rss(item('A new chip', 4))), f: readFeed(rss(item('La neige à Paris', 1))) }
  const ask = async (q: string, l = 'en', opened: string[] = []): Promise<string[]> => (await headlines(q, l, 4, async (x) => { opened.push(x); if (x === 'b' && q.includes('broken')) throw new Error('down'); return lists[x]! }, feeds, NOW)).map((i) => i.title)
  it('finds what fits, new first, and nothing older than a week', async () => {
    expect(await ask('latest news Serbia president')).toEqual(['Serbia votes for a president', 'A president in Serbia is chosen'])
    expect(await ask('news about volcanoes')).toEqual([])
  })
  it('gives the newest of each in turn when no subject is named, and goes on when one is down', async () => {
    expect(await ask('news today')).toEqual(['Serbia votes for a president', 'Football', 'Rain in Rome', 'A president in Serbia is chosen'])
    expect(await ask('actualités du jour', 'fr')).toEqual(['La neige à Paris'])
    expect(await ask('news today broken')).not.toContain('Football')
  })
  it('asks a feed about one subject only for that subject, and speaks English when a language has none', async () => {
    const opened: string[] = []
    expect(await ask('tech news today', 'en', opened)).toEqual(['A new chip'])
    await ask('news today', 'en', opened); expect(opened).toEqual(['a', 'b', 't', 'a', 'b'])
    expect(await ask('news today', 'fi')).toHaveLength(4)
  })
  it('goes through the whole search, keeps a feed for some minutes and only opens what is public', async () => {
    const from = FEEDS.splice(0)
    try {
      FEEDS.push({ language: 'en', name: 'A', address: 'http://n.test/feed' }, { language: 'en', name: 'B', address: 'http://home.test/feed' })
      w.sites['n.test/feed'] = { type: 'application/rss+xml', body: rss(item('Serbia votes', 1)).replace(/<pubDate>[^<]+/, `<pubDate>${new Date().toUTCString()}`) }
      const t = trail(), { hits, note } = await w.web.search('news Serbia', 'news', 6, t)
      expect([hits.map((h) => [h.title, h.from]), note]).toEqual([[['Serbia votes', ['News sites']]], "The search of the whole web didn't answer, so this comes only from News sites."])
      expect([...t.opened]).toEqual(['n.test'])
      await w.web.search('Serbia news now', 'news', 6, trail())
      expect(w.opened.filter((o) => o.includes('feed'))).toEqual(['n.test/feed'])
      const again = new Web({ db: w.db, folder: w.folder + '/2', ...w.options }); again.close()
    } finally { FEEDS.splice(0, FEEDS.length, ...from) }
  })
  it('knows only publishers over a safe line, each once', () => { expect(FEEDS.every((f) => f.address.startsWith('https://'))).toBe(true); expect(new Set(FEEDS.map((f) => f.address)).size).toBe(FEEDS.length) })
})
