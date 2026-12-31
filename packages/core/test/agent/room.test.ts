import { afterEach, beforeEach, expect, it } from 'vitest'
import { narrow } from '../../src/engine/few.ts'
import { tokensOf } from '../../src/research/text.ts'
import { LIGHT, world, type World } from '../mix/helpers.ts'

let w: World
beforeEach(async () => { w = await world() })
afterEach(async () => { await w.close() })

/** What is spent before the first word: the instructions (with the map and the memory) and what the tools say of themselves. */
const spent = (): { words: number; tools: number; count: number; names: string[] } => {
  // What is really sent: the few in front, and one for all others.
  const s = w.lightSeen.at(-1)!, { tools: all, few, late } = s.extras, tools = all && few ? narrow(all, few, late).tools : all ?? []
  return { words: tokensOf(s.turns.filter((t) => t.role === 'system').map((t) => t.content).join('\n')), tools: tools.length ? tokensOf(JSON.stringify(tools)) : 0, count: tools.length, names: tools.map((t) => t.function.name) }
}

/** A model on this computer: what is really sent. Each line stands just above what is reached; only work in the two small memories is high. */
it('how much room the instructions take', async () => {
  const h = w.service.handlers
  for (let i = 0; i < 60; i++) w.file(`part${i}.ts`, Array.from({ length: 12 }, (_, n) => `export function thing${i}of${n}(value: string): string { return value }`).join('\n'))
  for (let i = 0; i < 40; i++) await h['memory.add']({ text: `The user likes thing number ${i} to be done in the short way, and says so often.` })
  const rows: string[] = []
  for (const tokens of [8_192, 16_384, 32_768, 131_072]) {
    for (const what of ['chat', 'work', 'bot alone', 'talk'] as const) {
      const before = w.lightSeen.length
      Object.assign(w.service.engine.status, { contextTokens: tokens })
      if (what === 'bot alone') {
        // A task that runs by itself starts with a memory of 32k, whatever the chats have.
        if (tokens !== 32_768) continue
        const p = await h['schedules.add']({ title: 'Daily', task: 'Tell me about birds', kind: 'chat', folder: null, modelId: LIGHT, effort: 'low', permission: 'ask-risky', web: false, into: 'new', missed: 'skip', when: { kind: 'days', every: 1, start: '2026-12-26', times: ['08:00'] } })
        await h['schedules.run']({ id: p.id })
        await w.until(() => w.lightSeen.length > before)
        await w.idle(w.service.sessions.list(true).find((x) => x.schedule?.id === p.id)!.id)
      } else {
        const s = await w.session(what === 'work' ? 'work' : 'chat', null)
        await h['sessions.update']({ id: s.id, modelId: LIGHT, contextTokens: tokens } as never)
        if (what === 'talk') await w.service.chat.send(s.id, 'Hi', 'voice', [], undefined, undefined, undefined, false); else await w.say(s.id, 'Hi')
        await w.until(() => w.lightSeen.length > before)
        await w.idle(s.id)
      }
      const used = w.service.sessions.list(true).at(0)
      const most = tokens <= 8_192 ? { chat: 30, work: 63, 'bot alone': 30, talk: 29 } : tokens <= 16_384 ? { chat: 16, work: 35, 'bot alone': 16, talk: 15 } : tokens <= 32_768 ? { chat: 8, work: 18, 'bot alone': 6, talk: 8 } : { chat: 3, work: 5, 'bot alone': 3, talk: 3 }
      const x = spent(), share = Math.round(((x.words + x.tools) / tokens) * 100)
      expect.soft(share, `${what} at ${tokens}`).toBeLessThanOrEqual(most[what])
      rows.push(`| ${tokens / 1024}k (${used?.contextTokens}) | ${what} | ${x.words} | ${x.tools} (${x.count}) | ${x.words + x.tools} | ${share} % |`)
    }
  }
  console.log(rows.join('\n'))
  expect(rows.length).toBe(13)
})

it('brings what was left out as soon as it is wanted', async () => {
  // Only for a model elsewhere: one here has the one tool for all others.
  const names = (n: number): string[] => (w.asks().at(n)!.tools ?? []).map((t) => t.function.name)
  const s = await w.session('chat', null)
  await w.service.handlers['sessions.update']({ id: s.id, contextTokens: 8_192 })
  let calls = 0
  w.strong = () => (calls++ ? 'Done.' : [['more_tools', { names: ['make_chart'] }]])
  await w.say(s.id, 'Hi')
  expect(names(-2)).toContain('more_tools'); expect(names(-2)).not.toContain('make_chart')
  expect((w.asks().at(-2)!.tools as unknown as { function: { name: string; description: string } }[]).find((t) => t.function.name === 'more_tools')!.function.description).toContain('make_chart')
  expect(names(-1)).toContain('make_chart')
  // It stays for the rest of the chat, and plain words bring theirs without a detour.
  await w.say(s.id, 'Remind me at five to call')
  expect(names(-1)).toEqual(expect.arrayContaining(['make_chart', 'remind_me']))
})
