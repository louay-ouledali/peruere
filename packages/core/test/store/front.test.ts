import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { InstalledModel, ModelNews, ShopCard, ShopFront } from '@app/shared'
import { catalog } from '../../src/store/catalog.ts'
import { freshNews } from '../../src/store/fresh.ts'
import { exchange, Front, isNewer, lineOf, type FrontOptions } from '../../src/store/front.ts'
import { bareName, belongs, cardsOf, changedOf, clashOf, goodAt, sizeOf, type Upload } from '../../src/store/good.ts'
import { hopeless, lineNow, numbersOf, roughly, runsWell } from '../../src/store/numbers.ts'
import { openShop, plainWords } from '../../src/store/shop.ts'
import { suggest } from '../../src/tuning/tuner.ts'
import { LAPTOP } from '../tuning/samples.ts'
import { offers } from '../../src/tuning/offers.ts'
import { hub, SHA } from './hub.ts'
import { makeModel } from './make-gguf.ts'

/** What Hugging Face answered on 28 December 2026, shortened. */
const KEPT = JSON.parse(readFileSync(path.join(import.meta.dirname, 'answers', 'trending.json'), 'utf8')) as object[], NOW = Date.parse('2026-12-28T12:00:00Z')
let h: Awaited<ReturnType<typeof hub>>, base: string, now: number, pushed: ShopFront[], models: InstalledModel[], answer: (u: URL) => unknown
const lists = (): URL[] => h.seen.filter((s) => s.path.startsWith('/api/models?')).map((s) => new URL(s.path, h.origin))
beforeEach(async () => {
  h = await hub(); base = mkdtempSync(path.join(tmpdir(), 'front-')); now = NOW; pushed = []; models = []; answer = () => KEPT
  const get = h.special.get.bind(h.special); h.special.get = (p) => (p.startsWith('/api/models?') ? h.json(answer(new URL(p, h.origin))) : get(p))
})
afterEach(async () => { await h.close(); rmSync(base, { recursive: true, force: true }) })
const shop = () => openShop({ catalog, isInstalled: () => false, ...h.parts })
const front = (more: Partial<FrontOptions> = {}): Front => { const s = shop(); return new Front({ file: path.join(base, 'front.json'), shop: s, catalog, models: () => models, hardware: async () => LAPTOP, suggest: (hw) => suggest(catalog(), hw, 'balanced'), look: async (r) => ({ ...await s.look(r), options: [], best: null }), tested: () => [], line: () => null, onChange: (f) => { pushed.push(f) }, now: () => now, ...more }) }
const uploads = async (): Promise<Upload[]> => (await shop().list({ text: '', sort: 'trendingScore' })).uploads
const upload = (repo: string, more: Partial<Upload> = {}): Upload => ({ repo, by: repo.split('/')[0]!, name: repo.split('/')[1]!, known: false, downloads: 1, likes: 0, updatedAt: null, license: { name: 'MIT', url: '', commercialUse: true }, gated: false, url: '', createdAt: '2026-12-20T00:00:00.000Z', base: null, relation: null, tags: [], task: null, arch: 'qwen35', total: null, contextMax: null, tools: false, languages: [], ...more })

describe('what counts as good', () => {
  it('makes one card for each model out of the real list, and keeps the popular copies out of the rows', async () => {
    const cards = cardsOf(await uploads()), of = (k: string): ShopCard => cards.find((c) => c.key === k)!
    expect(new Set(cards.map((c) => c.key)).size).toBe(cards.length); expect(cards.filter(belongs).map((c) => c.repo).sort()).toEqual(['meta-models/Muse-Glimmer-1.5-30B-GGUF', 'unsloth/DeepSeek-V4.1-Flash-1214-GGUF', 'unsloth/Qwen4-35B-A3B-GGUF'])
    expect(of('muse-glimmer-1.5-30b')).toMatchObject({ name: 'Muse Glimmer 1.5 30B', maker: 'Meta', freedom: 'free', starts: true }); expect(of('muse-glimmer-1.5-30b').places).toBeGreaterThan(3)
    expect(cards.find((c) => c.repo.startsWith('pengsonal/'))).toMatchObject({ clash: 'The name says DeepSeek, but the file is a Qwen model.' }); expect(cards.some((c) => c.arch === 'strata-ple')).toBe(false)
    expect(cards.filter((c) => /uncensored|abliterated|heretic/i.test(c.repo)).every((c) => c.changed === 'uncensored')).toBe(true); expect(of('nemochonk-nano-95b-a7b-preview').freedom).toBe('conditions')
  })
  it('tells what was done to a model', () => {
    const c = (repo: string, more: Partial<Upload> = {}): unknown => changedOf(upload(repo, more))
    expect(c('a/X-Heretic')).toBe('uncensored'); expect(c('a/X', { relation: 'merge' })).toBe('merged'); expect(c('a/Emerge-7B')).toBeNull(); expect(c('a/X-Distilled', { base: 'Qwen/X', relation: 'finetune' })).toBe('distilled'); expect(c('a/X', { base: 'Qwen/X', relation: 'finetune' })).toBe('trained further')
    expect(c('unsloth/DeepSeek-R1-Distill-Qwen-7B-GGUF', { base: 'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B', relation: 'quantized' })).toBeNull()
  })
  it('names a family that is not true, and stays calm when one of two is', () => {
    expect(clashOf('DeepSeek-V4-All-Devices', 'qwen35')).toContain('DeepSeek'); expect(clashOf('Llama-5', 'gpt2')).toContain('another family'); for (const [n, a] of [['DeepSeek-R1-Distill-Qwen-7B', 'qwen2'], ['Mistral-7B', 'llama'], ['Phi-4', 'llama'], ['Something', 'qwen35'], ['Qwen4', null]] as const) expect(clashOf(n, a)).toBeNull()
  })
  it('takes the size from the name when the counted file was only a helper', () => { expect(sizeOf('Qwen4-35B-A3B', 26_817_024)).toBe(35); expect(sizeOf('gemma-4-E4B-it', null)).toBe(4); expect(sizeOf('Muse-30B', 27_854_794_240)).toBe(27.9); expect(sizeOf('X', 196_613_849_600)).toBe(196.6); expect(sizeOf('loyal-6gb', null)).toBeNull(); expect(sizeOf('tiny-270M', null)).toBe(0.27) })
  it('knows a model under the names of its packings, and says its name like a person', () => {
    const [card, ...more] = cardsOf([upload('google/gemma-4-12B-it-qat-q4_0-gguf', { base: 'google/gemma-4-12B-it-qat-q4_0-unquantized', relation: 'quantized' }), upload('unsloth/gemma-4-12B-it-GGUF', { base: 'google/gemma-4-12B-it', relation: 'quantized' })]); expect(more).toEqual([]); expect(card).toMatchObject({ name: 'Gemma 4 12B', maker: 'Google', places: 2 })
    expect(cardsOf([upload('openai/gpt-oss-20b-GGUF')])[0]!.name).toBe('GPT-OSS 20b')
  })
  it('offers none that only translates or reads letters as one to talk to', () => { expect(cardsOf([upload('tencent/Hy-MT2-7B-GGUF'), upload('zai-org/GLM-OCR-GGUF'), upload('Qwen/Qwen4-4B-GGUF')]).filter(belongs).map((c) => c.repo)).toEqual(['Qwen/Qwen4-4B-GGUF']) })
  it('strips only what says how it was packed', () => { expect(bareName('Muse-Glimmer-1.5-30B-GSQ-RCO-GGUF')).toBe('Muse-Glimmer-1.5-30B'); expect(bareName('X-Q4_K_M-GGUF')).toBe('X'); expect(bareName('Qwen3.8-27B')).toBe('Qwen3.8-27B') })
  it('says what it is good at', () => { expect(goodAt({ name: 'Devstral 3', tags: [], task: null, tools: true }, 24)).toEqual(['code', 'tools']); expect(goodAt({ name: 'X', tags: [], task: 'image-text-to-text', tools: false }, 2)).toEqual(['talk', 'pictures', 'small']) })
})
describe('the numbers', () => {
  it('never promise what is not known', () => {
    expect(numbersOf(5e9, null, null)).toEqual({ bytes: 5e9, downloadS: null, runs: 'unknown', write: null, firstWordS: null, card: null, ram: null, from: 'estimated' }); expect(numbersOf(5e9, null, 1e7).downloadS).toBe(500)
    const s = suggest(catalog(), LAPTOP, 'balanced')[0]!, n = numbersOf(1, s.fit, null); expect(n.write).toBe(s.fit.speed.write); expect(n.card! + n.ram!).toBeGreaterThan(0)
    expect(roughly({ paramsB: null, starts: true }, LAPTOP, null)).toBeNull(); expect(roughly({ paramsB: 4, starts: null }, LAPTOP, null)!.runs).toBe('unknown'); const small = roughly({ paramsB: 2, starts: true }, LAPTOP, null)!; expect(small).toMatchObject({ runs: 'card', write: null, from: 'rough' }); expect(runsWell(small)).toBe(true); expect(roughly({ paramsB: 700, starts: true }, LAPTOP, null)!.runs).toBe('none')
  })
  it('learn the speed of the line, and forget no speed over a short stop', () => { expect(lineNow(null, 1e6)).toBe(1e6); expect(lineNow(1e6, 2e6)).toBe(1.2e6); expect(lineNow(1e6, 0)).toBe(1e6) })
})

describe('the first page', () => {
  it('is there at once, asks behind it, and at most every 15 minutes', async () => {
    const f = front(), first = await f.open(); expect(first).toMatchObject({ at: null, looking: true }); expect(first.rows.map((r) => r.id)).toEqual(['fits'])
    await f.settled(); expect(pushed.map((p) => p.looking)).toEqual([true, false]); expect(pushed[0]!.rows.map((r) => r.id)).toEqual(['fits', 'new', 'used']); expect(pushed[0]!.rows[2]!.cards[0]).toMatchObject({ repo: 'unsloth/Qwen4-35B-A3B-GGUF', why: expect.stringContaining('times in a month') as string }); expect(lists()).toHaveLength(2)
    now += 14 * 60_000; expect((await f.open()).looking).toBe(false); expect((await f.open(true)).looking).toBe(true); await f.settled(); expect((await f.open(true)).looking).toBe(false); now += 16 * 60_000; expect((await f.open()).looking).toBe(true); await f.settled()
  })
  it('counts its own suggestions like all others, and leaves out what is far too large here', async () => {
    const f = front(); await f.open(); await f.settled(); const { rows } = await f.open(), all = rows.flatMap((r) => r.cards)
    expect(all.filter((c) => c.why?.startsWith('Fetched 0 '))).toEqual([]); expect(all.some((c) => /DeepSeek-V4/i.test(c.repo))).toBe(false); for (const r of rows) expect(new Set(r.cards.map((c) => c.key)).size).toBe(r.cards.length)
    expect(hopeless({ paramsB: 56, starts: true }, LAPTOP)).toBe(false); expect(hopeless({ paramsB: 750, starts: true }, LAPTOP)).toBe(true); expect(hopeless({ paramsB: null, starts: true }, LAPTOP)).toBe(false)
  })
  it('looks once at one that is only a little too large by the rough count', async () => {
    const looked: string[] = [], s = shop(), f = front({ look: async (r) => { looked.push(r); return { ...await s.look(r), options: [], best: null } } }); await f.open(); await f.settled(); expect(looked.length).toBeGreaterThan(0); expect(looked.length).toBeLessThanOrEqual(2)
  })
  it('keeps the old list without a connection, and says so in one sentence', async () => {
    const f = front(); await f.open(); await f.settled(); now += 3_600_000; answer = () => 'no list'; const later = front(), old = await later.open(); expect(old.at).toBe(new Date(NOW).toISOString()); expect(old.rows).toHaveLength(3); await later.settled()
    expect(pushed.at(-1)!.problem).toContain('list from the last time'); expect(pushed.at(-1)!.rows).toHaveLength(3); expect(pushed.at(-1)!.at).toBe(old.at)
  })
  it('lets the cards that stay keep their place', () => { expect(exchange(['a', 'b', 'c'], ['c', 'd', 'a'])).toEqual(['a', 'd', 'c']); expect(exchange(['a', 'b'], ['b'])).toEqual(['b']); expect(exchange([], ['x', 'y'])).toEqual(['x', 'y']) })
  it('finds a newer one of the same line, and exchanges nothing', async () => {
    models = [{ id: 'mine', specId: null, name: 'Muse Glimmer 1.0 30B', files: [], bytes: 1, facts: {} as InstalledModel['facts'], downloaded: true, addedAt: '' }]; const f = front(); await f.open(); await f.settled()
    expect(pushed[0]!.newer).toEqual([expect.objectContaining({ modelId: 'mine', what: 'model', card: expect.objectContaining({ key: 'muse-glimmer-1.5-30b', why: 'Newer than your Muse Glimmer 1.0 30B' }) as object })]); models = []; expect((await f.open()).newer).toEqual([])
  })
  it('tells about a newer one once a day, only with a free licence and only what runs here', async () => {
    models = [{ id: 'mine', specId: null, name: 'Muse Glimmer 1.0 30B', files: [], bytes: 1, facts: {} as InstalledModel['facts'], downloaded: true, addedAt: '' }]; const f = front(), got = await f.daily()
    const card = got.newer[0]!.card, asked = lists().length
    now += 3 * 3_600_000; await f.daily(); expect(lists().length).toBe(asked)
    now += 24 * 3_600_000; await f.daily(); expect(lists().length).toBeGreaterThan(asked)
    const one = (license: string, runs: 'card' | 'none'): ModelNews[] => freshNews({ newer: [{ modelId: 'mine', name: 'Muse Glimmer 1.0 30B', what: 'model', card: { ...card, gated: false, installed: false, license: { name: license, url: '', commercialUse: true }, numbers: { ...card.numbers!, runs } } }] }, models)
    expect(one('apache-2.0', 'card')).toEqual([expect.objectContaining({ id: card.key, repo: card.repo, says: expect.stringMatching(/^Newer than your Muse Glimmer 1\.0 30B, [\d.]+ GB to download\..*graphics card\.$/) as string })])
    expect(one('llama3', 'card')).toEqual([]); expect(one('apache-2.0', 'none')).toEqual([])
  })
  it('knows a line of names', () => {
    const n = (a: string, b: string): boolean => isNewer(lineOf(a)!, lineOf(b)!); expect(n('Qwen3.8 27B', 'Qwen4-35B-A3B')).toBe(true); expect(n('Qwen4 35B', 'Qwen3.8 27B')).toBe(false); expect(n('Qwen3.10 27B', 'Qwen3.9 27B')).toBe(false); expect(n('Qwen3.8 4B', 'Qwen4 35B')).toBe(false); expect(n('Qwen3 Coder 30B', 'Qwen4 35B')).toBe(false); expect(n('gemma-3-12b-it', 'gemma-4-12B-it-GGUF')).toBe(true); expect(lineOf('gpt-oss-20b')).toBeNull()
  })
})

describe('the search', () => {
  it('leaves changed copies out until they are wanted, and then names them', async () => {
    const f = front(), plain = await f.find('qwen'), all = await f.find('qwen', { changed: true }); expect(plain.cards.some((c) => c.changed)).toBe(false); expect(all.cards.filter((c) => c.changed === 'uncensored').length).toBeGreaterThan(3); expect(plain.cards[0]!.trusted).toBe(true)
    expect(lists()[0]!.searchParams.get('search')).toBe('qwen'); expect(lists()[0]!.searchParams.get('filter')).toBe('gguf')
  })
  it('sorts out here what Hugging Face can\'t', async () => {
    const f = front(), cards = async (x: Parameters<Front['find']>[1]): Promise<ShopCard[]> => (await f.find('', x)).cards
    expect((await cards({ free: true })).every((c) => c.freedom === 'free')).toBe(true); expect((await cards({ maker: 'Meta' })).map((c) => c.maker)).toContain('Meta'); expect((await cards({ days: 10 })).every((c) => Date.parse(c.createdAt!) >= NOW - 10 * 86_400_000)).toBe(true); expect((await cards({ most: 10e9 })).every((c) => c.numbers!.bytes <= 10e9)).toBe(true); expect((await cards({ card: true })).every((c) => c.numbers!.runs === 'card')).toBe(true)
    const small = (await cards({ order: 'small' })).map((c) => c.numbers?.bytes ?? Number.MAX_SAFE_INTEGER); expect(small).toEqual([...small].sort((a, b) => a - b))
  })
  it('asks for a few pages at most, and hands on only the mark of the next one', async () => {
    const get = h.special.get.bind(h.special); h.special.get = (p) => (p.startsWith('/api/models?') ? h.json([], 200, { link: '<https://evil.test/api/models?cursor=abc>; rel="next"' }) : get(p))
    expect(await front().find('x')).toEqual({ cards: [], next: 'abc' }); expect(lists()).toHaveLength(2); expect(lists()[1]!.searchParams.get('cursor')).toBe('abc'); expect(h.seen.every((s) => !s.path.includes('evil'))).toBe(true)
  })
  it('stops asking when the source reports a rate limit', async () => {
    const get = h.special.get.bind(h.special)
    h.special.get = (request) => request.startsWith('/api/models?') ? h.json([], 429, { 'retry-after': '60' }) : get(request)
    await expect(front().find('x')).rejects.toThrow('asks for a break')
    expect(lists()).toHaveLength(1)
  })
})
it('the page of a model has numbers for each size and the words of the maker, also when these don\'t come', async () => {
  const data = makeModel('qwen35', 1, { 'attention.head_count': 2, embedding_length: 8 }, () => ({ 'attn_q.weight': [8, 8], 'attn_k.weight': [8, 8], 'attn_v.weight': [8, 8] })), read = `/unsloth/M-7B-GGUF/raw/${SHA}/README.md`
  h.repo('unsloth/M-7B-GGUF', { 'M-7B-Q4_0.gguf': data }, { gguf: { architecture: 'qwen35' } }); h.special.set(read, (_, r) => { r.end('# M\n<b>Good</b> at talking') })
  const s = shop(), f = front({ shop: s, look: async (r) => offers(await s.look(r), LAPTOP, 'balanced'), line: () => 1e6 }), p = await f.page('unsloth/M-7B-GGUF')
  expect(p.words).toBe('M\nGood at talking'); expect(p.card).toMatchObject({ starts: true, freedom: 'free', trusted: true }); expect(Object.keys(p.numbers)).toEqual(p.options.map((o) => o.id)); expect(p.numbers['M-7B-Q4_0']).toMatchObject({ bytes: data.length, downloadS: 1 }); expect(p.parts).toEqual({ draft: false, eyes: false })
  h.special.set(read, (_, r) => { r.writeHead(500).end() }); expect((await f.page('unsloth/M-7B-GGUF')).words).toBe('')
})
it('the words of a maker are only text', () => {
  const t = plainWords('---\nlicense: mit\n---\n# Hello\n<script>alert(1)</script><img src=x onerror=y>![p](https://evil.test/a.png) See [this](https://evil.test) or https://evil.test/b\n<div onclick="x">**Good** at code</div>\n<!-- hidden')
  expect(t).toBe('Hello\n See this or\nGood at code'); expect(t).not.toMatch(/evil|<|script/)
})
