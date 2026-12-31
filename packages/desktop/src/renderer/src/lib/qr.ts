/** A QR code for a short text, up to 106 bytes. Level M: it can still be read with about 15% of it damaged. Written after ISO/IEC 18004, sizes 1 to 6. */
const BLOCKS = [[16, 10, 1], [28, 16, 1], [44, 26, 1], [32, 18, 2], [43, 24, 2], [27, 16, 4]] as const // data bytes and check bytes per block, blocks

const exp: number[] = [], log: number[] = []
for (let i = 0, x = 1; i < 255; i++) { exp[i] = exp[i + 255] = x; log[x] = i; x = x < 128 ? x * 2 : (x * 2) ^ 0x11d }
const times = (a: number, b: number): number => (a && b ? exp[log[a]! + log[b]!]! : 0)

function checkBytes(data: number[], count: number): number[] {
  let divisor = [1]
  for (let i = 0; i < count; i++) divisor = [...divisor, 0].map((c, k) => c ^ (k ? times(divisor[k - 1]!, exp[i]!) : 0))
  const rest = [...data, ...Array<number>(count).fill(0)]
  for (let i = 0; i < data.length; i++) { const lead = rest[i]!; for (let k = 0; k <= count; k++) rest[i + k]! ^= times(divisor[k]!, lead) }
  return rest.slice(data.length)
}
const MASKS: ((r: number, c: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (_, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0, (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
]

export function qr(text: string, only?: number): boolean[][] {
  const bytes = [...new TextEncoder().encode(text)], version = BLOCKS.findIndex(([d, , n]) => d * n >= bytes.length + 2) + 1
  if (!version) throw new Error('This text is too long for the code.')
  const [perBlock, checks, blocks] = BLOCKS[version - 1]!, size = version * 4 + 17
  const bits = [0, 1, 0, 0, ...[bytes.length, ...bytes].flatMap((b) => Array.from({ length: 8 }, (_, i) => (b >> (7 - i)) & 1)), 0, 0, 0, 0]
  const data = Array.from({ length: bits.length / 8 }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8).join(''), 2))
  for (let i = 0; data.length < perBlock * blocks; i++) data.push(i % 2 ? 0x11 : 0xec)
  const parts = Array.from({ length: blocks }, (_, i) => data.slice(i * perBlock, (i + 1) * perBlock)), ends = parts.map((p) => checkBytes(p, checks))
  const stream = [...Array.from({ length: perBlock }, (_, i) => parts.map((p) => p[i]!)), ...Array.from({ length: checks }, (_, i) => ends.map((e) => e[i]!))].flat()

  const base: (boolean | null)[][] = Array.from({ length: size }, () => Array<boolean | null>(size).fill(null))
  const eye = (r: number, c: number, half: number): void => {
    for (let y = -half; y <= half; y++) for (let x = -half; x <= half; x++) if (base[r + y]?.[c + x] !== undefined) { const far = Math.max(Math.abs(x), Math.abs(y)); base[r + y]![c + x] = half === 4 ? far !== 2 && far !== 4 : far !== 1 }
  }
  eye(3, 3, 4); eye(3, size - 4, 4); eye(size - 4, 3, 4)
  if (version > 1) eye(size - 7, size - 7, 2)
  for (let i = 8; i < size - 8; i++) base[6]![i] = base[i]![6] = i % 2 === 0
  const about = (mask: number, into: (boolean | null)[][]): void => {
    let rest = mask << 10
    for (let i = 14; i >= 10; i--) if ((rest >> i) & 1) rest ^= 0x537 << (i - 10)
    const all = ((mask << 10) | rest) ^ 0x5412
    for (let i = 0; i < 15; i++) {
      const on = ((all >> i) & 1) === 1
      into[i < 6 ? i : i < 8 ? i + 1 : size - 15 + i]![8] = on
      into[8]![i < 8 ? size - 1 - i : i === 8 ? 7 : 14 - i] = on
    }
    into[size - 8]![8] = true
  }
  about(0, base)
  const draw = (mask: number): boolean[][] => {
    const out = base.map((r) => [...r])
    let n = 0
    for (let right = size - 1, up = true; right > 0; right -= 2, up = !up) {
      if (right === 6) right--
      for (let i = 0; i < size; i++) for (const c of [right, right - 1]) {
        const r = up ? size - 1 - i : i
        if (base[r]![c] !== null) continue
        out[r]![c] = (((stream[n >> 3] ?? 0) >> (7 - (n & 7))) & 1) === 1 !== MASKS[mask]!(r, c)
        n++
      }
    }
    about(mask, out)
    return out as boolean[][]
  }
  if (only !== undefined) return draw(only)
  return MASKS.map((_, i) => draw(i)).map((m) => ({ m, cost: cost(m) })).reduce((a, b) => (b.cost < a.cost ? b : a)).m
}
/** Long runs, plain squares and too much of one colour are harder to read. */
function cost(m: boolean[][]): number {
  const n = m.length
  let sum = 0, dark = 0
  for (const lines of [m, m.map((_, c) => m.map((r) => r[c]!))]) for (const l of lines) {
    const s = l.map(Number).join('')
    for (const run of s.match(/0{5,}|1{5,}/g) ?? []) sum += run.length - 2
    sum += 40 * ((s.match(/(?=10111010000)/g) ?? []).length + (s.match(/(?=00001011101)/g) ?? []).length)
  }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { dark += Number(m[r]![c]); if (r && c && m[r]![c] === m[r - 1]![c] && m[r]![c] === m[r]![c - 1] && m[r]![c] === m[r - 1]![c - 1]) sum += 3 }
  return sum + 10 * Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5)
}
export const path = (m: boolean[][]): string => m.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join('')
