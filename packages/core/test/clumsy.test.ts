/** A small real model wraps its answer, breaks off, thinks aloud or says something else. Every place that reads an answer is played with each of these. */
import { writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FIRST_BOT, untilWords, type ChatFile } from '@app/shared'
import { Listen } from '../src/listen/listen.ts'
import { LIGHT, world, type Do, type Seen, type World } from './mix/helpers.ts'

const KINDS = ['fence', 'cut', 'think', 'bare', 'yes', 'true', 'other', 'empty', 'echo'] as const
type Kind = (typeof KINDS)[number]
/** Good content in a clumsy form. It has to be understood. */
const FORM: readonly Kind[] = ['fence', 'think', 'bare', 'yes', 'true']
const GERMAN: Record<string, string> = { points: 'punkte', there: 'vorhanden', words: 'worte', questions: 'fragen', who: 'wer', says: 'sagt' }

type Model = (s: Seen) => Promise<Do>
/** Spoils only the text a good model writes. Its calls of tools stay. */
function clumsy(kind: Kind | null, good: Model): Model {
  return async (s) => {
    const d = await good(s)
    if (!kind || typeof d !== 'string') return d
    if (kind === 'fence') return `Here is the result:\n\`\`\`json\n${d}\n\`\`\``
    if (kind === 'cut') return d.slice(0, Math.ceil(d.length * 0.6))
    if (kind === 'think') return `<think>Let me see { maybe } topic 1, or "there":"yes"?</think>\n${d}`
    if (kind === 'bare') { try { const lists = Object.values(JSON.parse(d) as object); return lists.length === 1 && Array.isArray(lists[0]) ? JSON.stringify(lists[0]) : d } catch { return d } }
    if (kind === 'yes') return d.replace('"there":"yes"', '"there":"Yes."').replace('"there":"no"', '"there":"No."').replace(/^(\d+)$/, '$1.')
    if (kind === 'true') return d.replace('"there":"yes"', '"there":true').replace('"there":"no"', '"there":false').replace(/^(\d+)$/, 'Topic $1')
    if (kind === 'other') return d.replace(/"(\w+)":/g, (all, k: string) => (GERMAN[k] ? `"${GERMAN[k]}":` : all))
    if (kind === 'empty') return ''
    return s.turns.at(-1)!.content
  }
}

const ASKS = 'Please send the prices for spring.\nPlease add the delivery times too.'
const WORK = 'The prices for spring are higher than last year.'
const SLIDES = '# Slide 1\nSales rose by ten percent.\n\n# Slide 2\nWe open a second shop in May.\n'
const REPORT = 'The shop in Lisbon sold 240 lamps in November. That is more than in October. The new supplier is Miradouro, and prices stay as they were. Deliveries take 3 days on average, which the owner calls good enough for winter.'
const ORDER = 'In math.js add a function total, a function average and a function largest.'

/** Answers every question the app has, rightly and in the form asked for. */
const good: Model = async (s) => {
  const rules = s.turns[0]!.content, order = s.turns.at(-1)!.content, user = s.turns.find((t) => t.role === 'user')?.content ?? ''
  if (rules.startsWith('You find what somebody')) {
    const all = [{ text: 'Prices', quote: 'send the prices for spring' }, { text: 'Delivery times', quote: 'add the delivery times' }, ...['total', 'average', 'largest'].map((n) => ({ text: n, quote: n === 'total' ? 'add a function total' : `a function ${n}` }))]
    return JSON.stringify({ points: all.filter((p) => order.includes(p.quote)) })
  }
  if (rules.startsWith('You check whether')) {
    const part = /<part>\n([\s\S]*)\n<\/part>/.exec(order)?.[1] ?? '', what = /What was asked for: (.*)/.exec(order)?.[1] ?? ''
    const key = what === 'Prices' ? 'prices for spring' : what === 'Delivery times' ? 'delivery times' : what.includes('Sales') ? 'ten percent' : what.includes('shop') ? 'second shop' : `function ${what}`
    const line = part.split('\n').find((l) => l.includes(key))
    return JSON.stringify(line ? { there: 'yes', words: line } : { there: 'no', words: '' })
  }
  if (rules.startsWith('You sort')) return order.split('<sentence>')[1]!.includes('tree') ? '2' : '1'
  if (rules.startsWith('You find what a speaker')) { const line = order.split('\n').find((l) => l.endsWith('.')) ?? ''; return JSON.stringify({ points: line ? [{ text: line, quote: line }] : [] }) }
  if (rules.startsWith('You think of')) return JSON.stringify({ questions: [{ question: 'Why May?', about: 'a second shop in May' }] })
  if (user.startsWith('Below is a piece of a conversation')) return 'Prices for spring'
  if (s.results.length || order.startsWith('Not there yet') || user.includes('Not there yet:')) return 'Done.'
  if (user.includes('function largest')) return [['write_file', { path: 'math.js', text: 'export function total(l) { return l }\nexport function average(l) { return l }\n' }]]
  return 'Here are the prices.'
}

/** What is told when something could not be read: one plain sentence or two, nothing of the machine. */
const plain = (s: string | undefined): void => { expect(s).toMatch(/^\p{Lu}[^{}<>]{8,200}[.?!]$/u) }

let w: World
const h = (): World['service']['handlers'] => w.service.handlers
beforeEach(async () => { w = await world({ titles: 0 }) })
afterEach(async () => { await w.close() })

describe.each(KINDS)('a model that answers like “%s”', (kind) => {
  const understood = FORM.includes(kind)
  beforeEach(() => { w.light = clumsy(kind, good) })

  it('compares for a bot', async () => {
    const file = join(w.project, 'offer.md')
    writeFileSync(file, WORK)
    const { id } = await h()['follow.add']({ botId: FIRST_BOT, title: 'Offer' })
    await h()['follow.source.add']({ id, kind: 'words', ref: '', text: ASKS })
    await h()['follow.source.add']({ id, kind: 'file', ref: file })
    await h()['follow.look']({ id })
    await w.service.follows.idle()
    const f = w.service.follows.get(id), states = Object.fromEntries(f.points.map((p) => [p.text, p.state]))
    expect(states['Prices']).not.toBe('missing'); expect(states['Delivery times']).not.toBe('there')
    if (understood) expect(states).toEqual({ Prices: 'there', 'Delivery times': 'missing' })
    else if (f.points.length < 2) plain(f.problem)
  }, 5_000)

  it('takes what came out of an appointment', async () => {
    const one = (await h()['follow.add']({ botId: FIRST_BOT, title: 'Offer' })).id, two = (await h()['follow.add']({ botId: FIRST_BOT, title: 'Garden' })).id
    const { says } = await h()['follow.heard']({ id: one, words: 'Send the prices. Cut the tree.' })
    await w.service.follows.idle()
    plain(says)
    const texts = (id: string): string => Object.values(w.service.follows.whole().find((f) => f.id === id)!.texts).join(' ')
    expect(`${texts(one)} ${texts(two)}`).toContain('Cut the tree.'); expect(texts(two)).not.toContain('prices')
    if (understood) expect(texts(two)).toBe('Cut the tree.')
  }, 5_000)

  it('checks work against what was asked', async () => {
    const file = join(w.project, 'offer.md')
    writeFileSync(file, WORK)
    const s = await h()['sessions.create']({ kind: 'chat', modelId: LIGHT })
    await h()['asked.check']({ sessionId: s.id, text: ASKS, files: [file] })
    await w.service.asked.idle()
    const [c] = await h()['asked.list']({ sessionId: s.id }), states = Object.fromEntries(c!.points.map((p) => [p.text, p.state]))
    expect(states['Prices']).not.toBe('missing'); expect(states['Delivery times']).not.toBe('there')
    if (understood) expect(states).toEqual({ Prices: 'there', 'Delivery times': 'missing' })
    else if (c!.points.length < 2) plain(c!.problem)
  }, 5_000)

  it('goes on until everything asked for is there', async () => {
    const s = await h()['sessions.create']({ kind: 'work', modelId: LIGHT, folder: w.project })
    await h()['sessions.update']({ id: s.id, permission: 'free-in-folder' })
    await h()['chat.send']({ sessionId: s.id, text: ORDER, until: { asked: true, rounds: 2, minutes: 5 } })
    await w.idle(s.id)
    const m = (await h()['sessions.messages']({ id: s.id })).findLast((x) => x.until)!, says = untilWords(m.until!)
    expect(says).not.toBe('Everything asked for is there.')
    if (understood) expect(m.until!.points).toMatchObject({ all: 3, missing: 1 })
  }, 5_000)

  it('names the chat', async () => {
    const names = clumsy(kind, good)
    w.light = (s) => (s.order.startsWith('Below is a piece') ? names : good)(s)
    const s = await h()['sessions.create']({ kind: 'chat', modelId: LIGHT })
    await w.say(s.id, 'What do the lamps cost in spring?')
    await w.until(() => w.lightSeen.some((x) => x.order.startsWith('Below is a piece')))
    await new Promise((r) => setTimeout(r, 100))
    const { title } = w.service.sessions.get(s.id)
    expect(title).not.toMatch(/[{}<>`]|Here is|Let me|Below is|^$/)
    if (kind === 'fence' || kind === 'think') expect(title).toBe('Prices for spring')
  }, 5_000)

  it('rehearses a talk', async () => {
    const file = join(w.project, 'talk.md')
    writeFileSync(file, SLIDES)
    await h()['rehearse.begin']({ files: [file], minutes: 2 })
    await w.service.rehearse.idle()
    let r = (await h()['rehearse.list']())[0]!
    if (understood) expect(r.points.map((p) => p.text)).toEqual(['Sales rose by ten percent.', 'We open a second shop in May.'])
    if (!r.points.length) { plain(r.problem); return }
    await h()['rehearse.said']({ id: r.id, text: 'We open a second shop.', seconds: 30 })
    await h()['rehearse.end']({ id: r.id })
    await w.service.rehearse.idle()
    r = (await h()['rehearse.list']())[0]!
    for (const p of r.points) if (p.text.startsWith('Sales')) expect(p.state).not.toBe('said')
    if (understood) expect(r.end).toMatchObject({ missing: ['Sales rose by ten percent.'], questions: ['Why May?'] })
  }, 5_000)
})

describe.each(KINDS)('a report read aloud by a model that answers like “%s”', (kind) => {
  it('speaks only lines of a talk, or says that there is none', async () => {
    const talk = [['Ada', 'How did the shop in Lisbon do?'], ['Noah', 'It sold 240 lamps.']].map(([who, says]) => JSON.stringify({ who, says })).join('\n')
    const spoil = clumsy(kind, async () => talk), spoken: string[] = []
    const listen = new Listen({
      db: new DatabaseSync(':memory:'), onChange: () => {}, text: () => REPORT, missing: () => null, speed: () => 1,
      write: async (_s, system, text) => await spoil({ turns: [{ role: 'system', content: system }, { role: 'user', content: text }] } as Seen) as string,
      say: async (text) => { spoken.push(text); return new Int16Array(2_400) },
      keep: async (_s, name, data) => ({ id: 'f', name, bytes: data.length, kind: 'sound', from: 'ai' }) as unknown as ChatFile,
    })
    listen.make('s', 'm')
    await listen.idle()
    const [one] = listen.list('s')
    for (const line of spoken) expect(line).not.toMatch(/[{}<>`]|Here is|Let me/)
    if (kind === 'fence' || kind === 'think' || kind === 'yes' || kind === 'true') expect(spoken).toHaveLength(2)
    else if (!spoken.length) plain(one!.problem)
  }, 5_000)
})

describe('a call of a tool that is not quite right', () => {
  const told = async (tool: string, input: unknown): Promise<string> => {
    writeFileSync(join(w.project, 'a.txt'), 'one\ntwo\nthree\nfour\n')
    w.light = async (s) => (s.results.length || s.order.startsWith('Below is') ? 'Done.' : [[tool, input]])
    const s = await h()['sessions.create']({ kind: 'work', modelId: LIGHT, folder: w.project })
    await h()['sessions.update']({ id: s.id, permission: 'free-in-folder' })
    await w.say(s.id, 'Read the file.')
    return w.lightSeen.findLast((x) => x.results.length)!.results[0]!
  }
  it('says what was wrong when the arguments broke off', async () => { expect(await told('write_file', '{"path":"a.txt","text":"ha')).toContain('not complete') }, 5_000)
  it('understands a tool name with a capital', async () => { expect(await told('Read_file', { path: 'a.txt' })).toContain('three') }, 5_000)
  it('understands or names a number written as a word', async () => { expect(await told('read_file', { path: 'a.txt', from: 'two' })).toMatch(/three|number/i) }, 5_000)
})
