import { open, stat } from 'node:fs/promises'
import path from 'node:path'
import type { DraftKind, FileRole, GgufFacts } from '@app/shared'
import { contextMemory } from './gguf-context.ts'
import { familyName } from './kinds.ts'

/** A file that can't be used, with a sentence the user can read. */
export class GgufError extends Error { override name = 'GgufError' }
class UnknownType extends GgufError {}

/** Where the bytes come from: a file on the disk, or a few ranges of a file on a server. */
export interface Source { name: string; size: number; /** Read at least this much in one go. */ chunk?: number; read(offset: number, length: number): Promise<Buffer> }

export type Value = string | number | boolean | number[]
export interface Tensor { name: string; dims: number[]; bytes: number; elements: number }
export interface Header { name: string; size: number; meta: Map<string, Value>; tensors: Tensor[]; /** Where the list of tensors begins and ends. */ listAt: [start: number, end: number] }
export interface Limits { header: number; tensors: number }

/** The contract's facts, plus what the catalogue and the library need on top. */
export interface GgufDetails extends GgufFacts {
  role: FileRole
  /** Only for a draft file: how the engine has to use it. */
  draftKind?: DraftKind
  /** Context memory that doesn't grow with the length: sliding windows and the state of hybrid models. null when unsure. */
  kvFixedBytes: number | null
  /** Every file of a split model, in order. */
  parts: { path: string; bytes: number }[]
}

// No real file comes near these. They stop a damaged or hostile file from eating the memory.
const MAX = { header: 96 * 1024 ** 2, keys: 65_536, tensors: 1_000_000, key: 1_024, text: 4 * 1024 ** 2, list: 16_384, parts: 999, layers: 4_096 }
const CHUNK = 1024 ** 2

/** Elements per block and bytes per block, by type number. From ggml of llama.cpp b13689. */
const TYPES: Record<number, readonly [number, number]> = {
  0: [1, 4], 1: [1, 2], 2: [32, 18], 3: [32, 20], 6: [32, 22], 7: [32, 24], 8: [32, 34], 9: [32, 36], 10: [256, 84], 11: [256, 110], 12: [256, 144], 13: [256, 176], 14: [256, 210], 15: [256, 292],
  16: [256, 66], 17: [256, 74], 18: [256, 98], 19: [256, 50], 20: [32, 18], 21: [256, 110], 22: [256, 82], 23: [256, 136], 24: [1, 1], 25: [1, 2], 26: [1, 4], 27: [1, 8], 28: [1, 8], 29: [256, 56],
  30: [1, 2], 34: [256, 54], 35: [256, 66], 39: [32, 17], 40: [64, 36], 41: [128, 18], 42: [64, 18], 43: [1, 1], 143: [128, 28],
}
const FILE_TYPES: Record<number, string> = {
  0: 'F32', 1: 'F16', 2: 'Q4_0', 3: 'Q4_1', 7: 'Q8_0', 8: 'Q5_0', 9: 'Q5_1', 10: 'Q2_K', 11: 'Q3_K_S', 12: 'Q3_K_M', 13: 'Q3_K_L', 14: 'Q4_K_S', 15: 'Q4_K_M', 16: 'Q5_K_S', 17: 'Q5_K_M', 18: 'Q6_K',
  19: 'IQ2_XXS', 20: 'IQ2_XS', 21: 'Q2_K_S', 22: 'IQ3_XS', 23: 'IQ3_XXS', 24: 'IQ1_S', 25: 'IQ4_NL', 26: 'IQ3_S', 27: 'IQ3_M', 28: 'IQ2_S', 29: 'IQ2_M', 30: 'IQ4_XS', 31: 'IQ1_M', 32: 'BF16',
  36: 'TQ1_0', 37: 'TQ2_0', 38: 'MXFP4', 39: 'NVFP4', 40: 'Q1_0', 41: 'Q2_0', 42: 'F8_E4M3', 143: 'PTQ1_0',
}
/** Bytes of a plain value, by type number. 8 is a text and 9 a list. */
const SCALARS: Record<number, number> = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 }

/** Walks forward through a source and keeps one piece of it in memory. */
class Reader {
  private readonly source: Source
  private readonly most: number
  private piece: Buffer = Buffer.alloc(0)
  private start = 0
  at = 0
  constructor(source: Source, most: number, at = 0) { this.source = source; this.most = most; this.at = at }

  private cut(): GgufError { return new GgufError(`${this.source.name} is not complete or is damaged. Download it again.`) }

  skip(length: number): void {
    if (!Number.isSafeInteger(length) || length < 0 || this.at + length > this.source.size) throw this.cut()
    this.at += length
    if (this.at > this.most) throw new GgufError(`${this.source.name} has a description that is far too long. The file is not safe to use.`)
  }

  async take(length: number): Promise<Buffer> {
    const from = this.at
    this.skip(length)
    if (from < this.start || this.at > this.start + this.piece.length) {
      this.start = from
      this.piece = await this.source.read(from, Math.min(Math.max(length, this.source.chunk ?? CHUNK), this.source.size - from))
      if (this.piece.length < length) throw this.cut()
    }
    return this.piece.subarray(from - this.start, this.at - this.start)
  }

  async u32(): Promise<number> { return (await this.take(4)).readUInt32LE() }
  /** A count or a length. Beyond 2^53 it can only be damage. */
  async size(): Promise<number> {
    const n = (await this.take(8)).readBigUInt64LE()
    if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw this.cut()
    return Number(n)
  }
  async text(max: number): Promise<string> {
    const length = await this.size()
    if (length > max) throw this.cut()
    return (await this.take(length)).toString('utf8')
  }
}

function scalar(b: Buffer, at: number, type: number): number | boolean {
  switch (type) {
    case 0: return b.readUInt8(at)
    case 1: return b.readInt8(at)
    case 2: return b.readUInt16LE(at)
    case 3: return b.readInt16LE(at)
    case 4: return b.readUInt32LE(at)
    case 5: return b.readInt32LE(at)
    case 6: return b.readFloatLE(at)
    case 7: return b.readUInt8(at) !== 0
    case 10: return Number(b.readBigUInt64LE(at))
    case 11: return Number(b.readBigInt64LE(at))
    default: return b.readDoubleLE(at)
  }
}

/** Reads one value. Long lists and texts (the vocabulary) are walked over and not kept: undefined. */
async function value(r: Reader, type: number, name: string): Promise<Value | undefined> {
  const bytes = SCALARS[type]
  if (bytes) return scalar(await r.take(bytes), 0, type)
  if (type === 8) {
    const length = await r.size()
    if (length > MAX.text) { r.skip(length); return undefined }
    return (await r.take(length)).toString('utf8')
  }
  if (type === 9) {
    const inner = await r.u32()
    const count = await r.size()
    const each = SCALARS[inner]
    if (each) {
      if (count > MAX.list) { r.skip(count * each); return undefined }
      const all = await r.take(count * each)
      return Array.from({ length: count }, (_, i) => Number(scalar(all, i * each, inner)))
    }
    // Every text takes at least 8 bytes, so the end of the file or the header limit stops a false count.
    if (inner === 8) { for (let i = 0; i < count; i++) r.skip(await r.size()); return undefined }
  }
  throw new GgufError(`${name} contains something this app doesn't know. It may need a newer version of the app.`)
}

/** Reads the description and the list of tensors. The weights themselves are never read. */
export async function readHeader(source: Source, limits: Limits = MAX, namesOnly = false): Promise<Header> {
  const { name, size } = source
  const r = new Reader(source, limits.header)
  if (size < 24 || (await r.take(4)).toString('latin1') !== 'GGUF') throw new GgufError(`${name} is not a GGUF model file.`)
  const version = await r.u32()
  if (version !== 2 && version !== 3) throw new GgufError(`${name} uses GGUF version ${version > 65_535 ? 'for another kind of computer' : version}, which this app can't read.`)
  const tensorCount = await r.size()
  const keyCount = await r.size()
  if (tensorCount > limits.tensors || keyCount > MAX.keys) throw new GgufError(`${name} is not complete or is damaged. Download it again.`)

  const meta = new Map<string, Value>()
  for (let i = 0; i < keyCount; i++) {
    const key = await r.text(MAX.key)
    const v = await value(r, await r.u32(), name)
    if (v !== undefined) meta.set(key, v)
  }

  const start = r.at
  const { tensors, end } = await tensorList(r, tensorCount, name, namesOnly)
  const rest = left(meta, r.at, end, size)
  if (!namesOnly && tensors.length && rest < 0) throw new GgufError(`${name} is not complete: ${-rest} bytes are missing. Download it again.`)
  return { name, size, meta, tensors, listAt: [start, r.at] }
}
/** Bytes behind the last tensor. Below zero, the file is too short. */
function left(meta: Map<string, Value>, at: number, end: number, size: number): number {
  const align = Number(meta.get('general.alignment') ?? 32)
  return size - (align > 0 && align <= 1024 ** 2 ? Math.ceil(at / align) * align : at) - end
}

/**
 * Reads only the list of tensors, from a place where it is thought to begin. null when it doesn't end exactly where this file does:
 * the list says where the last tensor stops, so a wrong place or a wrong count can't pass for a right one.
 */
export async function readList(source: Source, at: number, count: number, meta: Map<string, Value>, limits: Limits): Promise<Tensor[] | null> {
  if (count > limits.tensors) return null
  const r = new Reader(source, limits.header, at)
  try {
    const { tensors, end } = await tensorList(r, count, source.name)
    const rest = left(meta, r.at, end, source.size)
    return tensors.length && rest >= 0 && rest < 4_096 ? tensors : null
  } catch (e) { if (e instanceof GgufError && !(e instanceof UnknownType)) return null; throw e }
}

async function tensorList(r: Reader, tensorCount: number, name: string, namesOnly = false): Promise<{ tensors: Tensor[]; end: number }> {
  const tensors: Tensor[] = []
  let end = 0
  for (let i = 0; i < tensorCount; i++) {
    const tensor = await r.text(MAX.key)
    const count = await r.u32()
    if (count > 8) throw new GgufError(`${name} is not complete or is damaged. Download it again.`)
    const dims: number[] = []
    for (let d = 0; d < count; d++) dims.push(await r.size())
    const type = TYPES[await r.u32()]
    const offset = await r.size()
    if (namesOnly) { tensors.push({ name: tensor, dims, elements: 0, bytes: 0 }); continue }
    if (!type) throw new UnknownType(`${name} stores its numbers in a way this app doesn't know. It may need a newer version of the app.`)
    const elements = dims.reduce((a, b) => a * b, 1)
    const bytes = (elements / type[0]) * type[1]
    if (!Number.isSafeInteger(elements) || !Number.isSafeInteger(bytes) || !Number.isSafeInteger(offset + bytes)) throw new GgufError(`${name} is not complete or is damaged. Download it again.`)
    end = Math.max(end, offset + bytes)
    tensors.push({ name: tensor, dims, bytes, elements })
  }
  return { tensors, end }
}

/** What the app wants to know, from the headers of all parts of one model. */
export function factsFrom(headers: Header[]): Omit<GgufDetails, 'parts'> {
  const first = headers[0]
  if (!first) throw new GgufError('There is no model file here.')
  const { meta } = first
  const declared = meta.get('general.architecture')
  const arch = typeof declared === 'string' && familyName(declared) ? declared : 'unknown'
  const count = (key: string): number | null => {
    const v = meta.get(`${arch}.${key}`)
    return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null
  }
  const tensors = headers.flatMap((h) => h.tensors)
  const blocks = count('block_count')
  const heads = count('nextn_predict_layers') ?? 0
  // A built-in draft head is counted as a block of the file, but it isn't a layer of the model.
  const layers = blocks === null || blocks > MAX.layers ? null : heads < blocks ? blocks - heads : blocks
  const role: FileRole = arch === 'clip' || meta.get('general.type') === 'mmproj' ? 'vision' : isDraft(arch, blocks, tensors) ? 'draft' : 'weights'

  let expertBytes = 0
  let lookupBytes = 0
  let elements = 0
  for (const t of tensors) {
    elements += t.elements
    if (/\.ffn_\w+_exps\b|\.ffn_(gate|down|up)\.\d+\./.test(t.name)) expertBytes += t.bytes
    else if (t.name.startsWith('per_layer_token_embd')) lookupBytes += t.bytes
  }
  // Descriptions and the padding between tensors go with the dense part, so the three always add up to the files.
  // One table reads words, another writes them. Without the second one the first does both, and the engine puts a copy of it on the card.
  const wordBytes = tensors.some((t) => t.name === 'output.weight') ? tensors.find((t) => t.name === 'token_embd.weight')?.bytes ?? 0 : 0
  const denseBytes = headers.reduce((sum, h) => sum + h.size, 0) - expertBytes - lookupBytes
  const text = (key: string) => { const v = meta.get(key); return typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : null }
  const memory = role === 'weights' && layers !== null ? contextMemory(arch, layers, meta, tensors) : null
  return {
    arch, role, ...(role === 'draft' ? { draftKind: /dflash/.test(arch) ? (count('selector_rank') === null ? 'dflash' as const : 'dflash2' as const) : 'mtp' as const } : {}), name: text('general.name'), quant: quantOf(first), paramsB: tensors.length ? Math.round(elements / 1e6) / 1000 : null, layers,
    contextMax: count('context_length'), expertCount: count('expert_count') ?? 0,
    layout: layers !== null && tensors.length && denseBytes >= 0 ? { layers, expertBytes, lookupBytes, denseBytes, ...(wordBytes ? { wordBytes } : {}) } : null,
    kvBytesPerToken: memory?.perToken ?? null, kvFixedBytes: memory?.fixed ?? null,
    hasChatTemplate: [...meta.keys()].some((k) => k === 'tokenizer.chat_template' || k.startsWith('tokenizer.chat_template.')),
    drafts: role === 'weights' && heads > 0 && tensors.some((t) => t.name.includes('.nextn.')),
  }
}

/** A draft file holds only a small head: no layer of a model of its own. */
function isDraft(arch: string, blocks: number | null, tensors: Tensor[]): boolean {
  if (/assistant|dflash|dspark|eagle|medusa/.test(arch)) return true
  const used = new Set(tensors.flatMap((t) => { const m = /^blk\.(\d+)\./.exec(t.name); return m ? [m[1]] : [] }))
  return blocks !== null && blocks > 2 && used.size > 0 && used.size <= blocks / 4 && tensors.some((t) => t.name.includes('.nextn.'))
}

/** The file name says it best ("UD-Q4_K_XL"). The number inside knows only the common kinds. */
function quantOf(header: Header): string | null {
  return quantIn(header.name) ?? FILE_TYPES[Number(header.meta.get('general.file_type'))] ?? null
}
export function quantIn(file: string): string | null {
  const named = /(?:^|[-_.])((?:UD-)?(?:I?Q\d+(?:_[A-Z0-9]+)*|TQ\d_\d|BF16|F16|F32|MXFP4|NVFP4))(?=[-.]|$)/i.exec(path.basename(file).replace(/\.gguf$/i, ''))?.[1]
  return named?.toUpperCase() ?? null
}

const PART = /-(\d{5})-of-(\d{5})\.gguf$/i

/** All files of the model that this file belongs to, in order. */
export function partsOf(file: string): string[] {
  const m = PART.exec(file)
  const total = Number(m?.[2])
  if (!m || total < 1 || total > MAX.parts) return [file]
  return Array.from({ length: total }, (_, i) => `${file.slice(0, m.index)}-${String(i + 1).padStart(5, '0')}-of-${m[2]}${file.slice(-5)}`)
}

/** Reads a model file, or all parts of a split one. Throws a GgufError with a plain sentence when it can't be used. */
export async function readGguf(file: string): Promise<GgufDetails> {
  const files = partsOf(file)
  const headers: Header[] = []
  for (const [i, part] of files.entries()) {
    const name = path.basename(part)
    const info = await stat(part).catch(() => null)
    if (!info?.isFile()) throw new GgufError(files.length > 1 ? `This model comes in ${files.length} files, and ${name} is missing.` : `${name} was not found.`)
    const handle = await open(part, 'r').catch(() => { throw new GgufError(`${name} can't be opened.`) })
    try {
      const header = await readHeader({ name, size: info.size, read: async (offset, length) => {
        const buffer = Buffer.alloc(length)
        let done = 0
        while (done < length) {
          const { bytesRead } = await handle.read(buffer, done, length - done, offset + done)
          if (!bytesRead) break
          done += bytesRead
        }
        return buffer.subarray(0, done)
      } })
      const count = Number(header.meta.get('split.count') ?? 1)
      if (count !== files.length && (count > 1 || files.length > 1)) throw new GgufError(`${name} belongs to a model in ${count} files, and its name doesn't fit. Give the files their original names.`)
      if (files.length > 1 && Number(header.meta.get('split.no') ?? 0) !== i) throw new GgufError(`${name} is not part ${i + 1} of this model. Give the files their original names.`)
      headers.push(header)
    } finally { await handle.close() }
  }
  return { ...factsFrom(headers), parts: files.map((p, i) => ({ path: p, bytes: headers[i]!.size })) }
}
