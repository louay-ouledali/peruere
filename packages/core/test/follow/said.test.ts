import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FIRST_BOT, type BotInput } from '@app/shared'
import { LIGHT, world, type World } from '../mix/helpers.ts'

/** What the user says about an appointment in the chat with the bot. */
const NEW: BotInput = { name: 'Robin', line: '', character: 'You are brief.', modelId: null, effort: null, speed: null, tools: ['web'], memory: 'own', permission: 'read-only', quiet: null, reads: [] }
let w: World
const h = (): World['service']['handlers'] => w.service.handlers
beforeEach(async () => { w = await world(); w.light = async () => 'DONE' })
afterEach(async () => { await w.close() })

describe('what came out of an appointment, said in the chat', () => {
  it('stands there like a question and its answer, and in what the bot follows', async () => {
    const s = await h()['sessions.create']({ kind: 'chat', modelId: LIGHT }), f = await h()['follow.add']({ botId: FIRST_BOT, title: 'The offer' })
    expect(await h()['follow.heard']({ id: f.id, words: 'They want a sheet with the prices.', sessionId: s.id })).toEqual({ says: '' })
    await w.idle(s.id)
    const said = (await h()['sessions.messages']({ id: s.id })).map((m) => [m.role, m.text])
    expect(said[0]).toEqual(['user', 'They want a sheet with the prices.'])
    expect(said[1]![0]).toBe('assistant')
    expect(said[1]![1]).toMatch(/^Noted for “The offer”/)
    expect((await h()['follow.list']({}))[0]!.sources.some((x) => x.kind === 'words')).toBe(true)
  })
  it('is refused in the chat of another bot, and nothing is written there', async () => {
    const b = await h()['bots.add'](NEW), s = await h()['sessions.create']({ kind: 'chat', modelId: LIGHT, botId: b.id }), f = await h()['follow.add']({ botId: FIRST_BOT, title: 'The offer' })
    expect(() => h()['follow.heard']({ id: f.id, words: 'Fine.', sessionId: s.id })).toThrow('another bot')
    expect(await h()['sessions.messages']({ id: s.id })).toEqual([])
  })
})
