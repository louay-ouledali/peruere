import { describe, expect, it } from 'vitest'
import { voiceSchemas } from '../../src/voice/schemas.ts'

describe('what the window may send', () => {
  const ok = (m: keyof typeof voiceSchemas, v: unknown): boolean => voiceSchemas[m].safeParse(v).success
  it('takes a fifth of a second of sound, and refuses a whole recording at once', () => {
    expect(ok('voice.sound', { id: 'r', sound: Buffer.alloc(6_400).toString('base64') })).toBe(true)
    expect(ok('voice.sound', { id: 'r', sound: 'A'.repeat(4_000_001) })).toBe(false)
  })
  it('refuses fields and ways it does not know', () => {
    expect(ok('voice.set', { language: 'fr' })).toBe(true)
    expect(ok('voice.set', { microphone: null })).toBe(true)
    expect(ok('voice.set', { folder: 'C:\\' })).toBe(false)
    expect(ok('voice.set', { where: 'cloud' })).toBe(false)
    expect(ok('voice.rewrite', { id: 'a', sessionId: 's', way: 'send', text: 'x' })).toBe(false)
    expect(ok('voice.rewrite', { id: 'a', sessionId: 's', way: 'clean', text: '' })).toBe(false)
  })
})
