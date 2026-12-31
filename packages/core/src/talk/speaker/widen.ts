/**
 * Turns every half precision number of an ONNX model into a full one, in memory. The file on the disk stays as it was downloaded.
 * Why: with half precision the voice sometimes comes out as numbers that are no sound at all, for whole sentences. It was measured: 2 of 39 sentences before, none of 103 after.
 * It also speaks faster, because processors calculate with full numbers anyway.
 */
interface Field { n: number; kind: number; value: bigint | Buffer }
const HALF = 10n, FULL = 1n

function varint(b: Buffer, at: number): [bigint, number] {
  let value = 0n, shift = 0n
  for (;;) { const x = b[at++]; if (x === undefined) throw new Error('The file of the voice is cut off.'); value |= BigInt(x & 127) << shift; if (x < 128) return [value, at]; shift += 7n }
}
function parse(b: Buffer): Field[] {
  const out: Field[] = []
  let at = 0
  while (at < b.length) {
    const [key, start] = varint(b, at), n = Number(key >> 3n), kind = Number(key & 7n)
    if (kind === 0) { const [value, end] = varint(b, start); at = end; out.push({ n, kind, value }); continue }
    if (kind !== 1 && kind !== 2 && kind !== 5) throw new Error('The file of the voice can\'t be read.')
    const [length, from] = kind === 2 ? varint(b, start) : [kind === 1 ? 8n : 4n, start]
    at = from + Number(length)
    if (at > b.length) throw new Error('The file of the voice is cut off.')
    out.push({ n, kind, value: b.subarray(from, at) })
  }
  return out
}
function count(value: bigint): Buffer {
  const out: number[] = []
  do { const x = Number(value & 127n); value >>= 7n; out.push(value ? x | 128 : x) } while (value)
  return Buffer.from(out)
}
const build = (fields: Field[]): Buffer => Buffer.concat(fields.flatMap(({ n, kind, value }) => {
  const key = count(BigInt(n * 8 + kind))
  return typeof value === 'bigint' ? [key, count(value)] : kind === 2 ? [key, count(BigInt(value.length)), value] : [key, value]
}))
type Change = (b: Buffer) => Buffer
const each = (b: Buffer, on: Record<number, Change>): Buffer => build(parse(b).map((f) => (f.kind === 2 && on[f.n] ? { ...f, value: on[f.n]!(f.value as Buffer) } : f)))
const kindTo = (n: number): Change => (b) => build(parse(b).map((f) => (f.n === n && f.value === HALF ? { ...f, value: FULL } : f)))

function full(halves: Uint16Array): Buffer {
  const out = new Float32Array(halves.length)
  halves.forEach((h, i) => { const e = (h >> 10) & 31, m = h & 1023; out[i] = (h & 32768 ? -1 : 1) * (e === 0 ? m * 2 ** -24 : e === 31 ? (m ? NaN : Infinity) : (1 + m / 1024) * 2 ** (e - 15)) })
  return Buffer.from(out.buffer)
}
// The numbers are from the public description of the format, onnx.proto3.
const tensor: Change = (b) => {
  const fields = parse(b), type = fields.find((f) => f.n === 2)
  if (type?.value !== HALF) return b
  type.value = FULL
  const raw = fields.find((f) => f.n === 9)
  if (raw) { raw.value = full(new Uint16Array(new Uint8Array(raw.value as Buffer).buffer)); return build(fields) }
  const numbers: number[] = []
  for (const f of fields) if (f.n === 5) { if (typeof f.value === 'bigint') numbers.push(Number(f.value)); else for (let at = 0; at < f.value.length;) { const [v, end] = varint(f.value, at); numbers.push(Number(v)); at = end } }
  return build([...fields.filter((f) => f.n !== 5), { n: 9, kind: 2, value: full(Uint16Array.from(numbers)) }])
}
const attribute: Change = (b) => {
  const fields = parse(b), name = String(fields.find((f) => f.n === 1)?.value)
  return build(fields.map((f) => {
    if (f.n === 3 && f.value === HALF && (name === 'to' || name === 'dtype')) return { ...f, value: FULL }
    return f.n === 5 ? { ...f, value: tensor(f.value as Buffer) } : f.n === 6 ? { ...f, value: graph(f.value as Buffer) } : f
  }))
}
const described: Change = (b) => each(b, { 2: (t) => each(t, { 1: kindTo(1) }) })
const graph: Change = (b) => each(b, { 1: (n) => each(n, { 5: attribute }), 5: tensor, 11: described, 12: described, 13: described })
export const widen = (model: Buffer): Buffer => each(model, { 7: graph })
