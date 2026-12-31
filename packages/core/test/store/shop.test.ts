import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ModelSpec, ShopModel } from '@app/shared'
import { catalog } from '../../src/store/catalog.ts'
import { openShelf } from '../../src/store/index.ts'
import { factsFrom, readHeader } from '../../src/store/gguf.ts'
import { openShop, shopId, type ShopOptions } from '../../src/store/shop.ts'
import { hub, SHA } from './hub.ts'
import { until } from './local-server.ts'
import { makeGguf, makeModel, type Fake } from './make-gguf.ts'

let h: Awaited<ReturnType<typeof hub>>, base: string, open: { close(): Promise<void> }[]
beforeEach(async () => { h = await hub(); base = mkdtempSync(path.join(tmpdir(), 'shop-')); open = [] })
afterEach(async () => { await Promise.all(open.map((s) => s.close())); await h.close(); rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })

/** A model with experts and a vocabulary of about `words` * 24 bytes. `type` 1 stores the experts in half the bytes. */
const model = (o: { words?: number; type?: number; arch?: string; layers?: number; name?: string; more?: Partial<Fake> } = {}): Buffer => {
  const layers = o.layers ?? 3
  return makeModel(o.arch ?? 'qwen3moe', layers, { 'attention.head_count': 2, embedding_length: 8, expert_count: 4 }, () => ({ 'attn_q.weight': [8, 8], 'attn_k.weight': [8, 8], 'attn_v.weight': [8, 8] }), {
    ...o.more, meta: { 'general.name': o.name ?? 'Test', 'tokenizer.ggml.tokens': Array.from({ length: o.words ?? 40_000 }, (_, i) => `word number ${i}`), 'general.file_type': o.type ? 1 : 0, ...o.more?.meta },
    tensors: Array.from({ length: layers }, (_, i) => ({ name: `blk.${i}.ffn_up_exps.weight`, dims: [64, 32, 4], type: o.type ?? 0 })),
  })
}
/** Cuts what a smaller type leaves behind the last tensor, so the file is as long as its list says. */
const exact = async (b: Buffer): Promise<Buffer> => { const head = await readHeader({ name: 'x', size: b.length, read: async (a, n) => b.subarray(a, a + n) }); const last = head.tensors.at(-1)!; return b.subarray(0, b.length - (last.elements * 4 - last.bytes)) }
const factsOf = async (b: Buffer, name: string) => { const { role: _, ...f } = factsFrom([await readHeader({ name, size: b.length, read: async (a, n) => b.subarray(a, a + n) })]); return f }
const vision = makeGguf({ meta: { 'general.architecture': 'clip', 'general.type': 'mmproj' }, tensors: [{ name: 'v.x', dims: [4] }] })
const shop = (more: Partial<ShopOptions> = {}) => openShop({ catalog, isInstalled: () => false, ...h.parts, ...more })

describe('search', () => {
  const asked = (): URL => new URL(h.seen.at(-1)!.path, h.origin)
  const answer = (v: unknown, status = 200, headers = {}): void => { h.special.clear(); const run = h.json(v, status, headers); h.special.get = () => run }
  it('describes what it finds, and says nothing about the person who asks', async () => {
    answer([
      { id: 'unsloth/Qwen3.8-27B-GGUF', downloads: 8276511, likes: 6247, gated: false, lastModified: '2026-11-12T02:15:52.000Z', cardData: { license: 'apache-2.0' }, tags: [] },
      { id: 'someone/New_Model.i1-GGUF', gated: 'auto', tags: ['license:other'], cardData: { license: 'other', license_name: 'house-1.0', license_link: 'LICENSE' } },
      { id: 'a/paint-gguf', pipeline_tag: 'text-to-image' }, { id: '../../etc' }, { id: 'a/..' }, null, 7,
    ])
    const found = await shop().search(' qwen ', 'popular')
    expect(found).toEqual([
      { repo: 'unsloth/Qwen3.8-27B-GGUF', by: 'unsloth', name: 'Qwen3.8 27B', known: true, downloads: 8276511, likes: 6247, updatedAt: '2026-11-12T02:15:52.000Z', license: { name: 'Apache 2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0', commercialUse: true }, gated: false, url: 'https://huggingface.co/unsloth/Qwen3.8-27B-GGUF' },
      { repo: 'someone/New_Model.i1-GGUF', by: 'someone', name: 'New Model', known: false, downloads: 0, likes: 0, updatedAt: null, license: { name: 'house-1.0', url: 'https://huggingface.co/someone/New_Model.i1-GGUF/blob/main/LICENSE', commercialUse: null }, gated: true, url: 'https://huggingface.co/someone/New_Model.i1-GGUF' },
    ] satisfies ShopModel[])
    expect(Object.fromEntries(asked().searchParams)).toMatchObject({ search: 'qwen', filter: 'gguf', sort: 'downloads', direction: '-1' })
    expect(Object.keys(h.seen[0]!.headers).sort()).toEqual(['accept', 'accept-encoding', 'accept-language', 'connection', 'host', 'sec-fetch-mode', 'user-agent'])
    expect(h.seen[0]!.headers['user-agent']).toBe('LocalAssistant/0.1')
  })
  it('keeps a model when unrelated publisher fields have the wrong types', async () => {
    answer([null, 'noise', { id: {} }, { id: 'maker/future-gguf', downloads: {}, likes: [], gated: 42, cardData: { license: ['mit', {}], license_link: [] },
      tags: [false, null], gguf: { architecture: [], context_length: {} }, createdAt: [], siblings: [null, { rfilename: 'weights.gguf' }, { rfilename: {} }] }])
    const listed = await shop().list({ text: '', sort: 'downloads', names: true })
    expect(listed.uploads).toMatchObject([{ repo: 'maker/future-gguf', gated: false, arch: null, files: ['weights.gguf'] }])
    expect(h.seen).toHaveLength(1)
  })
  it('takes no licence for true when the page of the model names two', async () => {
    const of = async (cardData: object, tags: string[] = []) => { answer([{ id: 'a/m', cardData, tags }]); return (await shop().search('m', 'popular'))[0]!.license }
    for (const [card, tags] of [[{ license: 'apache-2.0', license_name: 'house-1.0' }, []], [{ license: ['apache-2.0', 'cc-by-nc-4.0'] }, []], [{ license: 'mit' }, ['license:other']]] as const) {
      const l = await of(card, [...tags])
      expect(l!.name, JSON.stringify(card)).toContain(' and '); expect(l!.commercialUse).toBeNull()
    }
    expect(await of({ license: 'apache-2.0', license_name: 'Apache License 2.0' }, ['license:apache-2.0'])).toMatchObject({ name: 'Apache 2.0' })
  })
  it('takes an empty search, a date and an address from the browser', async () => {
    answer([])
    expect(await shop().search('', 'new')).toEqual([])
    expect([asked().searchParams.has('search'), asked().searchParams.get('sort')]).toEqual([false, 'lastModified'])
    await shop().search('https://huggingface.co/some/Model-GGUF/tree/main?x=1', 'popular')
    expect(asked().searchParams.get('search')).toBe('some/Model-GGUF')
  })
  it('never shows more than thirty', async () => {
    answer(Array.from({ length: 5_000 }, (_, i) => ({ id: `a/m${i}` })))
    expect(await shop().search('m', 'popular')).toHaveLength(30)
  })
  it.each<[string, () => void, RegExp]>([
    ['too many requests', () => answer({}, 429, { ratelimit: '"api";r=0;t=156' }), /asks for a break.*in 3 minutes/],
    ['too many requests, without a time', () => answer({}, 429), /in a few minutes/],
    ['a broken server', () => answer({}, 503), /has a problem right now/],
    ['an answer that is not a list', () => answer({ error: 'x' }), /can't read/],
    ['another host', () => answer({}, 302, { location: 'https://example.com/x' }), /example\.com, which is not an official source/],
    ['circles', () => answer({}, 302, { location: '/again' }), /in circles/],
  ])('says it plainly: %s', async (_, prepare, why) => { prepare(); await expect(shop().search('x', 'popular')).rejects.toThrow(why) })
  it('says when nobody answers, and when it takes too long', async () => {
    await expect(shop({ origin: 'http://127.0.0.1:9', allowed: () => true }).search('x', 'popular')).rejects.toThrow(/can't be reached/)
    h.special.get = () => () => {}
    await expect(shop({ timeoutMs: 80 }).search('x', 'popular')).rejects.toThrow(/takes too long/)
  })
  it('does not swallow an endless answer', async () => {
    h.special.get = () => (_, r) => { r.writeHead(200); const more = (): void => { while (r.write(Buffer.alloc(1e6, 32))); r.once('drain', more) }; more() }
    await expect(shop().search('x', 'popular')).rejects.toThrow(/far too long/)
  })
})

describe('looking at a model', () => {
  it('puts sizes, parts and helpers together, and leaves the rest out', async () => {
    const a = model(), split = [makeGguf({ meta: { 'general.architecture': 'qwen3moe', 'split.no': 0, 'split.count': 2, 'qwen3moe.block_count': 3 }, tensors: [{ name: 'token_embd.weight', dims: [8, 4] }] }), makeGguf({ meta: { 'split.no': 1, 'split.count': 2 }, tensors: [{ name: 'blk.0.ffn_up_exps.weight', dims: [64, 32, 4] }] })]
    h.repo('some/M-GGUF', {
      'M-Q8_0.gguf': a, 'BF16/M-BF16-00001-of-00002.gguf': split[0]!, 'BF16/M-BF16-00002-of-00002.gguf': split[1]!, 'M-Q4_K_M-00001-of-00003.gguf': a,
      'mmproj-F32.gguf': vision, 'mmproj-F16.gguf': vision, 'mmproj-BF16.gguf': vision, 'M-imatrix.gguf': a, 'M-dflash.gguf': a, 'config.json': a,
    })
    const found = await shop().look('some/M-GGUF')
    expect(found).toMatchObject({ repo: 'some/M-GGUF', revision: SHA, pictures: true, known: false })
    const by = Object.fromEntries(found.options.map((o) => [o.id, o]))
    expect(Object.keys(by).sort()).toEqual(['BF16/M-BF16', 'M-Q4_K_M', 'M-Q8_0'])
    expect(by['BF16/M-BF16']).toMatchObject({ quant: 'BF16', bytes: split[0]!.length + split[1]!.length + vision.length, facts: { arch: 'qwen3moe', layers: 3, layout: { expertBytes: 64 * 32 * 4 * 4 } } })
    expect(by['BF16/M-BF16']!.files.map((f) => [f.name, f.role, f.url])).toEqual([
      ['M-BF16-00001-of-00002.gguf', 'weights', `${h.origin}/some/M-GGUF/resolve/${SHA}/BF16/M-BF16-00001-of-00002.gguf`], ['M-BF16-00002-of-00002.gguf', 'weights', expect.any(String)], ['mmproj-F16.gguf', 'vision', expect.any(String)]])
    expect(by['M-Q4_K_M']!.problem).toMatch(/missing/)
    expect(by['M-Q8_0']).not.toHaveProperty('problem')
  })
  it('reads one head whole and only the list of tensors of the others, with the same result', async () => {
    const files = { 'M-F16.gguf': await exact(model({ type: 1 })), 'M-F32.gguf': model() }
    const big = await exact(model({ type: 1, more: { meta: { 'quantize.note': 'x'.repeat(500) } } }))
    h.repo('some/M-GGUF', { ...files, 'M-Q8_0.gguf': big })
    const s = shop()
    const found = await s.look('some/M-GGUF')
    for (const o of found.options) {
      const data = o.id === 'M-Q8_0' ? big : files[`${o.id}.gguf` as keyof typeof files]
      expect(o.problem, o.id).toBeUndefined()
      const { name, ...facts } = await factsOf(data, `${o.id}.gguf`)
      expect(o.facts, o.id).toMatchObject(facts)
      // A name can hold the precision, so it is only told when it was really read.
      expect([name, null]).toContain(o.facts!.name)
    }
    const read = ['M-F16', 'M-F32', 'M-Q8_0'].map((n) => h.asked(n)).sort((a, b) => a - b)
    expect(read[2]).toBeGreaterThan(900_000)
    expect(read[0]! + read[1]!).toBeLessThan(300_000)
    // Opening the effort board and downloading ask again, and nothing is fetched twice.
    const before = h.seen.length
    await s.look('some/M-GGUF')
    await s.look('SOME/m-gguf').catch(() => {})
    expect(h.seen.slice(before).filter((x) => x.range)).toEqual([])
  })
  it('reads a head whole when its list is not where it should be, or is another model', async () => {
    const other = model({ layers: 5, name: 'Other' }), far = model({ more: { meta: { 'quantize.note': 'x'.repeat(200_000) } } })
    h.repo('some/M-GGUF', { 'M-Q2_K.gguf': model(), 'M-Q4_K_M.gguf': other, 'M-Q8_0.gguf': far })
    const { options } = await shop().look('some/M-GGUF')
    expect(options.map((o) => [o.quant, o.facts?.layers, o.problem])).toEqual([['Q2_K', 3, undefined], ['Q8_0', 3, undefined], ['Q4_K_M', 5, undefined]].sort((a, b) => options.findIndex((o) => o.quant === a[0]) - options.findIndex((o) => o.quant === b[0])))
  })
  it('does not read a whole head only to learn that the numbers are of an unknown kind', async () => {
    const old = model()
    const at = old.lastIndexOf('blk.2.ffn_up_exps.weight') + 24 + 4 + 24
    old.writeUInt32LE(31, at)
    h.repo('some/M-GGUF', { 'M-Q2_K.gguf': await exact(model({ type: 1 })), 'M-Q4_0_4_4.gguf': old })
    const { options } = await shop().look('some/M-GGUF')
    expect(options.find((o) => o.id === 'M-Q4_0_4_4')!.problem).toMatch(/doesn't know/)
    expect(h.asked('M-Q4_0_4_4')).toBeLessThan(200_000)
  })
  it('says what is wrong with a file, and leaves the others alone', async () => {
    const good = model({ words: 10 })
    h.repo('some/M-GGUF', {
      'good-Q8_0.gguf': good, 'nosum-Q4_0.gguf': { data: good, sha: null }, 'badsum-Q4_0.gguf': { data: good, sha: 'xyz' }, 'con.gguf': good, 'a:b-Q4_0.gguf': good, 'empty-Q4_0.gguf': { data: good, size: 0 }, 'huge-Q4_0.gguf': { data: good, size: 1e300 }, 'text-Q4_0.gguf': { data: good, size: 'big' },
      'cut-Q4_0.gguf': good.subarray(0, 300), 'words-Q4_0.gguf': Buffer.from('<html>not a model</html>'.repeat(9)), 'speaks-Q4_0.gguf': model({ arch: 'kokoro', words: 10 }), 'unknown-Q4_0.gguf': model({ arch: 'brandnew', words: 10 }),
      'adapter-Q4_0.gguf': model({ words: 10, more: { meta: { 'general.type': 'adapter' } } }), 'other-size-Q4_0.gguf': { data: good, size: good.length + 5e6 },
      'counts-Q4_0.gguf': makeGguf({ keyCount: 2n ** 62n }), 'tensors-Q4_0.gguf': makeGguf({ tensorCount: 60_000, meta: { a: 1 } }), 'long-Q4_0.gguf': makeGguf({ meta: { a: 1 }, keyCount: 2, extra: Buffer.concat([Buffer.from([1, 0, 0, 0, 0, 0, 0, 0, 98, 9, 0, 0, 0, 8, 0, 0, 0]), Buffer.from('ffffffffffffff0f', 'hex')]) }),
    })
    const { options } = await shop().look('some/M-GGUF')
    const why = Object.fromEntries(options.map((o) => [o.id.replace('-Q4_0', ''), o.problem]))
    expect(why['good-Q8_0']).toBeUndefined()
    for (const [id, reason] of Object.entries({ nosum: /no checksum/, badsum: /no checksum/, con: /not safe/, 'a:b': /not safe/, empty: /no checksum/, huge: /no checksum/, text: /no checksum/, cut: /not complete/, words: /not a GGUF/, speaks: /can't talk/, unknown: /can't talk/, adapter: /an addition/, counts: /damaged/, tensors: /damaged/, long: /damaged/ })) expect(why[id], id).toMatch(reason)
  })
  it('stops reading at its limit, whatever the file claims', async () => {
    const endless = makeGguf({ meta: { 'general.architecture': 'llama' }, keyCount: 2, extra: Buffer.concat([Buffer.from([1, 0, 0, 0, 0, 0, 0, 0, 98, 9, 0, 0, 0, 8, 0, 0, 0]), Buffer.from('ffffffffffff0000', 'hex'), Buffer.alloc(3e6)]) })
    h.repo('some/M-GGUF', { 'M-Q4_0.gguf': endless })
    expect((await shop({ budget: 1e6 }).look('some/M-GGUF')).options[0]!.problem).toMatch(/too many different models/)
    expect(h.asked()).toBeLessThan(1e6)
  })
  it('does not ask for the files of a gated model or of one that does something else', async () => {
    h.repo('some/M-GGUF', { 'M-Q4_0.gguf': model() }, { gated: 'manual' })
    h.repo('some/Ears-GGUF', { 'M-Q4_0.gguf': model() }, { pipeline_tag: 'automatic-speech-recognition' })
    expect((await shop().look('some/M-GGUF')).options[0]).toMatchObject({ facts: null, problem: expect.stringMatching(/signing in/) })
    expect((await shop().look('some/Ears-GGUF')).options[0]!.problem).toMatch(/not made for conversations/)
    expect(h.asked()).toBe(0)
  })
  it('keeps a separate draft file only when the engine can start it', async () => {
    const g = model({ arch: 'gemma4', words: 10 }), draft = (arch: string) => makeGguf({ meta: { 'general.architecture': arch }, tensors: [{ name: 'x', dims: [4] }] })
    h.repo('some/A-GGUF', { 'A-Q4_0.gguf': g, 'mtp-A.gguf': draft('gemma4-assistant') })
    h.repo('some/B-GGUF', { 'B-Q4_0.gguf': g, 'mtp-B.gguf': draft('eagle3') })
    expect((await shop().look('some/A-GGUF')).options[0]!.files.map((f) => f.role)).toEqual(['weights', 'draft'])
    expect((await shop().look('some/B-GGUF')).options[0]).toMatchObject({ bytes: g.length, files: [{ role: 'weights' }] })
  })
  it('gives each model of a mixed repo its own helper', async () => {
    h.repo('some/Mix-GGUF', { 'one-Q4_0.gguf': model({ words: 10 }), 'two-Q4_0.gguf': model({ words: 10 }), 'mmproj-two-F16.gguf': vision })
    expect((await shop().look('some/Mix-GGUF')).options.map((o) => [o.id, o.files.length]).sort()).toEqual([['one-Q4_0', 1], ['two-Q4_0', 2]])
  })
  it('survives a very long list and a repo without models', async () => {
    h.repo('some/Many-GGUF', Object.fromEntries(Array.from({ length: 3_000 }, (_, i) => [`m${i}-Q4_0.gguf`, { sha: null }])))
    h.repo('some/None-GGUF', { 'readme.txt': Buffer.from('x') })
    expect((await shop().look('some/Many-GGUF')).options).toHaveLength(80)
    expect((await shop().look('some/None-GGUF')).options).toEqual([])
  })
  it('refuses names that lead elsewhere, and says when a model is gone', async () => {
    for (const bad of ['a', '../b', 'a/../b', 'a/b/c', 'a/b?x', 'a/..', '']) await expect(shop().look(bad)).rejects.toThrow(/not the name of a model/)
    expect(h.seen).toEqual([])
    h.special.set('/api/models/some/gone?blobs=true', h.json({ error: 'Invalid username or password.' }, 401))
    await expect(shop().look('some/gone')).rejects.toThrow(/no longer there/)
  })
  it('does not remember a failure', async () => {
    h.repo('some/M-GGUF', { 'M-Q4_0.gguf': model({ words: 10 }) })
    const file = `/some/M-GGUF/resolve/${SHA}/M-Q4_0.gguf`, works = h.special.get(file)!
    h.special.set(file, h.json({}, 503))
    const s = shop()
    await expect(s.look('some/M-GGUF')).rejects.toThrow(/problem right now/)
    h.special.set(file, works)
    expect((await s.look('some/M-GGUF')).options[0]).not.toHaveProperty('problem')
  })
  it('is not led to another host for a file', async () => {
    h.repo('some/M-GGUF', { 'M-Q4_0.gguf': model({ words: 10 }) })
    h.special.set(`/some/M-GGUF/resolve/${SHA}/M-Q4_0.gguf`, h.json({}, 302, { location: 'http://example.com/m.gguf' }))
    expect((await shop().look('some/M-GGUF')).options[0]!.problem).toMatch(/example\.com, which is not an official source/)
  })
})

describe('downloading', () => {
  const shelf = async (specs = catalog) => { const s = await openShelf(path.join(base, 'app'), { catalog: specs, shop: h.parts, downloads: { allowed: h.allowed, freeSpace: async () => 1e12, retryMs: [5] } }); open.push(s); return s }
  const to = () => path.join(base, 'models')
  const ended = (s: Awaited<ReturnType<typeof shelf>>, id: string) => until(() => ['done', 'failed'].includes(s.downloads().find((d) => d.id === id)?.state ?? ''))
  it('fetches a size into its own folder, reads the real file, and knows it again', async () => {
    const data = model({ words: 100 })
    h.repo('some/M-GGUF', { 'sub/M-Q4_0.gguf': data, 'M-mmproj-f16.gguf': vision })
    const s = await shelf()
    const d = await s.download({ shop: { repo: 'some/M-GGUF', option: 'sub/M-Q4_0' } }, to())
    expect(d).toMatchObject({ id: expect.stringMatching(/^shop-m-q4-0-[0-9a-f]{12}$/), label: 'M Q4_0', kind: 'model' })
    await ended(s, d.id)
    expect(s.downloads()[0]!.error).toBeUndefined()
    const [m] = s.models()
    expect(m).toMatchObject({ id: d.id, specId: null, name: 'M Q4_0', downloaded: true, bytes: data.length + vision.length, facts: await factsOf(data, 'M-Q4_0.gguf') })
    expect(m!.files.map((f) => [path.relative(to(), f.path).replaceAll('\\', '/'), f.role])).toEqual([[`${d.id}/M-Q4_0.gguf`, 'weights'], [`${d.id}/M-mmproj-f16.gguf`, 'vision']])
    expect((await s.shop!.look('some/M-GGUF')).options[0]!.installed).toBe(true)
    await expect(s.download({ shop: { repo: 'some/M-GGUF', option: 'sub/M-Q4_0' } }, to())).rejects.toThrow(/already on this computer/)
    await s.removeModel(d.id, true)
    expect((await s.shop!.look('some/M-GGUF')).options[0]!.installed).toBe(false)
  })
  it('throws away a file that is not the announced one', async () => {
    const data = model({ words: 10 }), swapped = Buffer.from(data)
    swapped[swapped.length - 1] = 1
    h.repo('some/M-GGUF', { 'M-Q4_0.gguf': { data: swapped, sha: h.sum(data) } })
    const s = await shelf()
    const d = await s.download({ shop: { repo: 'some/M-GGUF', option: 'M-Q4_0' } }, to())
    await ended(s, d.id)
    expect(s.downloads()[0]).toMatchObject({ state: 'failed', error: expect.stringMatching(/isn't the official file/) })
    expect(s.models()).toEqual([])
  })
  it('refuses a size with a problem, and one that is not there', async () => {
    h.repo('some/M-GGUF', { 'M-Q4_0.gguf': { data: model({ words: 10 }), sha: null } })
    const s = await shelf()
    await expect(s.download({ shop: { repo: 'some/M-GGUF', option: 'M-Q4_0' } }, to())).rejects.toThrow(/no checksum/)
    await expect(s.download({ shop: { repo: 'some/M-GGUF', option: 'M-Q9' } }, to())).rejects.toThrow(/no longer there/)
    expect(s.downloads()).toEqual([])
  })
  it('uses the entry of the catalogue for the same files', async () => {
    const data = model({ words: 10 })
    h.repo('some/M-GGUF', { 'M-Q4_0.gguf': data, 'M-Q8_0.gguf': model({ words: 11 }) })
    const spec = (): ModelSpec[] => [{ ...catalog()[0]!, id: 'listed', name: 'Listed', source: { repo: 'some/M-GGUF', revision: SHA, url: '' }, files: [{ ...h.add('M-Q4_0.gguf', data), role: 'weights' }] }]
    const s = await shelf(spec)
    const d = await s.download({ shop: { repo: 'some/M-GGUF', option: 'M-Q4_0' } }, to())
    expect(d).toMatchObject({ id: 'listed', label: 'Listed' })
    await ended(s, 'listed')
    expect(s.models()[0]).toMatchObject({ id: 'listed', specId: 'listed' })
    expect((await s.shop!.look('some/M-GGUF')).options.map((o) => [o.id, o.installed]).sort()).toEqual([['M-Q4_0', true], ['M-Q8_0', false]])
  })
  it('makes safe ids that differ', () => {
    const id = (repo: string, option: string): string => shopId(repo, { id: option, files: [] }, [])
    const all = [id('a/b', 'x-Q4'), id('a/c', 'x-Q4'), id('a/b', 'x/Q4'), id('a/b', '..'), id('a/b', '模型'), id('a/b', 'y'.repeat(240))]
    expect(new Set(all).size).toBe(6)
    for (const x of all) expect(x).toMatch(/^shop-([a-z0-9.-]{1,41})?[0-9a-f]{12}$/)
    expect(id('A/B', 'x-Q4')).toBe(id('a/b', 'x-Q4'))
  })
})
