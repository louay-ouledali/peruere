import type { Answer, Extras } from '../engine/engine.ts'

/** A small question whose answer the app checks by itself. The same ones for everybody, so two runs can be compared. */
export interface Task { name: string; /** Stands after the long text. */ long?: true; ask: string; tools?: Extras['tools']; ok: (a: Answer) => boolean }

const COLOURS = ['red', 'blue', 'green', 'white']
/** 263 is a prime number, so no box comes twice. */
export const LINES = 260
const box = (i: number): number => (i * 37) % 263, shelf = (i: number): number => (i * 13) % 29
export const longText = (lines: number): string => Array.from({ length: lines }, (_, i) => `Line ${i + 1}: the ${COLOURS[i % 4]} box number ${box(i + 1)} is on shelf ${shelf(i + 1)}.`).join('\n')

const plain = (s: string): string => s.toLowerCase().replace(/[*_`"“”]/g, '')
/** The last number in an answer, so "17 times 23 is 391" counts. */
const number = (a: Answer): number | null => { const all = a.text.replace(/(\d),(?=\d{3}\b)/g, '$1').match(/-?\d+(?:\.\d+)?/g); return all ? Number(all.at(-1)) : null }
const only = (a: Answer, right: string, wrong: string[]): boolean => { const t = plain(a.text); return new RegExp(`\\b${right}\\b`).test(t) && !wrong.some((w) => new RegExp(`\\b${w}\\b`).test(t)) }

/** The most telling ones first, because a slow computer only gets through some of them. */
export function tasks(lines: number): Task[] {
  const at = Math.floor(lines * 0.6), late = lines - 3
  return [
    { name: 'Finding something in a long text', long: true, ask: `On which shelf is box number ${box(at)}? Answer with the number of the shelf only.`, ok: (a) => number(a) === shelf(at) },
    { name: 'Using a tool', ask: 'Set a timer for 12 minutes, with the label tea.', tools: [{ type: 'function', function: { name: 'set_timer', description: 'Sets a timer.', parameters: { type: 'object', properties: { minutes: { type: 'integer' }, label: { type: 'string' } }, required: ['minutes', 'label'] } } }],
      ok: (a) => { try { const i = JSON.parse(a.calls[0]!.input) as { minutes?: unknown; label?: unknown }; return a.calls.length === 1 && a.calls[0]!.tool === 'set_timer' && Number(i.minutes) === 12 && /tea/i.test(String(i.label)) } catch { return false } } },
    { name: 'Calculating', ask: 'What is 17 times 23? Answer with the number only.', ok: (a) => number(a) === 391 },
    { name: 'Keeping to a form', ask: 'Anna Berg was born in 1984 in Oslo. Answer with JSON only, with the keys name, year and city.', ok: (a) => { try { const o = JSON.parse(/\{[^]*\}/.exec(a.text)?.[0] ?? '') as Record<string, unknown>; return o.name === 'Anna Berg' && Number(o.year) === 1984 && o.city === 'Oslo' } catch { return false } } },
    { name: 'Thinking it through', ask: 'Ben is older than Cleo. Anna is older than Ben. Who is the youngest? Answer with the name only.', ok: (a) => only(a, 'cleo', ['anna', 'ben']) },
    { name: 'Reading code', ask: 'What does this Python program print? Answer with the number only.\n\ntotal = 0\nfor n in range(1, 6):\n    if n % 2 == 1:\n        total += n * n\nprint(total)', ok: (a) => number(a) === 35 },
    { name: 'Another colour in the long text', long: true, ask: `What colour is box number ${box(late)}? Answer with the colour only.`, ok: (a) => { const c = COLOURS[(late - 1) % 4]!; return only(a, c, COLOURS.filter((x) => x !== c)) } },
    { name: 'Another language', ask: 'What is the French word for Wednesday? Answer with one word.', ok: (a) => only(a, 'mercredi', ['mardi', 'jeudi']) },
  ]
}
