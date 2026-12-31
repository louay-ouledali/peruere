import { describe, expect, it } from 'vitest'
import { cleanSpeech, heardNothing, plainMarks } from '../../src/talk/heard.ts'
import { names } from '../../src/talk/names.ts'

const hints = names(['Gemma-4-12B-it-Q4_K_M', 'Muse Glimmer 30B'], ['Ben'])

describe('what the ear writes where nobody said anything', () => {
  it('is nothing', () => {
    for (const text of ['嗯。', '嗯嗯，啊。', 'Um.', 'Uh, hm...', '。', 'Peruere, Claude, model shop, Store, Models, Connectors, ...', 'Peruere, Claude, model shop, Store, Models, Connectors, Cloud models, LoRAs, Bots, Settings.', 'you you you you you']) expect([text, heardNothing(text, hints)]).toEqual([text, true])
  })
  it('leaves what a person says', () => {
    const said = [
      'Hello.', 'Yes.', 'No, no, no.', 'Open for me the um store.', 'Store and Models', 'Store, Models, and then the settings please.',
      'At what percentage is the download?', 'Which programs are open?', 'Um, can you clear your memory?', 'Go back to the conversation view.',
      'Compare Peruere, Claude and the other models for me.', '嗯，今天天气怎么样？',
    ]
    for (const text of said) expect([text, heardNothing(text, hints)]).toEqual([text, false])
  })
  it('cleans fillers and repetitions in running speech', () => {
    expect(cleanSpeech('Um, open open the, uh, side menu.')).toBe('open the side menu.')
    expect(cleanSpeech('The album opened. Work. Work.')).toBe('The album opened. Work. Work.')
  })
  it('gets the marks of its own letters', () => {
    expect(plainMarks('hello。')).toBe('hello.')
    expect(plainMarks('Yes，open it！Why？')).toBe('Yes, open it! Why?')
    expect(plainMarks('今天天气怎么样？')).toBe('今天天气怎么样？')
  })
})
