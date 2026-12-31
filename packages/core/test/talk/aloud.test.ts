import { describe, expect, it } from 'vitest'
import { Aloud, CODE, DRAWING, FORMULA, TABLE, type Line } from '../../src/talk/aloud.ts'
import { Ears, Turn } from '../../src/talk/ears.ts'

/** All at once, letter by letter, and in pieces of seven. How it arrives may only change where the first piece ends. */
const lines = (text: string, step = text.length || 1): Line[] => { const a = new Aloud(), out: Line[] = []; for (let i = 0; i < text.length; i += step) out.push(...a.add(text.slice(i, i + step))); return [...out, ...a.finish()] }
const said = (text: string, step?: number): string[] => lines(text, step).map((l) => l.text)
const joined = (text: string): string => { const all = [undefined, 1, 7].map((n) => said(text, n).join(' ')); expect(all[1]).toBe(all[0]); expect(all[2]).toBe(all[0]); return all[0]! }

describe('an answer aloud', () => {
  it('cuts sentences, and leaves short forms and numbers whole', () => {
    expect(said('No. Dr. Lee paid 3.50 euros, e.g. for tea. Is that much? Yes!')).toEqual(['No.', 'Dr. Lee paid 3.50 euros, e.g. for tea.', 'Is that much?', 'Yes!'])
  })
  it('starts early: at the first comma, or after about eight words', () => {
    expect(said('When you wake up early, the whole house is still quiet and the light is soft.', 1)[0]).toBe('When you wake up early,')
    expect(said('The old lighthouse keeper walked slowly down to the harbour every single morning before sunrise.', 1)[0]).toBe('The old lighthouse keeper walked slowly down')
    expect(said('How about a leek soup, with potatoes and a little cream? Yes.')).toEqual(['How about a leek soup,', 'with potatoes and a little cream?', 'Yes.'])
    const a = new Aloud()
    expect(a.add('The old lighthouse keeper walked slowly ')).toEqual([]); expect(a.add('down to the harbour ')).toHaveLength(1)
    // The second one only when it is long, since it has to be ready before the first one is over.
    expect(said('Once upon a time, there was a clever little fox named Felix who lived in a dense forest filled with whispering trees and rustling leaves. One day he left, and nobody knew where he had gone or when he would be back again in the old forest.', 1)).toEqual(['Once upon a time,', 'there was a clever little fox named Felix who lived', 'in a dense forest filled with whispering trees and rustling leaves.', 'One day he left, and nobody knew where he had gone or when he would be back again in the old forest.'])
    expect(said('Good. The old lighthouse keeper walked slowly down to the harbour every single morning before sunrise.', 1)).toHaveLength(2)
  })
  it('never reads code, tables, pictures, thoughts and addresses, and says once where they are', () => {
    const text = '<think>secret plan</think>\nHere it is:\n\n```js\nconst evil = "Read me."\n```\nIt runs. ![A cat.](https://x.example/cat.png)\n\n| a | b |\n|---|---|\n| cell one. | two |\n\n~~~\nmore code\n~~~\n\nSee [the guide. Really](https://x.example/a.b) or https://x.example/long?q=1. Bye.'
    const all = joined(text)
    expect(all).toBe(`Here it is. ${CODE} It runs. ${TABLE} See the guide. Really or the link in the chat. Bye.`)
    expect(all).not.toMatch(/secret|evil|cell|more code|x\.example|cat/)
  })
  it('says short formulas in words, and only names long ones and drawings', () => {
    expect(joined('So $x^2 + 4ac = 0$ for \\(a \\neq 0\\).')).toBe('So x squared plus 4 a c equals 0 for a is not 0.'); expect(joined('It is $\\frac{a}{b}$, or $\\sqrt{x_1}$.')).toBe('It is a over b, or the root of x 1.')
    expect(joined('It costs $5 or $10, from $3 to 4$ a day.')).toBe('It costs $5 or $10, from $3 to 4$ a day.')
    expect(joined('Look:\n\n$$\nx = 1\n$$\n\nThen:\n\n\\[ y = 2 \\]\n\n```mermaid\ngraph TD\nA --> B\n```\nDone.')).toBe(`Look. ${FORMULA} Then. ${DRAWING} Done.`)
  })
  it('says lists and headings as sentences, without their signs', () => {
    expect(joined('## Your **plan**\n\n- Buy `milk`\n- [x] Call _Ana_ ✅\n1. Sleep\n\n---\n> Quote me [1, 2]\n')).toBe('Your plan. Buy milk. Call Ana. Sleep. Quote me.')
    expect(said('snake_case and 2 * 3 stay.')[0]).toBe('snake_case and 2 3 stay.')
  })
  it('keeps silent about code that never ends, and about nothing', () => {
    expect(said('Look:\n```\nabc. def.\nghi', 1)).toEqual(['Look.', CODE]); expect(said('')).toEqual([]); expect(said('***\n\n🙂')).toEqual([])
  })
  it('cuts what is too long for one breath, and loses no word', () => {
    const text = `${Array.from({ length: 150 }, (_, i) => `word${i}`).join(' ')}.`
    const all = said(text, 5)
    expect(Math.max(...all.map((l) => l.length))).toBeLessThanOrEqual(200); expect(all.join(' ')).toBe(text)
    expect(said('x'.repeat(2_000)).join('')).toBe(`${'x'.repeat(2_000)}.`)
  })
  it('knows how much of the text is told', () => {
    const text = 'One. Two.\n```\ncode\n```\nThree. Four.', all = lines(text)
    expect(all.map((l) => text.slice(0, l.end).trim())).toEqual(['One.', 'One. Two.', 'One. Two.\n```\ncode\n```', 'One. Two.\n```\ncode\n```\nThree.', text])
  })
  it('says a notice once in the whole answer', () => {
    const a = new Aloud()
    expect([...a.add('```\na\n```\n'), ...a.finish()].map((l) => l.text)).toEqual([CODE])
    a.next()
    expect([...a.add('```\nb\n```\nDone.'), ...a.finish()].map((l) => l.text)).toEqual(['Done.'])
  })
  it('stays quick with a very long text full of open signs', () => {
    const t = performance.now()
    said(`${'[`(*_ '.repeat(3_000)}`, 50)
    expect(performance.now() - t).toBeLessThan(2_000)
  })
})

describe('taking turns', () => {
  const frame = (v = 5_000): Int16Array => Int16Array.from({ length: 512 }, (_, i) => (i % 2 ? v : -v))
  const run = (sure: number[], patience = 640): string[] => { const e = new Ears(); return sure.flatMap((s, i) => { const r = e.add(frame(i), s, patience); return r ? [`${r.is}@${i}${r.is === 'begin' ? `:${r.sound.length}` : ''}`] : [] }) }
  const of = (n: number, s: number): number[] => Array<number>(n).fill(s)
  it('begins after 100 ms of speech and keeps the 300 ms before it', () => {
    expect(run([...of(30, 0.1), ...of(5, 0.9)])).toEqual(['begin@32:13'])
    expect(run([0.9, 0.9, 0.1, 0.9, 0.9, 0.1])).toEqual([])
  })
  it('pauses early, goes on, and ends after the patience', () => {
    expect(run([...of(3, 0.9), ...of(8, 0.1), ...of(4, 0.9), ...of(30, 0.1)])).toEqual(['begin@2:3', 'pause@24', 'end@34'])
    // Not sure either way doesn't begin a pause, and doesn't end one.
    expect(run([...of(3, 0.9), ...of(40, 0.4)])).toEqual(['begin@2:3']); expect(run([...of(3, 0.9), 0.1, ...of(40, 0.4)])).toEqual(['begin@2:3', 'pause@12', 'end@22'])
  })
  it('keeps speech on both sides of a pause in one request', async () => {
    const asked: number[] = []
    const t = new Turn(async (sound) => { asked.push(sound.length); return 'words' })
    for (let i = 0; i < 40; i++) t.add(frame())
    for (let i = 0; i < 10; i++) t.add(frame(0))
    for (let i = 0; i < 20; i++) t.add(frame())
    expect(asked).toEqual([])
    expect(await t.end((p) => p.join(' '))).toBe('words')
    expect(asked).toEqual([70 * 512])
  })
  it('never asks a speech model about silence, and cuts a very long turn', async () => {
    const asked: number[] = [], listen = async (s: Int16Array): Promise<string> => { asked.push(s.length); return 'x' }
    const quiet = new Turn(listen)
    quiet.add(frame(0)); expect(await quiet.end((p) => p.join(' '))).toBe(''); expect(asked).toEqual([])
    const long = new Turn(listen)
    for (let i = 0; i < 2_600; i++) long.add(frame()) // 83 seconds
    expect(await long.end((p) => p.join(' '))).toBe('x x x'); expect(asked.reduce((a, b) => a + b)).toBe(2_600 * 512 + 2 * 9_600)
  })
})
