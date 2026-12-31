import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Rehearsal } from '@app/shared'
import { fillersOf } from '../../src/rehearse/rehearse.ts'
import { world, type Seen, type World } from '../mix/helpers.ts'

const SLIDES = '# Slide 1\nSales rose by ten percent.\n\n# Slide 2\nWe open a second shop in May.\n'
let w: World
const h = (): World['service']['handlers'] => w.service.handlers

/** The points are the lines of a part. Something was said when the part of the speech holds one of its long words. */
const model = async (s: Seen): Promise<string> => {
  const rules = s.turns[0]!.content, order = s.turns[1]!.content
  if (rules.startsWith('You find what a speaker')) {
    const line = order.split('\n').find((l) => l.endsWith('.')) ?? ''
    return JSON.stringify({ points: line ? [{ text: line, quote: line }] : [] })
  }
  if (rules.startsWith('You think of')) return JSON.stringify({ questions: [{ question: 'Why May?', about: 'a second shop in May' }, { question: 'Made up?', about: 'the moon is made of cheese' }] })
  const what = /What was asked for: (.*)/.exec(order)![1]!, part = /<part>\n([\s\S]*)\n<\/part>/.exec(order)![1]!
  const key = what.includes('Sales') ? 'ten percent' : 'second shop', line = part.split('\n').find((l) => l.includes(key))
  return JSON.stringify(line ? { there: 'yes', words: line } : { there: 'no' })
}
const ready = async (): Promise<Rehearsal> => { await w.service.rehearse.idle(); return (await h()['rehearse.list']())[0]! }
const talk = async (said: string, seconds: number): Promise<Rehearsal> => {
  const file = join(w.project, 'talk.md')
  writeFileSync(file, SLIDES)
  await h()['rehearse.begin']({ files: [file], minutes: 2 })
  const r = await ready()
  await h()['rehearse.said']({ id: r.id, text: said, seconds })
  await h()['rehearse.end']({ id: r.id })
  return ready()
}

beforeEach(async () => { w = await world(); w.light = model })
afterEach(async () => { await w.close() })

describe('rehearsing a talk', () => {
  it('takes the points from the slides and says what was left out, how fast it went and what may be asked', async () => {
    const r = await talk('Um so, we open a second shop, um, basically in spring.', 30)
    expect(r.points.map((p) => [p.where, p.state])).toEqual([['Slide 1, line 1', 'open'], ['Slide 2, line 4', 'said']])
    expect(r.end).toMatchObject({ missing: ['Sales rose by ten percent.'], seconds: 30, perMinute: 22, questions: ['Why May?'], order: [] })
    expect(r.end!.fillers).toEqual([{ word: 'um', count: 2 }, { word: 'basically', count: 1 }])
    expect((await talk('Sales are up ten percent. We open a second shop.', 600)).before).toEqual({ missing: 1, seconds: 30, fillers: 3 })
  })
  it('goes once more with the same points, without asking a model again', async () => {
    const r = await talk('We open a second shop.', 30), asked = w.lightSeen.length
    const next = await h()['rehearse.again']({ id: r.id })
    expect(w.lightSeen).toHaveLength(asked)
    expect(next).toMatchObject({ title: r.title, minutes: 2, state: 'ready', said: '', before: { missing: 1, seconds: 30, fillers: 0 } })
    expect(next.points.map((p) => [p.text, p.state])).toEqual(r.points.map((p) => [p.text, 'open']))
    await expect(async () => h()['rehearse.again']({ id: next.id })).rejects.toThrow('not over')
    await h()['rehearse.said']({ id: next.id, text: 'Sales are up ten percent. We open a second shop.', seconds: 40 }); await h()['rehearse.end']({ id: next.id })
    expect((await ready()).end).toMatchObject({ missing: [], questions: ['Why May?'] })
  })
  it('notes another order, and a talk that is far too long', async () => {
    const r = await talk('First the second shop. Then: sales rose ten percent.', 900)
    expect(r.end!.order).toEqual(['We open a second shop in May.']); expect(r.end!.seconds).toBe(900)
  })
  it('goes on without slides, and says when a file cannot be read', async () => {
    await h()['rehearse.begin']({ files: [join(w.project, 'gone.pptx')] })
    const r = await ready()
    expect(r.state).toBe('ready'); expect(r.problem).toBeTruthy(); expect(r.points).toEqual([])
    await h()['rehearse.begin']({ text: 'Our plan.\nWe open a second shop.' })
    expect((await ready()).points).toHaveLength(1)
    await h()['rehearse.remove']({ id: r.id }); expect(await h()['rehearse.list']()).toHaveLength(1)
  })
  it('counts the filling words of the language that is spoken', () => {
    expect(fillersOf('Also the shop is also new, um')).toEqual([{ word: 'um', count: 1 }])
    expect(fillersOf('Also, der Laden ist halt neu und das ist also gut')).toEqual([{ word: 'also', count: 2 }, { word: 'halt', count: 1 }])
  })
})
