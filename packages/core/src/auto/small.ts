import type { Weight, WorkKind } from '@app/shared'
import type { Answer, Extras } from '../engine/engine.ts'

/** One of the app's own small tasks. The numbers in it are new each time, and code knows the right answer. */
export interface Small { ask: string; tools?: Extras['tools']; ok: (a: Answer) => boolean }
type Dice = (least: number, most: number) => number
type Make = (d: Dice) => Small

const last = (a: Answer): number | null => { const all = a.text.replace(/(\d)[,\u202f ](?=\d{3}\b)/g, '$1').match(/-?\d+(?:\.\d+)?/g); return all ? Number(all.at(-1)) : null }
const number = (ask: string, right: number): Small => ({ ask: `${ask} Answer with the number only.`, ok: (a) => { const n = last(a); return n !== null && Math.abs(n - right) < 0.005 } })
const pick = <T>(d: Dice, all: readonly T[]): T => all[d(0, all.length - 1)]!
const shuffled = <T>(d: Dice, all: readonly T[]): T[] => { const a = [...all]; for (let i = a.length - 1; i > 0; i--) { const j = d(0, i); [a[i], a[j]] = [a[j]!, a[i]!] } return a }
const line = (a: Answer): string => a.text.trim().replace(/[*`"“”.]/g, '').toLowerCase()
const NAMES = ['Anna', 'Ben', 'Cleo', 'David', 'Emma', 'Farid', 'Greta', 'Hugo'], TOWNS = ['Oslo', 'Lyon', 'Tours', 'Bremen', 'Cadiz', 'Fes']
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i)
const tool = (name: string, description: string, properties: object): NonNullable<Extras['tools']>[number] => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required: Object.keys(properties) } } })
const FILES = [tool('read_file', 'Reads a file.', { path: { type: 'string' } }), tool('write_file', 'Writes a file and replaces what was in it.', { path: { type: 'string' }, text: { type: 'string' } }), tool('run_command', 'Runs a command in the folder.', { command: { type: 'string' } }), tool('find_files', 'Finds files by a part of their name.', { name: { type: 'string' } })]
/** Exactly one call of this tool, with input that is right. */
const calls = (name: string, right: (i: Record<string, unknown>) => boolean) => (a: Answer): boolean => { try { return a.calls.length === 1 && a.calls[0]!.tool === name && right(JSON.parse(a.calls[0]!.input) as Record<string, unknown>) } catch { return false } }

/** Only kinds whose answer code can judge. How well a letter reads is nothing to be measured like this. */
const TASKS: Partial<Record<WorkKind, [Make[], Make[], Make[]]>> = {
  sums: [
    [(d) => { const a = d(12, 79), b = d(12, 39); return number(`What is ${a} times ${b}?`, a * b) }, (d) => { const p = d(2, 9) * 5, n = d(3, 40) * 20; return number(`What is ${p} percent of ${n}?`, (p * n) / 100) }],
    [(d) => { const p = d(20, 90) * 10, off = d(1, 5) * 10, n = d(3, 9), ship = d(4, 15); return number(`A chair costs ${p} dollars. There is ${off} percent off, and delivery costs ${ship} dollars once. What do ${n} chairs cost together with delivery, in dollars?`, (p * n * (100 - off)) / 100 + ship) },
      (d) => { const v = d(5, 9) * 10, w = v + d(1, 4) * 10, h = d(1, 3); return number(`A bus drives at ${v} km/h. A car starts ${h} ${h === 1 ? 'hour' : 'hours'} later from the same place and drives behind it at ${w} km/h. How many km from the start does the car reach the bus?`, Math.round(((v * h) / (w - v)) * w * 100) / 100) }],
    [(d) => { const n = d(300, 900), a = pick(d, [3, 4, 6]), b = pick(d, [5, 7]), c = pick(d, [11, 13]); return number(`How many whole numbers from 1 to ${n} can be divided by ${a} or by ${b}, but not by ${c}?`, range(1, n).filter((x) => (x % a === 0 || x % b === 0) && x % c !== 0).length) },
      (d) => { const m = pick(d, [97, 101, 103]), b = d(3, 12), e = d(30, 90); let r = 1; for (let i = 0; i < e; i++) r = (r * b) % m; return number(`What is the rest when ${b} to the power of ${e} is divided by ${m}?`, r) }],
  ],
  code: [
    [(d) => { const n = d(5, 12), k = d(2, 4); return number(`What does this Python program print?\n\ntotal = 0\nfor n in range(1, ${n}):\n    if n % ${k} == 1:\n        total += n * n\nprint(total)\n\n`, range(1, n - 1).filter((x) => x % k === 1 % k).reduce((a, x) => a + x * x, 0)) }],
    [(d) => { const all = Array.from({ length: 7 }, () => d(1, 30)), k = d(2, 3), out: number[] = []; for (const [i, x] of all.entries()) if (i % k === 0) out.push(x * 2); else if (x > 15) out.unshift(x - 1); return number(`What does this Python program print?\n\nxs = [${all.join(', ')}]\nout = []\nfor i, x in enumerate(xs):\n    if i % ${k} == 0:\n        out.append(x * 2)\n    elif x > 15:\n        out.insert(0, x - 1)\nprint(out[0] * 3 + len(out))\n\n`, out[0]! * 3 + out.length) }],
    [(d) => { const n = d(9, 14), k = d(2, 4), f = new Map<number, number>(), g = (x: number): number => { if (x < k) return x + 1; const c = f.get(x); if (c !== undefined) return c; const v = (g(x - 1) + 2 * g(x - k)) % 1000; f.set(x, v); return v }; return number(`What does this Python program print?\n\ndef g(x):\n    if x < ${k}:\n        return x + 1\n    return (g(x - 1) + 2 * g(x - ${k})) % 1000\n\nprint(g(${n}))\n\n`, g(n)) }],
  ],
  plan: [
    [(d) => { const [a, b, c] = shuffled(d, NAMES) as [string, string, string]; return { ask: `${b} is older than ${c}. ${a} is older than ${b}. Who is the youngest? Answer with the name only.`, ok: (x) => line(x) === c.toLowerCase() } }],
    [(d) => order(d, 5)], [(d) => order(d, 8)],
  ],
  document: [
    [(d) => lookup(d, 25)], [(d) => lookup(d, 90)],
    [(d) => { const all = shelves(d, 110), town = pick(d, TOWNS); return number(`${text(all)}\n\nHow many boxes in total stand in ${town}?`, all.filter((x) => x.town === town).length) }],
  ],
  words: [
    [(d) => { const [en, fr] = pick(d, [['Wednesday', 'mercredi'], ['Friday', 'vendredi'], ['bridge', 'pont'], ['apple', 'pomme'], ['window', 'fenêtre'], ['spring (the season)', 'printemps'], ['spoon', 'cuillère']] as const); return { ask: `What is the French word for ${en}? Answer with one word.`, ok: (a) => line(a).replace(/^(le|la|les|l'|un|une)\s*/, '') === fr } }],
    [(d) => { const n = pick(d, NAMES), t = pick(d, TOWNS), y = d(1950, 2005), age = d(20, 60); return { ask: `${n} was born in ${y} in ${t} and moved to Rome at the age of ${age}. Answer with JSON only, with the keys name, born, birthplace and moved (the year of the move, as a number).`, ok: (a) => { try { const o = JSON.parse(/\{[^]*\}/.exec(a.text)?.[0] ?? '') as Record<string, unknown>; return o.name === n && Number(o.born) === y && o.birthplace === t && [y + age, y + age + 1].includes(Number(o.moved)) } catch { return false } } } }],
    [(d) => { const w = shuffled(d, ['river', 'stone', 'lamp', 'garden', 'winter', 'paper', 'silver', 'orange']).slice(0, 6), out = [...w].sort((a, b) => b.length - a.length || a.localeCompare(b)); return { ask: `Sort these words from the longest to the shortest. Words of the same length go by the alphabet. Answer with the words only, separated by commas.\n\n${w.join(', ')}`, ok: (a) => line(a).split(/\s*,\s*/).join() === out.join() } }],
  ],
  work: [
    [(d) => { const f = `${pick(d, ['notes', 'list', 'plan'])}-${d(1, 99)}.md`; return { ask: `Show me what is in ${f}.`, tools: FILES, ok: (a) => calls('read_file', (i) => String(i.path).endsWith(f))(a) || calls('run_command', (i) => /^(cat|type|get-content)\b/i.test(String(i.command)) && String(i.command).includes(f))(a) } }],
    [(d) => { const f = `test-${d(1, 99)}.mjs`; return { ask: `I changed price.mjs. Check with ${f} whether it still works. The tests here run with node.`, tools: FILES, ok: calls('run_command', (i) => String(i.command).replace(/"/g, '').trim().replace('./', '') === `node ${f}`) } },
      (d) => { const w = pick(d, ['invoice', 'contract', 'recipe']); return { ask: `Somewhere in this folder is my ${w} from last year, I don't know what the file is called exactly. Begin to look for it.`, tools: FILES, ok: (a) => calls('find_files', (i) => String(i.name).toLowerCase().includes(w))(a) || calls('run_command', (i) => String(i.command).toLowerCase().includes(w))(a) } }],
    [(d) => { const n = d(3, 6), items = shuffled(d, ['bread', 'milk', 'rice', 'salt', 'eggs', 'tea', 'figs']).slice(0, n); return { ask: `Make a file shopping.json. It holds one list of objects with the keys "item" and "count", for these things in this order, each two times: ${items.join(', ')}.`, tools: FILES, ok: calls('write_file', (i) => { const o = JSON.parse(String(i.text)) as { item: string; count: number }[]; return String(i.path).endsWith('shopping.json') && o.length === n && o.every((x, k) => x.item === items[k] && x.count === 2) }) } }],
  ],
}
interface Box { n: number; shelf: number; town: string }
const shelves = (d: Dice, lines: number): Box[] => shuffled(d, range(100, 100 + lines * 3)).slice(0, lines).map((n) => ({ n, shelf: d(1, 60), town: pick(d, TOWNS) }))
const text = (all: Box[]): string => all.map((b) => `Box ${b.n} is in ${b.town} on shelf ${b.shelf}.`).join('\n')
function lookup(d: Dice, lines: number): Small { const all = shelves(d, lines), b = pick(d, all); return number(`${text(all)}\n\nOn which shelf is box ${b.n}?`, b.shelf) }
/** A row of things that can only be done in one order, told in a mixed one. */
function order(d: Dice, n: number): Small {
  const right = shuffled(d, ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].slice(0, n)), rules = shuffled(d, right.slice(1).map((x, i) => `${x} can only begin when ${right[i]} is finished.`))
  return { ask: `${rules.join(' ')} In which order are they done? Answer with the letters only, without spaces.`, ok: (a) => a.text.toUpperCase().replace(/[^A-Z]/g, '') === right.join('') }
}

export const canTry = (kind: WorkKind): boolean => !!TASKS[kind]
export function small(kind: WorkKind, weight: Weight, random: () => number = Math.random): Small | null {
  const all = TASKS[kind]?.[weight]
  return all ? pick((a, b) => a + Math.floor(random() * (b - a + 1)), all)((a, b) => a + Math.floor(random() * (b - a + 1))) : null
}
