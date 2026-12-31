import { describe, expect, it } from 'vitest'
import { shownWords, TOOL_WORDS } from '../src/tool-words.ts'

const shown = (text: string, grows = false, work = false): string => shownWords(text, { work, grows })

describe('names of tools in an answer', () => {
  it('become plain words', () => {
    expect(shown('I will use the about_this_app tool.')).toBe('I will use a look at the app.')
    expect(shown('I call `look_back` now, then make_file.')).toBe('I call a look back now, then making a file.')
  })
  it('stay in code, in file names, in work and where they are no tool', () => {
    for (const text of ['```\nabout_this_app()\n```', 'See read_file.ts and src/read_file', 'The my_table column', 'Open the store and search.']) expect(shown(text)).toBe(text)
    expect(shown('about_this_app', false, true)).toBe('about_this_app')
  })
  it('are not shown in half while the answer is written', () => {
    for (const half of ['about_', 'about_this', 'about_this_a']) expect(shown(`I use ${half}`, true)).toBe('I use ')
    expect(shown('a my_tab', true)).toBe('a my_tab')
  })
  it('has plain words without names in them', () => { for (const words of Object.values(TOOL_WORDS)) expect(words).not.toContain('_') })
})
