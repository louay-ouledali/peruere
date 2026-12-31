import { expect, it } from 'vitest'
import type { InstalledModel } from '@app/shared'
import { FRONT } from '../../src/agent/later.ts'
import { lighter, SHORT, slimmed } from '../../src/agent/slim.ts'
import { narrow, USE } from '../../src/engine/few.ts'
import { LIGHT, world, type Seen, type World } from '../mix/helpers.ts'

const say = async (w: World, modelId: string): Promise<Seen> => {
  const s = await w.service.handlers['sessions.create']({ kind: 'chat', modelId })
  await w.service.handlers['sessions.update']({ id: s.id, web: false, services: [], contextTokens: 32_768 })
  await w.say(s.id, 'Hello.')
  return w.lightSeen.at(-1)!
}

const model = (paramsB: number | null): Partial<InstalledModel> => ({ specId: null, name: 'Small', facts: { paramsB } as InstalledModel['facts'] })

const names = (s: Seen): string[] => (s.extras.tools ?? []).map((t) => t.function.name)

it('sends every available app tool up front for 12B and keeps the 4B request in the old form', async () => {
  const w = await world({}, model(11.9))
  try {
    const usual = await say(w, LIGHT), large = await say(w, 'm2')
    const all = usual.extras.tools!
    expect(usual.extras.few).toBe(FRONT)
    expect(narrow(all, usual.extras.few!, usual.extras.late).tools.map((t) => t.function.name)).toContain(USE)
    expect(usual.turns[0]!.content).toContain('Doing things:')
    expect(large.extras.tools).toEqual(slimmed(lighter(all)))
    // A third of what stood there on 30 December was fields that nobody needs in front.
    expect(JSON.stringify(large.extras.tools).length + large.turns[0]!.content.length).toBeLessThan(17_500)
    expect(large.extras.few).toBeUndefined()
    expect(names(large)).not.toContain(USE)
    // The day stands beside the message, so what stands in front is the same tomorrow.
    for (const s of [usual, large]) { expect(s.turns[0]!.content).not.toMatch(/\d{4}-\d{2}-\d{2}|Today is/); expect(s.turns.at(-1)!.content).toContain('(Today is ') }
  } finally { await w.close() }
})

it('sends the same instructions and tools for the catalogued 4B model as for an unknown size', async () => {
  const w = await world({}, model(null))
  try {
    const known = await say(w, LIGHT), unknown = await say(w, 'm2')
    expect(known.turns[0]).toEqual(unknown.turns[0])
    expect(known.extras).toEqual(unknown.extras)
    expect(known.extras.few).toBe(FRONT)
  } finally { await w.close() }
})

it('leaves a large model as it is while its window is small', async () => {
  const w = await world({}, model(11.9))
  try {
    const s = await w.service.handlers['sessions.create']({ kind: 'chat', modelId: 'm2' })
    await w.service.handlers['sessions.update']({ id: s.id, web: false, services: [], contextTokens: 8_192 })
    await w.say(s.id, 'Hello.')
    expect(w.lightSeen.at(-1)!.extras.few).toBe(FRONT)
  } finally { await w.close() }
})

it('keeps an enabled service behind use_tool and decodes its calls', async () => {
  const w = await world({ connect: { fetch: async () => ({ status: 200, text: JSON.stringify({ items: [{ id: { videoId: 'abcdefghijk' }, snippet: { title: 'How rain is made' } }] }), retryAfter: null }), open: (_, key) => ({ connect: async () => {}, close: async () => {}, call: async () => { await key(); return { items: [] } } }) } }, model(11.9))
  try {
    const h = w.service.handlers
    await h['services.key']({ service: 'youtube', key: 'AIza-made-up-key-for-tests' })
    const s = await h['sessions.create']({ kind: 'chat', modelId: 'm2' })
    await h['sessions.update']({ id: s.id, services: ['youtube'], web: false, contextTokens: 32_768 })
    w.light = async (step) => step.results.length ? 'Done.' : [[USE, { name: 'youtube', input: { do: 'search_videos', text: 'rain' } }]]
    const before = w.lightSeen.length
    await w.say(s.id, 'Find a video about rain.')
    const first = w.lightSeen[before]!, next = w.lightSeen[before + 1]!
    expect(names(first)).toContain(USE)
    expect(names(first)).toContain('remind_me')
    expect(names(first)).not.toContain('youtube')
    expect(next.turns.flatMap((t) => t.tool_calls ?? []).map((c) => c.function.name)).toContain(USE)
    expect(w.last(s.id).steps?.flatMap((step) => step.calls)).toEqual(expect.arrayContaining([expect.objectContaining({ tool: 'youtube', output: expect.stringContaining('How rain is made') })]))
  } finally { await w.close() }
})

it.each([0.8, 4, 11.9])('keeps web and memory off with a %sB model', async (paramsB) => {
  const w = await world({}, model(paramsB))
  try {
    w.service.preferences.set({ web: false, remembers: 'off' })
    const seen = await say(w, 'm2')
    for (const name of ['search', 'read_page', 'remember', 'forget']) expect(names(seen)).not.toContain(name)
    if (paramsB === 0.8) {
      expect(seen.turns[0]!.content.startsWith(SHORT)).toBe(true)
      expect(seen.turns[0]!.content.match(/^User: /gm)).toHaveLength(4)
      expect(seen.turns[0]!.content).not.toContain('call search')
    }
  } finally { await w.close() }
})
