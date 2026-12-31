import type { Value } from '../../src/store/gguf.ts'

const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
const u64 = (n: number | bigint) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b }
const text = (s: string) => Buffer.concat([u64(Buffer.byteLength(s)), Buffer.from(s)])
const f64 = (n: number) => { const b = Buffer.alloc(8); b.writeDoubleLE(n); return b }

export interface FakeTensor { name: string; dims: number[]; type?: number; offset?: number | bigint }
export interface Fake { meta?: Record<string, Value | string[]>; tensors?: FakeTensor[]; version?: number; tensorCount?: number | bigint; keyCount?: number | bigint; extra?: Buffer; noData?: boolean }

/** Builds a small but real GGUF file. Tensors are 32-bit numbers unless told otherwise. */
export function makeGguf(fake: Fake): Buffer {
  const meta = Object.entries(fake.meta ?? {})
  const tensors = fake.tensors ?? []
  const parts: Buffer[] = [Buffer.from('GGUF'), u32(fake.version ?? 3), u64(fake.tensorCount ?? tensors.length), u64(fake.keyCount ?? meta.length)]
  for (const [key, v] of meta) {
    parts.push(text(key))
    if (typeof v === 'string') parts.push(u32(8), text(v))
    else if (typeof v === 'boolean') parts.push(u32(7), Buffer.from([v ? 1 : 0]))
    else if (typeof v === 'number') parts.push(...(Number.isInteger(v) ? [u32(4), u32(v)] : [u32(12), f64(v)]))
    else if (typeof v[0] === 'string') parts.push(u32(9), u32(8), u64(v.length), ...(v as string[]).map(text))
    else parts.push(u32(9), u32(4), u64(v.length), ...(v as number[]).map(u32))
  }
  if (fake.extra) parts.push(fake.extra)
  let offset = 0
  for (const t of tensors) {
    parts.push(text(t.name), u32(t.dims.length), ...t.dims.map(u64), u32(t.type ?? 0), u64(t.offset ?? offset))
    offset += Math.ceil((t.dims.reduce((a, b) => a * b, 1) * 4) / 32) * 32
  }
  const head = Buffer.concat(parts)
  return Buffer.concat([head, Buffer.alloc(Math.ceil(head.length / 32) * 32 - head.length), Buffer.alloc(fake.noData ? 0 : offset)])
}

/** An ordinary model with the given settings and tensors in each layer. */
export function makeModel(arch: string, layers: number, settings: Record<string, Value>, layer: (i: number) => Record<string, number[]>, more: Partial<Fake> = {}): Buffer {
  const meta: Fake['meta'] = { 'general.architecture': arch, 'general.name': 'Test model', [`${arch}.block_count`]: layers, [`${arch}.context_length`]: 4096, 'tokenizer.chat_template': '{{ x }}', 'tokenizer.ggml.tokens': ['a', 'b', 'c'], ...more.meta }
  for (const [k, v] of Object.entries(settings)) meta[`${arch}.${k}`] = v
  const tensors: FakeTensor[] = [{ name: 'token_embd.weight', dims: [8, 4] }]
  for (let i = 0; i < layers; i++) for (const [name, dims] of Object.entries(layer(i))) tensors.push({ name: `blk.${i}.${name}`, dims })
  return makeGguf({ ...more, meta, tensors: [...tensors, ...(more.tensors ?? [])] })
}
