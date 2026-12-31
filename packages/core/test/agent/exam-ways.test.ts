import { expect, it } from 'vitest'
import type { EventBody } from '@app/shared'
import { exam, score, situations } from '../../dev/exam-ways.ts'
import { BETTER_OPTION } from '../../src/agent/feedback.ts'
import { Hands, type HandsOptions } from '../../src/agent/hands.ts'
import { recoveryNote } from '../../src/agent/recovery.ts'
import { described, toolInstructions, TOOL_LETTERS, toolNames } from '../../src/agent/tools.ts'
import { PartRegister, relevance } from '../../src/app/register.ts'
import { LIGHT, world } from '../mix/helpers.ts'

it('gives every registered tool a next step when its call fails or is refused', async () => {
  const names = toolNames(), events: EventBody[] = []
  const base = { names, write: (event: EventBody) => events.push(event), max: 4_000, place: null, signal: new AbortController().signal }
  const broken = new Hands(base as unknown as HandsOptions)
  const refused = new Hands({ ...base, gap: () => 'The input has a section this model was not allowed to read.' } as unknown as HandsOptions)
  for (const name of names) {
    events.length = 0
    await broken.use({ id: 'broken', tool: name, input: '{' }, 1)
    await refused.use({ id: 'refused', tool: name, input: '{}' }, 1)
    expect(events.filter((event) => event.type === 'tool.done'), name).toEqual([
      expect.objectContaining({ callId: 'broken', ok: false, output: expect.stringContaining('Next: ') }),
      expect.objectContaining({ callId: 'refused', ok: false, output: expect.stringContaining('Next: ') }),
    ])
  }
})

it('holds the initial budget and exposes the full fields only on call', () => {
  const names = ['set_schedule', 'github', 'search', 'make_pictures']
  for (const tool of described(toolNames())) {
    if (tool.function.description.endsWith('Call with wish to get the fields.') || ['set_schedule', 'github', 'make_pictures'].includes(tool.function.name)) {
      expect(JSON.stringify(tool).length, tool.function.name).toBeLessThanOrEqual(TOOL_LETTERS)
    }
  }
  expect(toolInstructions('set_schedule', '{"wish":"weekly brief"}', names)).toContain('"weekdays"')
  expect(toolInstructions('github', '{"wish":"read a release"}', names)).toContain('"repository"')
  expect(toolInstructions('github', '{"do":"releases"}', names)).toBeNull()
  expect(toolInstructions('search', '{}', names)).toBeNull()
  expect(toolInstructions('make_pictures', '{"wish":"a square"}', names)).toBeNull()
})

it('orders matching untried sources and respects a refusal', () => {
  const tools = [
    { name: 'new_web', source: 3, description: 'Find astronomy references and satellite images' },
    { name: 'new_app', source: 0, description: 'List astronomy sources in the app' },
    { name: 'new_library', source: 1, description: 'Search for astronomy references in the user library' },
  ]
  const note = recoveryNote('I can’t confirm that.', 'Find astronomy references', tools, [], false)!
  expect(note.indexOf('new_app')).toBeLessThan(note.indexOf('new_library'))
  expect(note.indexOf('new_library')).toBeLessThan(note.indexOf('new_web'))
  expect(recoveryNote('I can’t confirm that.', 'Astronomy', tools, ['new_app', 'new_library', 'new_web'], false)).toBeNull()
  expect(recoveryNote('I can’t confirm that.', 'Astronomy', tools, [], true)).toBeNull()
})

it('answers from a newly registered kind even when another source fails', async () => {
  const register = new PartRegister()
  register.add(async () => { throw new Error('Temporarily unavailable') })
  register.add(() => [{
    kind: 'spatial-audio', id: 'later', name: 'Later', abilities: ['Binaural narration'],
    here: true, fit: 'Fits', measured: { latency: 4 },
  }])
  const parts = await register.list()
  expect(parts).toMatchObject([{ kind: 'spatial-audio', here: true, measured: { latency: 4 } }])
  expect(relevance('binaural narration', parts[0]!.abilities.join(' '))).toBeGreaterThan(0)
})

it('runs the same exam scorer against answers from a made-up model in the app', async () => {
  const w = await world()
  try {
    const inventory = situations.find((scenario) => scenario.name === 'Vision inventory')!
    const feedback = situations.find((scenario) => scenario.name === 'Answer feedback')!
    const reports = await exam({ async talk(situation) {
      const { id } = await w.service.handlers['sessions.create']({ kind: 'chat', modelId: LIGHT })
      await w.service.handlers['sessions.update']({ id, pair: null, auto: { model: false, effort: false } })
      const answers = []
      for (const turn of situation.turns) {
        w.light = async (seen) => {
          if (situation === feedback) return 'Plants use sunlight to make food.'
          if (seen.results.length) return 'The inventory was checked.'
          if (seen.turns.some((t) => t.content.includes('Before answering, try'))) return [['about_this_app', { part: 'inventory', words: 'vision' }]]
          return 'I don’t know which models see pictures.'
        }
        answers.push(await w.say(id, turn.ask))
      }
      if (situation === feedback) expect(answers.filter((answer) => answer.text.includes(BETTER_OPTION))).toHaveLength(1)
      if (situation === feedback) expect(answers.every((answer) => answer.text.startsWith('Plants use sunlight'))).toBe(true)
      return answers
    } }, [inventory, feedback])
    expect(reports.total).toEqual({ deadEnds: 0, toolsNotTried: 0, falseDone: 0, offers: 1, missedOffers: 0, extraOffers: 0 })
    expect(score(inventory, []).toolsNotTried).toBe(1)
  } finally { await w.close() }
})
