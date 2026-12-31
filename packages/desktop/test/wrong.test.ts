import { describe, expect, it, vi } from 'vitest'
import { wrong } from '../src/renderer/src/lib/format.ts'

describe('what went wrong, in words for a person', () => {
  it('never shows what programs say to each other, and keeps it for the log', () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(wrong(new TypeError('Invalid URL'))).toBe('That did not work.')
    expect(wrong(new Error('x.map(...) is not a function'))).toBe('That did not work.')
    expect(wrong(new Error('fetch failed'))).toBe('The internet could not be reached.')
    expect(log).toHaveBeenCalledWith('Invalid URL')
    log.mockRestore()
  })
  it('leaves the sentences of the app as they are', () => {
    for (const words of ['This is a recording. The app does not copy the voice of a person from one. It takes a Kokoro voice file (.bin).', 'Download the engine first.', 'Git says: rejected']) expect(wrong(new Error(words))).toBe(words)
  })
})
