import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { ChatFile, Listening } from '@app/shared'
import { Listen, notIn, pitched, turnsOf, wav } from '../../src/listen/listen.ts'
import { world } from '../mix/helpers.ts'

const REPORT = 'The shop in Lisbon sold 240 lamps in November. That is more than in October. The new supplier is Miradouro, and prices stay as they were. Deliveries take 3 days on average, which the owner calls good enough for winter.'
const line = (who: string, says: string): string => JSON.stringify({ who, says })

function make(answers: string[], missing: string | null = null) {
  const said: { text: string; speed: number }[] = [], pushed: Listening[] = [], asked: string[] = []
  let kept: Buffer | null = null
  const listen = new Listen({
    db: new DatabaseSync(':memory:'), onChange: (x) => pushed.push(x), text: () => REPORT, missing: () => missing, speed: () => 1,
    write: async (_s, _system, text) => { asked.push(text); return answers.shift()! },
    say: async (text, speed) => { said.push({ text, speed }); return new Int16Array(24_000) },
    keep: async (_s, name, data) => { kept = data; return { id: 'f', name, bytes: data.length, kind: 'document', from: 'ai' } as unknown as ChatFile },
  })
  return { listen, said, pushed, asked, kept: () => kept! }
}

describe('a report as two voices', () => {
  it('speaks only what stands in the report, and says at which second each line begins', async () => {
    const t = make([
      ['Here it is:', line('Ada', 'How did the shop in Lisbon do?'), line('Noah', 'It sold 240 lamps.'), line('Ada', 'And it earned 9000 euros?'), line('Noah', 'With a supplier called Zanzibar.'), line('Bob', 'Hi')].join('\n'),
      '{"says":"And how long do deliveries take?"}', '{"says":"The supplier is Zanzibar."}',
    ])
    expect(t.listen.make('s', 'm').state).toBe('writing')
    expect(() => t.listen.make('s', 'other')).toThrow('Another one')
    await t.listen.idle()
    const [one] = t.listen.list('s')
    expect(one).toMatchObject({ state: 'done', part: 1, file: { name: 'To listen.wav' } })
    expect(one!.chapters!.map((c) => c.text)).toEqual(['How did the shop in Lisbon do?', 'It sold 240 lamps.', 'And how long do deliveries take?'])
    expect(one!.chapters![0]!.at).toBe(0); expect(one!.chapters![1]!.at).toBeCloseTo(1.35)
    expect(t.asked[1]).toContain('9000'); expect(t.said).toHaveLength(3); expect(t.said[1]!.speed).toBeGreaterThan(t.said[0]!.speed)
    expect(t.kept().subarray(0, 4).toString()).toBe('RIFF'); expect(t.pushed.map((p) => p.state)).toContain('speaking')
  })
  it('says what is needed without a voice, and fails in words when the model writes nonsense', async () => {
    expect(() => make([], 'Download the voice first.').listen.make('s', 'm')).toThrow('Download the voice')
    const t = make(['I would love to!'])
    t.listen.make('s', 'm'); await t.listen.idle()
    expect(t.listen.list('s')[0]).toMatchObject({ state: 'failed', problem: expect.stringContaining('no talk') }); expect(t.said).toEqual([])
  })
  it('checks numbers in any language, and names where large letters tell them apart', () => {
    expect(notIn('It was 1,200 or 3.5 days', 'It was 1200 and 3,5 days')).toEqual([])
    expect(notIn('We met Carla', REPORT)).toEqual(['Carla'])
    expect(notIn('Die Lampe und der Laden', 'Der Laden ist gut und die Lampe auch, das ist nicht alles')).toEqual([])
    expect(turnsOf('nothing')).toEqual([]); expect(pitched(new Int16Array(880), 0.88)).toHaveLength(1_000)
  })
})

describe('its sound among the files of the chat', () => {
  it('is kept by the real store when the app made it, and turned down from outside', async () => {
    const w = await world(), { id } = await w.service.handlers['sessions.create']({ kind: 'chat' }), sound = wav([new Int16Array(4_800)])
    const f = await w.service.files.add(id, 'To listen.wav', sound)
    expect(f).toMatchObject({ kind: 'sound', type: 'audio/wav', opens: true, from: 'ai' })
    expect(w.service.files.whole(f.id).data.equals(sound)).toBe(true)
    await expect(w.service.files.add(id, 'Holiday.wav', sound, undefined, 'here', 'user')).rejects.toThrow('can\'t read')
  })
})
