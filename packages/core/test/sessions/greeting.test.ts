import { afterEach, describe, expect, it } from 'vitest'
import { onlyGreeting } from '../../src/sessions/title.ts'
import { LIGHT, world, type World } from '../mix/helpers.ts'

describe('a chat that begins with a greeting', () => {
  let w: World
  afterEach(() => w?.close())
  it('knows a greeting from a question', () => {
    for (const t of ['hello.', 'Hi!', 'Hey there, how are you?', 'Good morning', 'Guten Tag', '你好', 'Hello, Peruere.']) expect([t, onlyGreeting(t)]).toEqual([t, true])
    for (const t of ['Hello, open the store.', 'Good idea', 'How are you counting this?', 'What does a boat cost?', 'Are you there']) expect([t, onlyGreeting(t)]).toEqual([t, false])
  })
  it('is named after the first message that says more', async () => {
    w = await world()
    const s = await w.service.handlers['sessions.create']({ kind: 'chat', modelId: LIGHT }), title = (): string => w.service.sessions.get(s.id).title
    await w.say(s.id, 'hello.'); expect(title()).toBe('hello.')
    await w.say(s.id, 'Hi again'); expect(title()).toBe('hello.')
    await w.say(s.id, 'What does the boat to Strasbourg cost?'); expect(title()).toBe('What does the boat to Strasbourg cost?')
    await w.say(s.id, 'And the train?'); expect(title()).toBe('What does the boat to Strasbourg cost?')
  })
})
