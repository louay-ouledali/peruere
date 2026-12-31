/** Made-up chats for the two types, to look at the screens for them. Nothing is asked of a model. */
import type { EventBody } from '@app/shared'
import type { Service } from '../../core/src/service.ts'

const TASK = `Compare the three offers for a heat pump in the table below and say which one suits an old house best.

The house was built in 1962 and has 140 square metres on two floors. The roof was insulated in 2015, the walls were not. The radiators are the old ones, and the water in them is at 60 degrees on cold days. The gas bill was 2,900 euros last year for 24,000 kWh.

Offer 1: air to water, 9 kW, 27,400 euros, with new radiators in four rooms.
Offer 2: air to water, 12 kW, 23,900 euros, without new radiators.
Offer 3: ground source, 10 kW, 41,200 euros, with the drilling.

For each one work out what the heating costs in a year at 0.31 euros per kWh, with a fair guess for how well it runs at 55 degrees. Look up which help from the state counts for a house like this one, and take it off the price. Say how long each needs until it has paid for itself.

Write a table first, then five sentences in plain words. Say what you had to guess. If something important is missing, put it at the end as a question, and don't stop because of it.`
const stats = { readTokens: 900, cachedTokens: 200, writtenTokens: 300, readPerSecond: 900, writePerSecond: 60, seconds: 6 }

export function types(s: Service, folder: string, /** Nobody works in this one. */ free: string): { first: string; other: string; asks: string; work: string; folder: string; free: string } {
  const make = (kind: 'chat' | 'work', title: string, at?: string): string => { const { id } = s.sessions.create({ kind, ...(at ? { folder: at } : {}) }); s.sessions.update(id, { title }); return id }
  const put = (id: string, ...all: EventBody[]): void => { for (const e of all) s.log.append(id, e) }
  const ask = (id: string, n: number, text: string, by?: { id: string; title: string }): EventBody[] => [{ type: 'message.user', messageId: `u${n}${id}`, text, from: by ? 'chat' : 'window', ...(by ? { by } : {}) }, { type: 'answer.started', messageId: `a${n}${id}`, modelId: 'm1', effort: 'low' }]
  const end = (id: string, n: number, text: string): EventBody => ({ type: 'answer.done', messageId: `a${n}${id}`, text, thinking: '', stats })
  const step = (id: string, n: number, callId: string, tool: string, input: object, summary: string, needsYou: boolean, why?: string): EventBody[] => [{ type: 'answer.step', messageId: `a${n}${id}`, text: '', thinking: '', calls: [{ callId, tool, input: JSON.stringify(input) }] }, { type: 'tool.asked', messageId: `a${n}${id}`, callId, tool, input, risk: needsYou ? 'risky' : 'read', summary, needsYou, ...(why ? { why } : {}) }] as EventBody[]

  make('work', 'Tidy the holiday photos', folder)
  const work = make('work', 'Find a train to Lyon')
  put(work, ...ask(work, 1, 'Find a train to Lyon on Friday evening.'), end(work, 1, 'There is one at 18:04 that arrives at 21:58. I stopped before the booking.'))
  const first = make('chat', 'Heating for the old house'), other = make('chat', 'Three heat pumps compared'), from = { id: first, title: 'Heating for the old house' }, to = { id: other, title: 'Three heat pumps compared' }
  put(other, ...ask(other, 1, TASK, from), end(other, 1, 'Offer 1 suits the house best. The new radiators let it run with cooler water, and that saves more than they cost.'))
  put(first, ...ask(first, 1, 'Compare my three offers in a chat of its own.'), ...step(first, 1, 'began', 'start_chat', { title: to.title, task: TASK, kind: 'chat', folder: null, modelName: 'Small' }, `Begin another chat: ${to.title}`, true), { type: 'tool.answered', callId: 'began', decision: 'once', by: 'user' }, { type: 'tool.done', callId: 'began', ok: true, output: 'It has begun.', session: to }, end(first, 1, 'It works on them now, next to this chat.'))
  put(first, ...ask(first, 2, 'Compact your memory please.'), ...step(first, 2, 'short', 'compact_memory', {}, 'Shorten its memory', false), { type: 'session.notes', messageId: `a2${first}`, step: 1, text: 'The user heats an old house with gas and has three offers for a heat pump. Another chat compares them.', kept: 0, asked: true }, { type: 'tool.done', callId: 'short', ok: true, output: 'Done.' }, end(first, 2, 'Done. I kept the facts about your house and the three offers.'))
  const gone = make('chat', 'Words for the invitation')
  put(gone, ...ask(gone, 1, 'Write an invitation for forty people, warm and short.', { id: 'gone', title: 'Plan the summer party' }), end(gone, 1, 'Come and celebrate with us.'))
  const asks = make('chat', 'Offers for a heat pump')
  put(asks, ...ask(asks, 1, 'Have somebody compare them in the project folder.'), ...step(asks, 1, 'open', 'start_chat', { title: to.title, task: TASK, kind: 'work', folder, modelName: 'Small' }, `Begin another chat: ${to.title}, in the folder ${folder}`, true, 'It begins at once with Small, on this computer, and works by itself next to this one.'))
  return { first, other, asks, work, folder, free }
}
