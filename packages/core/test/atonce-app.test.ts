import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LIGHT, world, type World } from './mix/helpers.ts'
import { stage, type Stage } from './talk/stage.ts'
import { wantsTitle } from '../src/sessions/title.ts'

describe('easy requests', () => {
  let w: World
  beforeEach(async () => { w = await world() })
  afterEach(() => w.close())
  const chat = (more = {}) => w.service.handlers['sessions.create']({ kind: 'chat', modelId: LIGHT, ...more })

  it('are answered by the app without a model', async () => {
    const s = await chat()
    await w.say(s.id, "What's 17 % of 240?")
    expect(w.last(s.id)).toMatchObject({ state: 'done', text: expect.stringContaining('40.8') })
    await w.say(s.id, 'What time is it?'); expect(w.last(s.id).text).toMatch(/^It is \d\d:\d\d\.$/)
    expect(w.lightSeen).toEqual([])
  })
  it('keep the name a chat has, wake no model for one, and are signed by nobody', async () => {
    const h = w.service.handlers, s = await chat(), none = w.service.sessions.create({ kind: 'chat', modelId: null })
    await h['sessions.update']({ id: s.id, title: 'My name for it' })
    await w.say(s.id, 'What time is it?'); expect(w.service.sessions.get(s.id).title).toBe('My name for it')
    expect(w.last(s.id).modelId).toBe('')
    await h['chat.send']({ sessionId: none.id, text: 'What time is it?' }); await expect.poll(() => w.last(none.id).text).toMatch(/^It is/)
    expect(w.service.sessions.get(none.id).title).toBe('What time is it?')
    const all = w.service.log.ofSession(none.id); expect(wantsTitle(all, all)).toBe(false)
    expect(w.lightSeen).toEqual([])
  })
  it('look at the computer with the same tool a model has', async () => {
    const s = await chat()
    await w.say(s.id, 'How much RAM is free?')
    expect(w.last(s.id).steps![0]!.calls[0]).toMatchObject({ tool: 'computer_now', state: 'done' }); expect(w.lightSeen).toEqual([])
  })
  it('set a timer, with its countdown beside the chat, and a model that comes later knows of it', async () => {
    const s = await chat()
    await w.say(s.id, 'Set a timer for 10 minutes')
    expect(w.last(s.id).text).toBe('Timer set for 10 minutes.')
    expect(w.service.schedules.list()).toHaveLength(1)
    expect(w.service.beside.parts(s.id)).toEqual([expect.objectContaining({ part: expect.objectContaining({ live: expect.objectContaining({ kind: 'countdown' }) }) })])
    w.light = async () => 'Ten minutes, it runs.'
    await w.say(s.id, 'Did you really start it, and for how long did I ask?')
    expect(JSON.stringify(w.lightSeen.at(-1)!.turns)).toContain('Set: \\"Timer: 10 minutes\\"')
  })
  it('change a colour, which can be taken back', async () => {
    const s = await chat(), h = w.service.handlers, was = w.service.preferences.all().theme.accent
    await w.say(s.id, 'Make the app blue')
    expect(w.last(s.id).text).toContain('Lapis'); expect(w.service.preferences.all().theme.accent).toBe('lapis')
    const [one] = await h['steer.list']({ sessionId: s.id })
    expect(w.last(s.id).steps![0]!.calls[0]!.id).toBe(one!.callId)
    await h['steer.back']({ id: one!.id }); expect(w.service.preferences.all().theme.accent).toBe(was)
    await w.say(s.id, 'Make the app blue'); await w.say(s.id, 'Make the app blue')
    expect(w.last(s.id)).toMatchObject({ state: 'done', text: 'It is set like that already.' }); expect(w.lightSeen).toEqual([])
  })
  it('go to the model in a project, with a file, and where nothing may be left behind', async () => {
    const p = await w.service.handlers['sessions.create']({ kind: 'work', modelId: LIGHT, folder: w.project })
    await w.say(p.id, 'What time is it?'); expect(w.lightSeen).toHaveLength(1)
    const s = await chat({ unkept: true })
    await w.say(s.id, 'Set a timer for 10 minutes'); expect(w.lightSeen).toHaveLength(2); expect(w.service.schedules.list()).toEqual([])
  })
})

describe('easy requests while talking', () => {
  let s: Stage
  afterEach(() => s.close())
  it('are said by the app', async () => {
    s = stage(); await s.start(); s.say('What is twelve times twelve?')
    await s.until(() => s.pieces.some((p) => p.text.includes('144')))
    expect(s.events().filter((e) => e.type === 'answer.step')).toEqual([])
  })
})
