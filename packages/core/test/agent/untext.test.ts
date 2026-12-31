import { describe, expect, it } from 'vitest'
import { understand } from '../../src/agent/tools.ts'

const read = (name: string, input: unknown): unknown => understand(name, JSON.stringify(input), [name]).input

describe('what comes as one text', () => {
  it('becomes a list, split at commas and lines, and words also at spaces', () => {
    expect(read('look_in_mine', { words: 'platform boat' })).toEqual({ words: ['platform', 'boat'] })
    expect(read('look_in_mine', { words: 'ferry,\nboat, ' })).toEqual({ words: ['ferry', 'boat'] })
  })
  it('becomes a number or a yes', () => {
    expect(read('read_file', { path: 'a.txt', from: '3' })).toMatchObject({ path: 'a.txt', from: 3 })
  })
  it('stays an error when it can not be read so', () => {
    expect(() => read('look_in_mine', { words: '' })).toThrow('The input is not right')
    expect(() => read('look_in_mine', {})).toThrow('words')
  })
})

describe('a field with a name close to its own', () => {
  const read = (tool: string, input: object, names = [tool]): unknown => understand(tool, JSON.stringify(input), names).input
  it('is taken for it', () => {
    expect(read('get_model', { model_name: 'Gemma 4 12B' })).toEqual({ name: 'Gemma 4 12B' })
    expect(read('get_model', { model: 'Gemma 4 12B' })).toEqual({ name: 'Gemma 4 12B' })
    expect(read('open_page', { pageName: 'store' })).toEqual({ page: 'store' })
  })
  it('is not guessed when several could be meant, or when nothing is missing', () => {
    expect(() => read('get_model', { model: 'Gemma', version: '12B' })).toThrow('The input is not right')
    expect(read('get_model', { name: 'Gemma', model: 'Other' })).toEqual({ name: 'Gemma' })
  })
})
