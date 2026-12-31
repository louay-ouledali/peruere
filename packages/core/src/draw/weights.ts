import { open } from 'node:fs/promises'
import path from 'node:path'
import { readHeader, type Source } from '../store/gguf.ts'
import { object, RECIPES, type Recipe } from './recipes.ts'

interface Weights { kind: string | null; is: 'lora' | 'model'; words: string[] }
const MOST = 100e6
interface Entry { shape?: unknown }

export async function weightHeader(size: number, read: (offset: number, length: number) => Promise<Buffer>, most = MOST): Promise<Record<string, Entry>> {
  const first = await read(0, 8)
  if (first.length !== 8) throw new Error('This file is empty.')
  const length = Number(first.readBigUInt64LE())
  if (!Number.isSafeInteger(length) || length < 2 || length > most || length + 8 > size) throw new Error('This is not a .safetensors file.')
  const b = await read(8, length)
  if (b.length !== length) throw new Error('The .safetensors header is incomplete.')
  let head: unknown
  try { head = JSON.parse(b.toString('utf8')) } catch { throw new Error('This is not a .safetensors file.') }
  if (typeof head !== 'object' || head === null || Array.isArray(head)) throw new Error('This is not a .safetensors file.')
  return head as Record<string, Entry>
}

/** Reads the file header without loading any weights. */
export async function weightsOf(file: string, recipes = RECIPES): Promise<Weights> {
  const f = await open(file, 'r')
  try {
    const stat = await f.stat()
    if (!stat.isFile()) throw new Error('Choose a picture weights file.')
    // Waited for here, or the file is closed before it is read.
    return await inspectWeights({ name: path.basename(file), size: stat.size, async read(offset, length) {
      const b = Buffer.alloc(length), { bytesRead } = await f.read(b, 0, length, offset)
      return b.subarray(0, bytesRead)
    } }, recipes)
  } finally { await f.close() }
}

export async function inspectWeights(source: Source, recipes: Recipe[], most = MOST): Promise<Weights> {
  if (!/\.gguf$/i.test(source.name)) return tell(await weightHeader(source.size, (o, n) => source.read(o, n), most), recipes)
  const { meta, tensors } = await readHeader(source, { header: most, tensors: 250_000 }, true)
  const head = Object.fromEntries(tensors.map((tensor) => [tensor.name, { shape: tensor.dims.slice().reverse() }]))
  return tell({ ...head, __metadata__: Object.fromEntries(meta) }, recipes)
}

/** The remote budget applies even to a GGUF with unusually long metadata. */
class HeaderBudget extends Error {}
export async function shopWeights(file: { name: string; size: number }, read: Source['read'], recipes: Recipe[]): Promise<Weights | null> {
  let left = 2
  try {
    return await inspectWeights({ ...file, chunk: 1024 ** 2, read(offset, length) {
      if (left-- <= 0) throw new HeaderBudget()
      return read(offset, length)
    } }, recipes, 4 * 1024 ** 2)
  } catch (e) { if (e instanceof HeaderBudget) return null; throw e }
}

/** Cross-attention input sizes and family-specific tensor names are evidence from the weights. */
export function tell(head: Record<string, Entry>, recipes: Recipe[] = RECIPES): Weights {
  const names = Object.keys(head).filter((n) => n !== '__metadata__'), meta = object(head.__metadata__)
  const lora = meta['general.type'] === 'adapter' && meta['adapter.type'] === 'lora'
    || names.some((n) => /lora_(up|down|A|B)|\.lora_[ab](?:\.|$)|\.hada_|\.lokr_|\.diff(_b)?$/i.test(n))
  const families = new Set<string>()
  for (const n of names) {
    const shape = head[n]?.shape
    if (!Array.isArray(shape) || !/attn2[._]to_[kv][._].*(weight)|attn2\.to_[kv]\.weight/.test(n) || /lora_(up|B)/.test(n)) continue
    if (shape[1] === 2_048) families.add('sdxl')
    if (shape[1] === 768) families.add('sd1')
  }
  if (names.some((n) => /^(lora_te2_|conditioner\.embedders\.1)/.test(n))) families.add('sdxl')
  for (const r of recipes) {
    const declared = meta['general.architecture'] ?? meta['modelspec.architecture']
    if (r.architectures?.some((arch) => arch === declared) || r.id === declared
      || r.tensorPrefixes?.some((prefix) => names.some((n) => n.startsWith(prefix)))) families.add(r.id)
    const target = r.loraTarget
    if (!target) continue
    if (names.some((n) => target.names.test(n) && Array.isArray(head[n]?.shape) && (head[n]!.shape as unknown[]).includes(target.width))) families.add(r.id)
  }
  return { kind: families.size === 1 ? [...families][0]! : null, is: lora ? 'lora' : 'model', words: lora ? wordsIn(meta) : [] }
}

/** The words its maker trained it with, the most used ones. */
function wordsIn(meta: Record<string, unknown>): string[] {
  const clean = (w: string): string => w.replace(/[<>\p{Cc}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)
  const own = meta['modelspec.trigger_phrase'] ?? meta.ss_trigger_words
  if (typeof own === 'string' && clean(own)) return own.split(',').map(clean).filter(Boolean).slice(0, 5)
  try {
    const sum = new Map<string, number>()
    for (const set of Object.values(JSON.parse(String(meta.ss_tag_frequency ?? '{}')) as Record<string, Record<string, number>>)) for (const [w, n] of Object.entries(set)) if (typeof n === 'number') sum.set(clean(w), (sum.get(clean(w)) ?? 0) + n)
    return [...sum].filter(([w]) => w).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([w]) => w)
  } catch { return [] }
}
