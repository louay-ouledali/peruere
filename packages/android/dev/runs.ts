import type { EventBody, Research } from '@app/shared'
import type { Service } from '../../core/src/service.ts'

/** A research at each point where the user sees something else. Only for looking at the screens: nothing is searched. */
const TASK = 'Is a heat pump worth it for a house from 1975 in Germany? Compare costs, support and what owners report.'
const ASKED = ['What does an air to water heat pump cost with installation in Germany in 2026?', 'How much support does the state pay, and who gets it?', 'How do running costs compare with a new gas heating?', 'Which old houses are suitable without new radiators?', 'What do owners report after the first winters?']
const CHAPTERS = ['What it costs to buy', 'What the state pays', 'What it costs to run', 'Which houses fit', 'What owners report']
const PAGES = [['ise.fraunhofer.de', 'Field tests of heat pumps in existing buildings'], ['kfw.de', 'Heating support for private people'], ['verbraucherzentrale.de', 'Heat pump: what it costs and when it pays off'], ['co2online.de', 'Heat pumps in old houses'], ['bdew.de', 'What heating costs in old buildings']].map(([site, title], i) => ({ n: i + 1, title: title!, address: `https://www.${site}/page`, site: site! }))
const REPORT = `# Is a heat pump worth it for a house from 1975?

## Summary

For most houses of this age it is, as long as the water in the radiators stays below 55 degrees [1]. The support decides how long it takes until the money is back [2, 3].

## What it costs to buy

With installation, offers lie between 27,000 and 40,000 euros [3]. The pump itself is less than half of that [3].

| Part | From | To |
| --- | --- | --- |
| Heat pump | 9,000 € | 16,000 € |
| Installation | 8,000 € | 14,000 € |
| New radiators | 0 € | 6,000 € |

## What the state pays

The basic support is 30 percent, and it can go up to 70 percent for people with a low income [2].

## What it costs to run

At an average factor of 3.1 one kilowatt hour of heat costs about 9 cents [1, 5].

## Which houses fit

A test helps: turn the water down to 55 degrees on a cold day. If it stays warm, the house is ready [4].

## What owners report

Most are content. The ones who are not name noise and bad planning [4].

## What stayed open

- Little was found about this: ${ASKED[1]}

## Sources

${PAGES.map((x) => `- [${x.n}] ${x.title}, ${x.site}`).join('\n')}`

const questions = (...at: [Research['questions'][number]['state'], number, number][]): Research['questions'] => ASKED.map((text, i) => ({ id: `q${i}`, text, state: at[i]?.[0] ?? 'waiting', pages: at[i]?.[1] ?? 0, notes: at[i]?.[2] ?? 0 }))
const ALL = questions(['done', 6, 14], ['thin', 3, 1], ['done', 5, 9], ['done', 6, 11], ['done', 5, 8]), HALF = questions(['done', 6, 14], ['thin', 3, 1], ['working', 2, 3])
export const runs: Record<string, { title: string; research: Partial<Research>; end?: 'stopped' | 'failed' | 'done' }> = {
  asks: { title: 'Heat pump, a question', research: { state: 'needs-you', phase: 'task', asks: ['Do you own the house, or do you rent it?', 'Which heating is in it now, and how old is it?', 'Is there a sum you don’t want to go beyond?'] } },
  plan: { title: 'Heat pump, the plan', research: { state: 'needs-you', phase: 'plan', questions: questions() } },
  read: { title: 'Heat pump, reading', research: { phase: 'read', doing: 'Reading verbraucherzentrale.de', questions: HALF, pagesRead: 11, sourcesUsed: 8, secondsLeft: 1_500, wishes: ['leave out hybrid heating'] } },
  write: { title: 'Heat pump, writing', research: { phase: 'write', doing: 'Writing: What the state pays', questions: ALL, pagesRead: 25, sourcesUsed: 19, secondsLeft: 420, sections: CHAPTERS.map((title, i) => ({ title, done: i < 1 })) } },
  paused: { title: 'Heat pump, paused', research: { state: 'paused', phase: 'read', questions: HALF, pagesRead: 11, sourcesUsed: 8, secondsLeft: 1_500 }, end: 'stopped' },
  failed: { title: 'Heat pump, stopped', research: { state: 'paused', phase: 'read', questions: HALF, pagesRead: 11, sourcesUsed: 8, secondsLeft: 1_500 }, end: 'failed' },
  report: { title: 'Heat pump, the report', research: { state: 'done', phase: 'check', questions: ALL, pagesRead: 25, sourcesUsed: 19, secondsLeft: 0, wishes: ['leave out hybrid heating'], sections: CHAPTERS.map((title) => ({ title, done: true })) }, end: 'done' },
}
/** Puts one of them into a chat of its own and gives back its title. */
export function begin(service: Service, name: string): string {
  const { title, research, end } = runs[name]!, { id } = service.sessions.create({ kind: 'chat' }), messageId = `run-${name}`
  service.sessions.update(id, { title })
  const events: EventBody[] = [
    { type: 'message.user', messageId: `${messageId}-task`, text: TASK, from: 'window' }, { type: 'answer.started', messageId, modelId: 'm1', effort: 'low' },
    { type: 'research.changed', messageId, research: { task: TASK, size: 'normal', state: 'working', phase: 'read', questions: [], pagesRead: 0, sourcesUsed: 0, wishes: [], secondsLeft: null, ...research } },
    ...(end === 'stopped' ? [{ type: 'answer.stopped' as const, messageId, text: '', thinking: '' }] : []),
    ...(end === 'failed' ? [{ type: 'answer.failed' as const, messageId, text: '', error: 'The model stopped because the computer is nearly out of memory.' }] : []),
    ...(end === 'done' ? [{ type: 'answer.done' as const, messageId, text: REPORT, thinking: '', stats: { seconds: 2_940, readTokens: 182_000, cachedTokens: 60_000, writtenTokens: 21_000, readPerSecond: 640, writePerSecond: 21, webAsked: ['Wikipedia'], webOpened: ['ise.fraunhofer.de', 'kfw.de', 'co2online.de'] }, web: { sources: PAGES, cards: [] } }] : []),
  ]
  for (const e of events) service.log.append(id, e)
  return title
}
