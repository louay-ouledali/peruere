import { mkdtemp, open, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { GgufError, partsOf, readGguf } from '../../src/store/gguf.ts'
import { makeGguf, makeModel, type Fake } from './make-gguf.ts'

let folder = ''
beforeAll(async () => { folder = await mkdtemp(path.join(os.tmpdir(), 'gguf-')) })
afterAll(async () => { await rm(folder, { recursive: true, force: true }) })
const save = async (name: string, data: Buffer) => { const file = path.join(folder, name); await writeFile(file, data); return file }
const read = async (data: Buffer, name = 'model.gguf') => readGguf(await save(name, data))
const attention = (kvHeads = 2, head = 4) => ({ 'attn_k.weight': [8, kvHeads * head], 'attn_q.weight': [8, 8], 'ffn_up.weight': [8, 16] })
const usual = { embedding_length: 8, 'attention.head_count': 2 }

describe('facts of a model file', () => {
  it('reads an ordinary model', async () => {
    const data = makeModel('llama', 3, usual, () => attention(), { meta: { 'general.file_type': 15 } })
    expect(await read(data, 'Test.gguf')).toMatchObject({
      arch: 'llama', role: 'weights', name: 'Test model', quant: 'Q4_K_M', layers: 3, contextMax: 4096, expertCount: 0, hasChatTemplate: true, drafts: false,
      layout: { layers: 3, expertBytes: 0, lookupBytes: 0, denseBytes: data.length }, kvBytesPerToken: 3 * 2 * (4 + 4) * 2, kvFixedBytes: 0,
    })
  })
  it('separates experts and lookup tables, and the three add up to the file', async () => {
    const data = makeModel('qwen3moe', 2, { ...usual, expert_count: 4 }, () => ({ ...attention(), 'ffn_up_exps.weight': [8, 16, 4], 'ffn_gate_inp.weight': [8, 4], 'ffn_up_shexp.weight': [8, 4] }), { tensors: [{ name: 'per_layer_token_embd.weight', dims: [4, 100] }] })
    const facts = await read(data)
    expect(facts.expertCount).toBe(4)
    expect(facts.layout).toMatchObject({ expertBytes: 2 * 8 * 16 * 4 * 4, lookupBytes: 1600 })
    expect(facts.layout!.denseBytes + facts.layout!.expertBytes + facts.layout!.lookupBytes).toBe(data.length)
  })
  it('knows the table that only reads words, and leaves it out when the model also writes with it', async () => {
    const of = async (more: object = {}) => (await read(makeModel('llama', 2, usual, () => attention(), more))).layout!
    // The made-up file always has the table of 8 times 4 words, in 32 bits.
    expect((await of({ tensors: [{ name: 'output.weight', dims: [8, 4] }] })).wordBytes).toBe(128); expect(await of()).not.toHaveProperty('wordBytes')
  })
  it('does not count a built-in draft head as a layer', async () => {
    const facts = await read(makeModel('qwen3', 3, { ...usual, nextn_predict_layers: 1 }, (i) => (i === 2 ? { ...attention(), 'nextn.eh_proj.weight': [8, 8] } : attention())))
    expect(facts).toMatchObject({ layers: 2, drafts: true, role: 'weights', kvBytesPerToken: 2 * 32 })
  })
  it('knows picture and draft files', async () => {
    expect((await read(makeGguf({ meta: { 'general.architecture': 'clip' }, tensors: [{ name: 'v.x', dims: [2] }] }))).role).toBe('vision')
    expect((await read(makeModel('gemma4-assistant', 4, usual, () => ({ 'attn_q.weight': [8, 8] })))).role).toBe('draft')
    const head = makeGguf({ meta: { 'general.architecture': 'qwen4exp', 'qwen4exp.block_count': 41, 'qwen4exp.nextn_predict_layers': 1 }, tensors: [{ name: 'blk.40.nextn.eh_proj.weight', dims: [4, 4] }] })
    expect((await read(head)).role).toBe('draft')
  })
  it.each([['Qwen4-35B-A3B-UD-IQ4_XS.gguf', 'UD-IQ4_XS'], ['model.Q8_0.gguf', 'Q8_0'], ['gpt-oss-20b-mxfp4.gguf', 'MXFP4'], ['x-BF16.gguf', 'BF16'], ['Qwen3-4B.gguf', null]])('takes the precision from the name %s', async (name, quant) => {
    expect((await read(makeModel('llama', 1, usual, () => attention()), name)).quant).toBe(quant)
  })
})

describe('memory of a conversation', () => {
  const window = { ...usual, 'attention.sliding_window': 512 }
  const cells = 2560 // 512 and one batch of 2048
  it('keeps only the window for the layers that slide', async () => {
    const listed = await read(makeModel('gemma4', 3, { ...window, 'attention.sliding_window_pattern': [1, 1, 0], 'attention.key_length': 8, 'attention.value_length': 8, 'attention.key_length_swa': 4, 'attention.value_length_swa': 4 }, (i) => attention(2, i === 2 ? 8 : 4)))
    expect(listed).toMatchObject({ kvBytesPerToken: 2 * 16 * 2, kvFixedBytes: 2 * 2 * 8 * 2 * cells })
    const byRule = await read(makeModel('gpt-oss', 4, window, () => attention()))
    expect(byRule).toMatchObject({ kvBytesPerToken: 2 * 32, kvFixedBytes: 2 * 32 * cells })
  })
  it('counts nothing for layers that share the memory of others', async () => {
    expect(await read(makeModel('gemma4', 4, { ...usual, 'attention.shared_kv_layers': 2 }, (i) => (i < 2 ? attention() : { 'attn_q.weight': [8, 8] })))).toMatchObject({ kvBytesPerToken: 2 * 32, kvFixedBytes: 0 })
  })
  it('knows a hybrid: a fixed state for one kind of layer, a growing one for the other', async () => {
    const facts = await read(makeModel('qwen35', 4, { ...usual, 'ssm.state_size': 4, 'ssm.inner_size': 16, 'ssm.conv_kernel': 4, 'ssm.group_count': 2 }, (i) => (i === 3 ? attention() : { 'ssm_a': [4], 'attn_qkv.weight': [8, 32] })))
    expect(facts).toMatchObject({ kvBytesPerToken: 32, kvFixedBytes: 3 * (3 * (16 + 16) + 64) * 4 })
  })
  it('takes the number of heads of each layer', async () => {
    expect(await read(makeModel('llama', 2, { ...usual, 'attention.head_count_kv': [2, 1] }, (i) => attention(2 - i)))).toMatchObject({ kvBytesPerToken: 32 + 16 })
  })
  it('gives layers that run several times a memory for each time', async () => {
    const once = await read(makeModel('llama', 2, usual, () => attention())), twice = await read(makeModel('llama', 2, { ...usual, num_loops: 2 }, () => attention()))
    expect(twice.kvBytesPerToken).toBe(once.kvBytesPerToken! * 2)
  })
  it('ignores a window the engine ignores', async () => {
    expect(await read(makeModel('phi3', 1, window, () => ({ 'attn_qkv.weight': [8, 24] })))).toMatchObject({ kvBytesPerToken: 32, kvFixedBytes: 0 })
  })
  it.each<[string, Buffer]>([
    ['an unknown window rule', makeModel('brandnew', 1, window, () => attention())],
    ['a description that contradicts the tensors', makeModel('llama', 1, { ...usual, 'attention.head_count_kv': 1 }, () => attention())],
    ['an unknown kind of memory', makeModel('deepseek4', 1, { ...usual, 'attention.compress_ratios': [4] }, () => attention())],
    ['layers that run several times', makeModel('inkling2_loop', 1, { ...usual, 'loop.count': 3 }, () => attention())],
    ['another kind of state', makeModel('rwkv7', 1, usual, () => ({ 'time_mix_key.weight': [8, 8] }))],
    ['missing layers', makeModel('llama', 2, usual, (i): Record<string, number[]> => (i ? {} : attention()))],
    ['missing settings', makeModel('llama', 1, {}, () => attention())],
    ['a list that is too short', makeModel('gemma4', 3, { ...window, 'attention.sliding_window_pattern': [1] }, () => attention())],
  ])('says nothing about %s', async (_, data) => {
    expect(await read(data)).toMatchObject({ kvBytesPerToken: null, kvFixedBytes: null })
  })
})

describe('split models', () => {
  const part = (no: number, count = 2, more: Fake = {}) => makeGguf({ ...more, meta: { ...more.meta, 'split.no': no, 'split.count': count }, tensors: [{ name: no ? 'per_layer_token_embd.weight' : 'token_embd.weight', dims: [8, 4] }] })
  it('reads all parts, whichever one is given', async () => {
    const one = part(0, 2, { meta: { 'general.architecture': 'llama', 'llama.block_count': 1 } })
    await save('m-00001-of-00002.gguf', one)
    const facts = await readGguf(await save('m-00002-of-00002.gguf', part(1)))
    expect(facts.parts).toHaveLength(2)
    expect(facts.layout).toMatchObject({ lookupBytes: 128, denseBytes: one.length + facts.parts[1]!.bytes - 128 })
  })
  it('names the part that is missing, swapped or renamed', async () => {
    await expect(readGguf(await save('a-00001-of-00002.gguf', part(0)))).rejects.toThrow('a-00002-of-00002.gguf is missing')
    await save('b-00001-of-00002.gguf', part(1))
    await expect(readGguf(await save('b-00002-of-00002.gguf', part(0)))).rejects.toThrow('is not part 1')
    await expect(readGguf(await save('renamed.gguf', part(0)))).rejects.toThrow('original names')
  })
  it('does not believe an absurd number of parts', () => {
    expect(partsOf('x-00001-of-99999.gguf')).toEqual(['x-00001-of-99999.gguf'])
    expect(partsOf('x-00001-of-00000.gguf')).toHaveLength(1)
  })
})

describe('damaged and hostile files', () => {
  const good = makeModel('llama', 2, usual, () => attention())
  it('refuses a file cut off at any place, with a plain sentence', async () => {
    for (let length = 0; length < good.length; length += 7) await expect(read(good.subarray(0, length)), `cut at ${length}`).rejects.toBeInstanceOf(GgufError)
  })
  it('survives a flipped byte anywhere in the description', async () => {
    for (let at = 0; at < 700; at += 3) {
      const bad = Buffer.from(good)
      bad[at] = bad[at]! ^ 0xff
      await read(bad).catch((e: unknown) => { expect(e, `byte ${at}`).toBeInstanceOf(GgufError) })
    }
  })
  const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
  const u64 = (n: bigint) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(n); return b }
  const key = Buffer.concat([u64(1n), Buffer.from('k')])
  it.each<[string, Buffer]>([
    ['another file type', Buffer.from('PK\x03\x04 this is a zip file, not a model at all')],
    ['an old version', makeGguf({ version: 1 })],
    ['the other byte order', makeGguf({ version: 0x03000000 })],
    ['2^64 - 1 tensors', makeGguf({ tensorCount: 2n ** 64n - 1n })],
    ['a billion settings', makeGguf({ keyCount: 1_000_000_000 })],
    ['a setting name of 2^60 letters', makeGguf({ keyCount: 1, extra: u64(2n ** 60n) })],
    ['a text of 2^40 letters', makeGguf({ keyCount: 1, extra: Buffer.concat([key, u32(8), u64(2n ** 40n)]) })],
    ['a list of 2^52 numbers', makeGguf({ keyCount: 1, extra: Buffer.concat([key, u32(9), u32(10), u64(2n ** 52n)]) })],
    ['a list of 2^50 texts', makeGguf({ keyCount: 1, extra: Buffer.concat([key, u32(9), u32(8), u64(2n ** 50n), Buffer.alloc(4096)]) })],
    ['lists inside lists', makeGguf({ keyCount: 1, extra: Buffer.concat([key, u32(9), u32(9), u64(5n), Buffer.alloc(64)]) })],
    ['an unknown kind of value', makeGguf({ keyCount: 1, extra: Buffer.concat([key, u32(77), Buffer.alloc(64)]) })],
    ['an unknown kind of tensor', makeGguf({ tensors: [{ name: 'x', dims: [4], type: 99 }] })],
    ['sizes that overflow', makeGguf({ tensors: [{ name: 'x', dims: [2 ** 40, 2 ** 40] }], noData: true })],
    ['a tensor far outside the file', makeGguf({ tensors: [{ name: 'x', dims: [4], offset: 2n ** 45n }] })],
    ['weights that are missing', makeGguf({ tensors: [{ name: 'x', dims: [1000] }], noData: true })],
  ])('refuses %s', async (_, data) => { await expect(read(data)).rejects.toBeInstanceOf(GgufError) })
  it('stops at a description that never ends, without loading it', async () => {
    const file = await save('long.gguf', makeGguf({ keyCount: 1, extra: Buffer.concat([key, u32(9), u32(8), u64(2n ** 40n)]) }))
    const handle = await open(file, 'r+')
    await handle.truncate(400 * 1024 ** 2)
    await handle.close()
    await expect(readGguf(file)).rejects.toThrow('far too long')
  }, 60_000)
  it('says so when there is no file, or a folder', async () => {
    await expect(readGguf(path.join(folder, 'nothing.gguf'))).rejects.toThrow('was not found')
    await expect(readGguf(folder)).rejects.toBeInstanceOf(GgufError)
  })
})

// Set APP_TEST_MODELS to a folder with these three models to check the reader against sizes the engine itself reported.
const models = process.env.APP_TEST_MODELS
describe.skipIf(!models)('real files', () => {
  it.each([
    ['qwen3.5-4b/Qwen3.5-4B-UD-Q4_K_XL.gguf', { layers: 32, kvBytesPerToken: 3072 * 1024 ** 2 / 98304, kvFixedBytes: 50.25 * 1024 ** 2 }],
    ['gemma4-12b/gemma-4-12B-it-qat-UD-Q4_K_XL.gguf', { layers: 48, kvBytesPerToken: 1536 * 1024 ** 2 / 98304, kvFixedBytes: 960 * 1024 ** 2 }],
    ['qwen4-35b/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf', { layers: 40, kvBytesPerToken: 800 * 1024 ** 2 / 32768, drafts: true, paramsB: 56.377 }],
  ])('%s', async (file, facts) => { expect(await readGguf(path.join(models!, file))).toMatchObject(facts) })
})
