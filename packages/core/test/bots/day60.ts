/** A played bot over 60 made-up days: a job every morning, talks, things it follows and what it wrote down. */
import { DatabaseSync } from 'node:sqlite'
import type { Followed, Message, Session } from '@app/shared'
import { Memory } from '../../src/memory/memory.ts'
import type { Before } from '../../src/bots/recall.ts'

const day = (n: number): string => new Date(Date.UTC(2026, 9, 31 + n, 9)).toISOString()
export const NOW = new Date(day(60))
export const QUESTION = 'What do I still need for the spring offer?'
const chat = (n: number, title: string, asked: string, said: string, schedule?: string): Before => ({
  session: { title, updatedAt: day(n), ...(schedule ? { schedule } : {}) } as Pick<Session, 'title' | 'updatedAt' | 'schedule'>,
  messages: [{ role: 'user', text: asked, ...(schedule ? { schedule } : {}) }, { role: 'assistant', state: 'done', text: said }] as unknown as Message[],
})
/** The newest first. */
export function chats(): Before[] {
  const all: Before[] = []
  for (let n = 1; n <= 60; n++) all.push(chat(n, 'Morning briefing', 'Say what is on today.', `Good morning. Nothing special on day ${n}, two mails and clear weather.`, 'morning'))
  const talks: [number, string, string, string][] = [
    [8, 'The price list', 'The price of a lamp is 40 euros for now.', 'Noted, 40 euros a lamp.'], [12, 'Stand at the fair', 'The fair stand is booth B7.', 'Booth B7 it is.'],
    [33, 'Spring offer', 'The spring offer goes to the Weber hotel first.', 'The Weber hotel gets it first.'], [41, 'Delivery', 'Delivery now takes three weeks, say that in every offer.', 'Three weeks, in every offer.'],
    [47, 'Photos', 'Use the photos of the oak series in the spring offer.', 'The oak series photos.'], [52, 'Discount', 'For the spring offer the discount is 8 percent.', '8 percent for the spring offer.'],
    [55, 'Supplier call', 'The new glass supplier is Corvin and Sons.', 'Corvin and Sons for the glass.'], [58, 'Holiday', 'I am away from 4 to 11 January.', 'Away 4 to 11 January, noted.'],
    [59, 'Recipe', 'Give me something quick for dinner.', 'Pasta with lemon.'],
  ]
  for (const [n, title, asked, said] of talks) all.push(chat(n, title, asked, said))
  return all.sort((a, b) => b.session.updatedAt.localeCompare(a.session.updatedAt))
}
const thing = (title: string, due: number, open: string[], done: string[] = []): Followed => ({ id: title, botId: 'first', title, due: day(due).slice(0, 10), state: 'on', next: '', points: [...open.map((text) => ({ text, state: 'open' })), ...done.map((text) => ({ text, state: 'done' }))] }) as unknown as Followed
export function follows(): Followed[] {
  return [
    // Finished long ago, and nobody closed them.
    thing('Autumn catalogue', 6, [], ['cover']), thing('Invoice of September', 10, [], ['send it']), thing('Newsletter one', 17, [], ['write it']), thing('Old website text', 21, [], ['shorten']), thing('Tax papers', 25, [], ['collect']), thing('Window display', 30, [], ['order foil']),
    thing('Spring offer', 66, ['price of the new shade', 'delivery times']), thing('Fair in February', 75, ['book the van']), thing('Year end stocktaking', 62, ['count the glass']), thing('Insurance renewal', 70, ['sign the form']), thing('Website photos', 90, ['photograph the desk lamp']),
  ]
}
/** What it wrote down, in the order of the days. `by` is who wrote it. Numbers don't move the order: each gets the next one. */
const FACTS: [number, 'user' | 'ai', string][] = [
  [2, 'user', 'My name is Robin and I sell lamps.'], [4, 'ai', 'The weekly team meeting is on Monday.'], [5, 'ai', 'The price of the desk lamp is 40 euros.'], [6, 'ai', 'The spring offer must be sent by 15 February.'], [7, 'user', 'Always write to customers in a friendly, short way.'],
  [9, 'ai', 'The showroom opens at 10.'], [11, 'ai', 'Delivery takes 2 weeks.'],
  ...Array.from({ length: 90 }, (_, i): [number, 'ai', string] => [12 + Math.floor(i / 3), 'ai', `Note ${i}: the customer asked about colour sample number ${100 + i} once.`]),
  [38, 'ai', 'The weekly team meeting is on Thursday.'], [44, 'ai', 'The price of the desk lamp is 45 euros.'], [45, 'ai', 'Delivery takes 3 weeks.'], [46, 'ai', 'The spring offer must be sent by 31 January.'], [50, 'ai', 'The showroom opens at 9.'],
  [51, 'user', 'The accountant is called Mrs Adler.'], [53, 'ai', 'The spring offer is for hotels and restaurants.'],
]
export function memory(): Memory {
  const m = new Memory({ db: new DatabaseSync(':memory:'), onChange: () => {}, title: () => null, awayByHand: () => false, allAway: () => false })
  const real = Date
  // Each is written on its own day.
  for (const [n, by, text] of FACTS) { const at = day(n); globalThis.Date = class extends real { constructor(...a: []) { super(...(a.length ? a : [at]) as []) } } as DateConstructor; try { m.write({ text, by }) } finally { globalThis.Date = real } }
  return m
}
/** 20 things that matter on day 60, and what no longer holds. */
export const MATTER = ['Robin', 'friendly, short', 'meeting is on Thursday', 'lamp is 45', 'takes 3 weeks', 'by 31 January', 'opens at 9', 'Mrs Adler', 'hotels and restaurants',
  'Weber hotel', 'oak series', '8 percent', 'Corvin', '4 to 11 January', 'price of the new shade', 'delivery times', 'book the van', 'count the glass', 'sign the form', 'photograph the desk lamp']
export const STALE = ['meeting is on Monday', 'lamp is 40', 'takes 2 weeks', 'by 15 February', 'opens at 10', 'Autumn catalogue', 'Invoice of September', 'Newsletter one', 'Old website text', 'Tax papers', 'Window display']
