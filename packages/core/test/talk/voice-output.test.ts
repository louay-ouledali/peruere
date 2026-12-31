import { expect, it } from 'vitest'
import { HEART_VOICE } from '@app/shared'
import type { Speaker, SpeakerFiles } from '../../src/talk/speaker.ts'
import { VoiceOutput } from '../../src/talk/voice-output.ts'

const files: SpeakerFiles = { model: 'model', voice: 'style', letters: 'letters', words: ['gold', 'silver'], ears: 'ears' }
const speaker = (label: string, pcm: number, events: string[], fail = false): Speaker => ({
  start: async () => { events.push(`${label}:start`) },
  say: async () => { events.push(`${label}:say`); if (fail) throw new Error('Bad voice.'); return Int16Array.of(pcm) },
  hear: async () => [],
  stop: async () => { events.push(`${label}:stop`) },
})

it('keeps the previous voice through a failed first sentence and releases it after a replacement speaks', async () => {
  const events: string[] = [], problems: (string | undefined)[] = []
  const engines = [speaker('first', 2, events), speaker('broken', 3, events, true), speaker('next', 4, events)]
  const heart = speaker('Heart', 1, events)
  const output = new VoiceOutput({ speaker: () => engines.shift()!, files: () => files, heart: async () => heart, problem: (problem) => problems.push(problem) })
  expect(await output.say(HEART_VOICE, 'Hello.', 1)).toEqual(Int16Array.of(1))
  expect(await output.say('first', 'Hello.', 1)).toEqual(Int16Array.of(2))
  expect(await output.say('broken', 'Hello.', 1)).toEqual(Int16Array.of(2))
  expect(await output.say('next', 'Hello.', 1)).toEqual(Int16Array.of(4))
  expect(events).toEqual(['Heart:say', 'first:start', 'first:say', 'broken:start', 'broken:say', 'broken:stop', 'first:say', 'next:start', 'next:say', 'first:stop'])
  expect(problems).toContainEqual(expect.stringContaining('Bad voice.'))
  await output.release()
  expect(events.at(-1)).toBe('next:stop')
})
