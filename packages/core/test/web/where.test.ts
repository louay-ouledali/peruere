import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppEvent } from '@app/shared'
import { described, understand } from '../../src/agent/tools.ts'
import { COLLECTIONS } from '../../src/web/collections.ts'
import { WebDesk } from '../../src/web/desk.ts'
import { amountOf, countriesIn, moneyIn } from '../../src/web/names.ts'
import { severalIn, type Spot } from '../../src/web/places.ts'
import { SOURCES } from '../../src/web/services.ts'
import { clock, forecast, placeOf, skyWords, weatherWords } from '../../src/web/sky.ts'
import { current, WEB_NAMES } from '../../src/web/tools.ts'
import { byName, videoIn, type Found, type Trail } from '../../src/web/web.ts'
import { HINTS, WHERE, whereOf } from '../../src/web/where.ts'
import { world, you, type World } from './helpers.ts'

let w: World
const trail = (): Trail => ({ asked: new Set(), opened: new Set() }), d = { max: 6_000, signal: new AbortController().signal }
const user = (text: string): AppEvent => ({ type: 'message.user', messageId: 'u', text, from: 'window', seq: 1, at: '', sessionId: 's' })
const desk = (events: AppEvent[] = [user('hello')]): WebDesk => new WebDesk(w.web, events, new Map())
const say = (o: unknown): { text: string } => ({ text: JSON.stringify(o) })
beforeEach(async () => { w = await world({}, []) })
afterEach(() => w.end())
const rouen = { features: [{ properties: { osm_type: 'R', osm_id: 7, osm_value: 'city', type: 'city', name: 'Rouen', country: 'France' }, geometry: { coordinates: [1.0993, 49.4431] } }] }

describe('the places of the search', () => {
  it('are the same for every session, and each can be answered or helped out for', () => {
    const [tool] = described(['search']), { where } = (tool!.function.parameters as { properties: { where: { enum: string[]; description: string } } }).properties
    expect(where.enum).toEqual(WHERE)
    expect(JSON.stringify(tool).length).toBeLessThan(950)
    const own = new Set(SOURCES.flatMap((s) => s.kinds ?? []))
    for (const k of WHERE) expect([k, own.has(k) || k in HINTS || ['web', 'news', 'recipes', 'pictures', 'places'].includes(k)]).toEqual([k, true])
  })
  it('are found under the names a small model gives them', () => { expect(['GitHub.com', 'arXiv', 'youtube', 'stack overflow', 'nowhere', undefined, 7, 'constructor'].map(whereOf)).toEqual(['github', 'papers', 'videos', 'stackoverflow', 'web', 'web', 'web', 'web']) })
})

describe('the names of before', () => {
  const both = [...WEB_NAMES, 'search_files']
  it('mean the tool of today', () => {
    expect(current('search_web', '{"question":"soup","what":"recipes"}', WEB_NAMES)).toEqual({ tool: 'search', input: '{"where":"recipes","question":"soup"}' })
    expect(current('search_web', '{"question":"soup"}', WEB_NAMES).input).toBe('{"where":"web","question":"soup"}')
    expect(current('find_place', '{"place":"Old House","near":"Rouen","several":true}', WEB_NAMES)).toEqual({ tool: 'search', input: '{"where":"places","question":"Old House, Rouen"}' })
    expect(current('search', '{"pattern":"a+","files":"*.ts"}', both)).toEqual({ tool: 'search_files', input: '{"pattern":"a+","files":"*.ts"}' })
  })
  it('change nothing that is right, and give nobody a tool they don\'t have', () => {
    for (const [tool, input, names] of [['search', '{"where":"web","question":"a"}', both], ['search_web', '{"question":"a"}', ['read_file']], ['find_place', '{"place":"a"}', []], ['run_command', '{"command":"search_web"}', both], ['search', '{"pattern":"a"}', WEB_NAMES], ['search', '{"pattern":"a","question":"b"}', both]] as const) expect(current(tool, input, names)).toEqual({ tool, input })
    expect(() => understand('search_web', '{"question":"a"}', ['read_file'])).toThrow('There is no tool called search_web')
    expect(() => understand('search_web', '{"question":', WEB_NAMES)).toThrow('not complete')
    for (const odd of ['null', '[]', '7', '""', '{"question":7}']) expect(() => understand('search_web', odd, WEB_NAMES)).toThrow('not right')
  })
})

describe('which addresses may be opened after a search', () => {
  const evil = 'http://evil.test/x'
  it('not those of a file once the AI changed something, also under the old name of the file tool', async () => {
    for (const [tool, input] of [['search_files', '{"pattern":"http"}'], ['search', '{"pattern":"http"}']] as const) {
      const k = desk()
      k.heard('write_file', '{"path":"a.txt","text":"x"}', '', 'change')
      k.heard(tool, input, `a.txt:1: ${evil}`, 'read')
      expect(k.strange(evil)).toContain('put this address together')
    }
  })
  it('those a search of the web brought, but never one the AI put into its question', () => {
    const k = desk()
    k.heard('search', `{"where":"web","question":"${evil}?words=secret"}`, `Nothing for ${evil}?words=secret, but http://good.test/a`, 'read')
    expect(k.strange(`${evil}?words=secret`)).toContain('put this address together'); expect(k.strange('http://good.test/a')).toBeNull()
  })
})

describe('a place of its own', () => {
  const npm = { objects: [{ downloads: { weekly: 31_786_582 }, package: { name: 'fast-csv', version: '6.2.3', description: 'CSV <b>parser</b>', license: 'MIT', date: '2026-12-17T22:21:56.011Z', links: { repository: 'git+https://github.com/C2FO/fast-csv.git' } } }, { package: {} }, null] }
  it('answers with a card and a number, and only this place is asked', async () => {
    w.services['registry.npmjs.org'] = () => say(npm)
    const k = desk(), out = await k.search('npm package csv parser', 'npm', 'c', d), f = k.given()!
    expect(out).toContain('[1] fast-csv (npmjs.com, 2026-12-17)'); expect(out).toContain('Source code: https://github.com/C2FO/fast-csv'); expect(f.open).toBeUndefined()
    expect(f.cards).toEqual([{ kind: 'items', items: [{ n: 1, what: 'package', title: 'fast-csv', about: 'CSV parser', facts: ['Version 6.2.3', 'MIT', '31.8M downloads a week'] }] }])
    expect(w.asked.map((a) => new URL(a.url).hostname)).toEqual(['registry.npmjs.org']); expect(new URL(w.asked[0]!.url).searchParams.get('text')).toBe('csv parser')
    await desk().search('npm package csv parser', 'npm', 'c', d); expect(w.asked.length).toBe(1)
  })
  it('lets the web help out when it is away, and says so', async () => {
    w.services['registry.npmjs.org'] = () => ({ status: 503, text: '' }); w.services['en.wikipedia.org'] = () => say({ query: { pages: [{ index: 1, title: 'Csv', fullurl: 'https://en.wikipedia.org/wiki/Csv', extract: 'Csv is a format.' }] } })
    const k = desk(), out = await k.search('csv', 'npm', 'c', d)
    expect(out).toContain('“npm” can\'t be asked directly right now, so this comes from a search of the web'); expect(k.given()!.open).toBe(true)
  })
  it('says that nothing is there, instead of making it look as if it wasn\'t asked', async () => {
    w.services['registry.npmjs.org'] = () => say({ objects: [] }); w.services['en.wikipedia.org'] = () => say({ query: { pages: [{ index: 1, title: 'Csv', fullurl: 'https://en.wikipedia.org/wiki/Csv', extract: 'Csv is a format.' }] } })
    expect(await desk().search('csv', 'npm', 'c', d)).toContain('Nothing was found under “npm”')
  })
  it('is never asked while nobody has read its terms, and can\'t be turned on', async () => {
    const unread = COLLECTIONS.filter((s) => s.unread)
    expect(unread.map((s) => s.id).toSorted()).toEqual(['aws_docs', 'cheapshark', 'dailymotion', 'fyyd', 'microsoft_docs', 'nager', 'sepia'])
    for (const s of unread) { await expect(w.web.set({ service: s.id, on: true })).rejects.toThrow('Nobody has read the terms'); expect(await w.web.look(s.kinds![0]!, 'history', 6, trail())).toBeNull() }
    expect(w.web.status().services.filter((s) => s.state === 'unread').every((s) => !s.on)).toBe(true); expect(w.asked).toEqual([])
  })
  it('can be turned off like any other', async () => { await w.web.set({ service: 'npm', on: false }); expect(await w.web.look('npm', 'csv', 6, trail())).toBeNull(); expect(w.asked).toEqual([]) })
  it('stays out of a question to the whole web that it doesn\'t fit', async () => {
    await w.web.search('how do bees make honey', 'anything', 6, trail()).catch(() => {})
    expect([...new Set(w.asked.map((a) => new URL(a.url).hostname))]).toEqual(['en.wikipedia.org'])
  })
  it('never makes more than six at once for one question', async () => {
    const t = trail(); await w.web.search('npm crate css paper study security CVE-2021-44228 react Heron latest version travel news', 'anything', 6, t).catch(() => {})
    expect(t.asked.size).toBeLessThanOrEqual(6)
  })
})

describe('what the collections answer, as they did on 28 December 2026', () => {
  const look = async (where: Parameters<World['web']['look']>[0], text: string): Promise<{ title: string; address: string; said: string; item?: unknown }[]> => (await w.web.look(where, text, 8, trail()))!.map((h) => ({ title: h.title, address: h.address, said: h.passages.join(' '), item: h.item }))
  it('PyPI knows only exact names, and a name that doesn\'t exist doesn\'t send it to rest', async () => {
    w.services['pypi.org'] = (u) => (u.pathname === '/pypi/httpx/json' ? say({ info: { name: 'httpx', version: '0.29.0', summary: 'The next generation HTTP client.', license_expression: 'BSD-3-Clause', requires_python: '>=3.10' }, urls: [{ upload_time_iso_8601: '2026-11-26T15:58:35Z' }] }) : { status: 404, text: '{}' })
    expect(await look('pypi', 'newest version of httpx')).toMatchObject([{ title: 'httpx', address: 'https://pypi.org/project/httpx/', item: { facts: ['Version 0.29.0', 'BSD-3-Clause', 'Python >=3.10'] } }])
    expect(w.web.status().services.find((s) => s.id === 'pypi')!.state).toBe('ready')
  })
  it('PyPI has no search, so a stranger that is only called like one of the words doesn\'t answer', async () => {
    const has: Record<string, object> = { read: { name: 'read', version: '0.0.2', summary: 'Read files faster' }, excel: { name: 'excel', version: '1', summary: 'Reserved' }, openpyxl: { name: 'openpyxl', version: '3.1.5', summary: 'A Python library to read/write Excel 2010 xlsx files' } }
    w.services['pypi.org'] = (u) => { const i = has[u.pathname.split('/')[2]!]; return i ? say({ info: i }) : { status: 404, text: '{}' } }
    expect(await look('pypi', 'read excel files')).toEqual([]); expect((await look('pypi', 'openpyxl excel')).map((h) => h.title)).toEqual(['openpyxl'])
  })
  it('crates come by how much they are used, and the one with this very name first', async () => {
    w.services['crates.io'] = () => say({ crates: [['cdk-http-client', 25], ['http-client', 526], ['reqwest', 343_639]].map(([name, recent_downloads]) => ({ name, recent_downloads, max_stable_version: '1.0.0' })) })
    expect((await look('crates', 'http client')).map((h) => h.title)).toEqual(['http-client', 'reqwest', 'cdk-http-client'])
  })
  it('a model for a task is looked for by the task, with a name when there is one', async () => {
    const asked: string[] = []
    w.services['huggingface.co'] = (u) => { asked.push(`${u.searchParams.get('pipeline_tag')} ${u.searchParams.get('search')}`); return say(u.searchParams.get('search') === 'nobody' ? [] : [{ id: 'openai/whisper-small' }]) }
    await look('huggingface', 'small speech to text model'); await look('huggingface', 'whisper transcription'); expect(await look('huggingface', 'nobody translation')).toHaveLength(1)
    expect(asked).toEqual(['automatic-speech-recognition null', 'automatic-speech-recognition whisper', 'translation nobody', 'translation null'])
  })
  it('what is called exactly like the question goes first', () => {
    const f = (title: string, score: number): Found => ({ title, address: 'https://a.test', passages: [], score, from: [] })
    expect(byName([f('Is Attention All You Need?', 0.12), f('Something else', 0.11), f('Attention Is All You Need', 0.1)], 'attention is all you need').map((x) => x.title)).toEqual(['Attention Is All You Need', 'Is Attention All You Need?', 'Something else'])
  })
  it('crates.io, Docker Hub and Hugging Face', async () => {
    w.services['crates.io'] = () => say({ crates: [{ name: 'pdf', max_stable_version: '0.10.0', description: 'PDF reader', downloads: 709_781, repository: 'https://github.com/pdf-rs/pdf' }] })
    w.services['hub.docker.com'] = () => say({ results: [{ repo_name: 'postgres', short_description: 'A database.', is_official: true, pull_count: 13_566_927_698 }, { repo_name: 'cimg/postgres' }] })
    w.services['huggingface.co'] = () => say([{ id: 'a/Coder-7B-GGUF', downloads: 3_273_260, tags: ['gguf', 'license:apache-2.0'], pipeline_tag: 'text-generation' }, { id: 'b/hidden', private: true }])
    expect((await look('crates', 'read pdf files'))[0]).toMatchObject({ address: 'https://crates.io/crates/pdf', item: { facts: ['Version 0.10.0', '709.8K downloads'] } })
    expect((await look('docker', 'official postgres image')).map((x) => x.address)).toEqual(['https://hub.docker.com/_/postgres', 'https://hub.docker.com/r/cimg/postgres'])
    expect(await look('huggingface', '7B coder models')).toMatchObject([{ title: 'a/Coder-7B-GGUF', item: { facts: ['text generation', '3.3M downloads', 'licence apache-2.0'] } }])
  })
  it('arXiv, Crossref and OpenAlex together', async () => {
    w.services['export.arxiv.org'] = () => ({ text: '<?xml version="1.0"?><feed><id>x</id><entry><id>http://arxiv.org/abs/2611.05611v1</id><title>Hybrid\n Spark</title><published>2026-11-03T20:55:26Z</published><summary>Drafts &amp; checks.</summary><author><name>Ekagra Ranjan</name></author></entry></feed>' })
    w.services['api.crossref.org'] = () => say({ message: { items: [{ title: ['The function of roads'], URL: 'https://doi.org/10.1/x', issued: { 'date-parts': [[1976, 12, 31]] }, 'container-title': ['Roman Roads'], author: [{ given: 'Ann', family: 'Lee' }] }] } })
    w.services['api.openalex.org'] = () => say({ results: [{ id: 'https://openalex.org/W1', doi: null, display_name: 'Roads again', publication_year: 2020, cited_by_count: 12, authorships: [{ author: { display_name: 'Bo Li' } }], open_access: { is_oa: true, oa_url: 'https://free.test/a.pdf' } }] })
    const found = await look('papers', 'papers about speculative decoding')
    expect(found.find((x) => x.title === 'Hybrid Spark')).toMatchObject({ address: 'https://arxiv.org/abs/2611.05611v1', item: { by: 'Ekagra Ranjan', about: 'Drafts & checks.', facts: ['2026', 'arXiv'] } })
    expect(found.find((x) => x.title === 'Roads again')).toMatchObject({ address: 'https://openalex.org/W1', item: { facts: ['2020', '12 citations', 'Free to read'] } }); expect(found.find((x) => x.address.includes('doi.org'))).toMatchObject({ item: { by: 'Ann Lee', facts: ['1976', 'Roman Roads'] } })
    expect(new URL(w.asked.find((a) => a.url.includes('arxiv'))!.url).searchParams.get('search_query')).toBe('all:speculative AND all:decoding')
  })
  it('endoflife.date finds the product by its other names', async () => {
    w.services['endoflife.date'] = (u) => say(u.pathname.endsWith('/products') ? { result: [{ name: 'nodejs', aliases: ['node'], label: 'Node.js' }, { name: 'java', aliases: [], label: 'Java' }] } : { result: { label: 'Node.js', releases: [{ label: '24 (LTS)', releaseDate: '2025-05-06', eolFrom: '2028-04-30', eoasFrom: '2026-10-20', latest: { name: '24.9.0', date: '2026-12-01' } }] } })
    const [x] = await look('software_ends', 'Until when does Node 24 get security updates?')
    expect(x).toMatchObject({ address: 'https://endoflife.date/nodejs' }); expect(x!.said).toContain('24 (LTS): came out 2025-05-06, active support until 2026-10-20, security updates until 2028-04-30, newest is 24.9.0 of 2026-12-01')
  })
  it('the World Bank by country and kind of number, and nothing for a question it can\'t place', async () => {
    w.services['api.worldbank.org'] = () => say([{ page: 1 }, [{ country: { value: 'Tunisia' }, date: '2025', value: null }, { country: { value: 'Tunisia' }, date: '2024', value: 12_277_109 }]])
    expect(await look('country_numbers', 'population of Tunisia')).toMatchObject([{ title: 'Population, Tunisia', address: 'https://data.worldbank.org/indicator/SP.POP.TOTL?locations=TN', said: 'Population in people: 2024: 12,277,109' }])
    expect(await look('country_numbers', 'how happy is everybody')).toEqual([])
  })
  it('earthquakes near a place', async () => {
    w.services['photon.komoot.io'] = () => say(rouen); w.services['earthquake.usgs.gov'] = () => say({ features: [{ properties: { mag: 4.1, place: '5 km W of there', time: 1_798_467_923_613 } }] })
    const [x] = await look('earthquakes', 'earthquake near Rouen this week'); expect(x!.said).toContain('magnitude 4.1, 5 km W of there'); expect(new URL(w.asked.at(-1)!.url).searchParams.get('latitude')).toBe('49.44')
  })
  it('Wikidata tells facts with the names of what they point to, the newest first', async () => {
    const value = (v: unknown, rank = 'normal', year?: string) => ({ rank, mainsnak: { datavalue: { value: v } }, ...(year ? { qualifiers: { P585: [{ datavalue: { value: { time: `+${year}-01-01T00:00:00Z` } } }] } } : {}) })
    w.services['www.wikidata.org'] = (u) => say(u.searchParams.get('action') === 'wbsearchentities' ? { search: [{ id: 'Q90' }, { id: 'evil|Q1' }] } : u.searchParams.get('ids') === 'Q90' ? { entities: { Q90: { labels: { en: { value: 'Paris' } }, descriptions: { en: { value: 'capital of France' } }, claims: { P1082: [value({ amount: '+2000000', unit: '1' }, 'normal', '2010'), value({ amount: '+2100000', unit: '1' }, 'normal', '2023')], P17: [value({ id: 'Q142' })], P856: [value('https://www.paris.fr/')] } } } } : { entities: { Q142: { labels: { en: { value: 'France' } } } } })
    const [x] = await look('wikidata', 'population of Paris'); expect(x!.address).toBe('https://www.wikidata.org/wiki/Q90'); expect(x!.said).toBe('capital of France. Population: 2,100,000. Country: France. Official website: https://www.paris.fr/')
  })
  it('survive answers in another shape', async () => {
    for (const odd of ['null', '[]', '{}', '7', '"x"', '{"objects":7,"results":{},"data":[null,7],"message":[]}']) for (const s of SOURCES) if (s.search && s.kinds?.length && !s.unread) {
      w.services[new URL(s.address.replace('{language}', 'en')).hostname] = () => ({ text: odd })
      const gate = { ask: async () => odd, rest: () => {}, good: () => {} } as never
      await s.search({ text: 'population of France 2026 “word”', what: 'anything', language: 'en', most: 6, place: s.kinds[0]! }, { gate, address: s.address }).then((h) => { expect(Array.isArray(h)).toBe(true) }, (e: unknown) => { expect((e as Error).name === 'TypeError' ? `${s.id}: ${(e as Error).message}` : '').toBe('') })
    }
  })
})

describe('weather', () => {
  const at = (time: string, t: number, sign: string, rain: number, six = false) => ({ time, data: { instant: { details: { air_temperature: t, wind_speed: 5 } }, [six ? 'next_6_hours' : 'next_1_hours']: { summary: { symbol_code: sign }, details: { precipitation_amount: rain } } } })
  const raw = JSON.stringify({ properties: { timeseries: [at('2026-12-28T09:00:00Z', 4.2, 'lightrain', 0.4), at('2026-12-28T10:00:00Z', 6, 'cloudy', 0), at('2026-12-28T23:00:00Z', 1, 'fog', 0), at('2026-12-29T06:00:00Z', -2, 'heavysnowshowersandthunder_day', 3, true), at('2026-12-29T12:00:00Z', 3, 'clearsky_day', 0, true)] } })
  const spot: Spot = { osm: 'node/1', name: 'Rouen', address: 'Rouen, France', lat: 49.4431, lon: 1.0993, zoom: 12 }
  it('puts the hours together to days by the clock of the place', () => {
    const f = forecast(raw, spot, 1)!
    expect(f).toMatchObject({ place: 'Rouen, France', now: { degrees: 4, wind: 18, sky: 'light rain' } }); expect(f.days.map((x) => [x.date, x.low, x.high, x.rain])).toEqual([['2026-12-28', 4, 6, 0.4], ['2026-12-29', -2, 3, 3]])
    expect(weatherWords(f, new Date(2026, 11, 28))).toMatch(/Tuesday,? 29 December \(tomorrow\)/); expect(forecast('{}', spot, 0)).toBeNull()
  })
  it('knows the signs, the clock and what is the place in a question', () => {
    expect(['partlycloudy_night', 'lightssleetshowersandthunder_day', 'rain', 'evil<script>', 7].map(skyWords)).toEqual(['partly cloudy', 'light sleet showers and thunder', 'rain', undefined, undefined])
    expect([clock(139.7, 1), clock(1, 2), clock(-74, 1)]).toEqual([9, 2, -5]); expect(['Will it rain in Rouen tomorrow?', 'weather New York', 'weather this weekend'].map(placeOf)).toEqual(['Rouen', 'New York', ''])
  })
  it('shows a card, and sends no more than two digits of the place', async () => {
    w.services['photon.komoot.io'] = () => say(rouen); w.services['api.met.no'] = () => ({ text: raw })
    const k = desk(), out = await k.search('weather Rouen tomorrow', 'weather', 'c', d); expect(k.given()!.cards).toMatchObject([{ kind: 'weather', weather: { n: 1, place: 'Rouen, France' } }]); expect(out).toContain('light rain')
    const u = new URL(w.asked.at(-1)!.url).searchParams; expect([u.get('lat'), u.get('lon')]).toEqual(['49.44', '1.10'])
  })
  it('asks for the town instead of guessing it', async () => { await expect(desk().search('will it rain tomorrow', 'weather', 'c', d)).rejects.toThrow('which town'); expect(w.asked).toEqual([]) })
})

describe('money', () => {
  it('reads who wants what for what', () => {
    expect(moneyIn('How many Tunisian dinars are 100 euros?')).toEqual({ amount: 100, from: 'EUR', to: ['TND'] }); expect(moneyIn('1.234,50 € in USD')).toEqual({ amount: 1234.5, from: 'EUR', to: ['USD'] })
    expect(moneyIn('$20 to yen')).toEqual({ amount: 20, from: 'USD', to: ['JPY'] }); expect(moneyIn('dollar rate')).toEqual({ amount: 1, from: 'USD', to: ['EUR', 'GBP'] }); expect(moneyIn('who won it all at the top')).toBeNull()
    expect(['1,000', '1.000,50', '1,000.50', '1 000', '0.125', '1,5', '1,000,000'].map(amountOf)).toEqual([1_000, 1_000.5, 1_000.5, 1_000, 0.125, 1.5, 1_000_000])
  })
  it('is worked out by the app, with the day of the rate', async () => {
    w.services['api.frankfurter.dev'] = () => say([{ date: '2026-12-28', base: 'EUR', quote: 'TND', rate: 3.3321 }, { quote: 'XXX', rate: 9 }])
    const k = desk(), out = await k.search('100 euros in Tunisian dinars', 'money', 'c', d); expect(out).toContain('100 EUR = 333.21 TND (Tunisian Dinar)')
    expect(k.given()!.cards).toEqual([{ kind: 'money', money: { n: 1, amount: 100, from: 'EUR', date: '2026-12-28', to: [{ code: 'TND', name: 'Tunisian Dinar', rate: 3.3321, amount: 333.21 }] } }])
  })
})

describe('countries and places in a question', () => {
  it('are known in several languages, and old codes give the new country', () => { expect(countriesIn('jazz radio from France')).toEqual({ codes: ['FR'], rest: 'jazz radio from' }); expect(countriesIn('Bevölkerung von Österreich und Tunisie').codes).toEqual(['AT', 'TN']); expect(countriesIn('Myanmar and the UK').codes).toEqual(['MM', 'GB']); expect(countriesIn('good soup').codes).toEqual([]) })
  it('mean one thing or a choice', () => {
    const s = (name: string, address: string, what = 'museum'): Spot => ({ osm: 'node/1', name, address, what, lat: 1, lon: 1, zoom: 17 })
    expect(severalIn('Musée d’Orsay, Paris', [s('Musée d\'Orsay', 'Rue X, 75007 Paris, France'), s('Musée d\'Orsay', 'Paris, France', 'station')])).toBe(false)
    expect(severalIn('museum, Strasbourg', [s('Musée historique', 'Strasbourg, France'), s('Aubette', 'Strasbourg, France')])).toBe(true); expect(severalIn('Costa Lyon', [1, 2, 3].map((n) => s('Costa', `Rue ${n}, Lyon, France`, 'cafe')))).toBe(true); expect(severalIn('x', [])).toBe(false)
  })
})

describe('videos', () => {
  const good = 'aqz-KE-bpKQ', gone = 'aaaaaaaaaaa'
  it('come from YouTube only, and only those that are still there', async () => {
    await w.web.set({ service: 'you', on: true })
    w.services['api.you.com'] = () => ({ text: you([`https://www.youtube.com/watch?v=${good}&t=4`, `https://youtu.be/${gone}`, 'https://youtube.com.evil.test/watch?v=aqz-KE-bpKX', 'https://www.youtube.com/@channel'].map((url) => ({ title: 'x', url, snippets: ['x'] }))) })
    w.services['www.youtube.com'] = (u) => (u.searchParams.get('url')!.endsWith(good) ? say({ title: 'Big Buck Bunny', author_name: 'Blender', html: '<iframe src="https://evil.test">' }) : { status: 400, text: 'Bad Request' })
    const k = desk(), out = await k.search('big buck bunny', 'videos', 'c', d), [card] = k.given()!.cards
    expect(card).toMatchObject({ kind: 'videos', videos: [{ n: 1, id: good, title: 'Big Buck Bunny', channel: 'Blender' }] }); expect(JSON.stringify(card)).not.toContain('evil'); expect(out).toContain('can\'t see or hear them')
    expect(out).toContain(`https://www.youtube.com/watch?v=${good}`)
    expect(w.asked.filter((a) => a.url.includes('oembed'))).toHaveLength(2); expect(w.web.status().services.find((s) => s.id === 'youtube')!.state).toBe('ready')
  })
  it('need a search of the whole web, and nothing goes to YouTube without one', async () => {
    w.services['en.wikipedia.org'] = () => say({ query: { pages: [] } }); const k = desk(), out = await k.search('big buck bunny', 'videos', 'c', d)
    expect(out).toContain('connect a search for the whole web'); expect(w.asked.some((a) => a.url.includes('youtube'))).toBe(false)
  })
  it.each(['https://www.youtube.com/watch?v=short', 'https://evil.test/watch?v=aqz-KE-bpKQ', 'javascript:aqz-KE-bpKQ', 'https://www.youtube.com/embed/..%2Fevilevil', ''])('no id is read from %s', (a) => { expect(videoIn(a)).toBeNull() })
})
