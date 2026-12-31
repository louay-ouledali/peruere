import { describe, expect, it } from 'vitest'
import { pressesOf, typeWith } from '../../src/voice/typing.ts'

/** Reads back what Windows would be given. */
const read = (b: Buffer): string => { let s = ''; for (let at = 0; at < b.length; at += 80) { expect([b.readUInt32LE(at), b.readUInt16LE(at + 8), b.readUInt32LE(at + 12), b.readUInt32LE(at + 52)]).toEqual([1, 0, 4, 6]); expect(b.readUInt16LE(at + 50)).toBe(b.readUInt16LE(at + 10)); s += String.fromCharCode(b.readUInt16LE(at + 10)) } return s }
describe('writing where the cursor is', () => {
  it('presses and lets go of every letter, also of those no keyboard has', () => { expect(read(pressesOf('Grüße, à demain 🙂'))).toBe('Grüße, à demain 🙂') })
  it('never presses Enter, since that would send a message somewhere', () => { expect(read(pressesOf('One.\r\n\r\nTwo.\tThree\n'))).toBe('One. Two. Three ') })
  it('waits until the keys are let go, and sends it in small pieces', async () => {
    let down = 3; const got: Buffer[] = []
    expect(await typeWith('x'.repeat(70), { held: () => down > 0, wait: async () => { down-- }, send: (n, b) => { expect(down).toBeLessThanOrEqual(0); got.push(Buffer.from(b)); return n } })).toBe(true)
    expect(got.map((b) => b.length / 80)).toEqual([32, 32, 6])
  })
  it('says when a key stays down or Windows takes only a part', async () => {
    let sent = 0
    expect(await typeWith('hello', { held: () => true, wait: async () => {}, send: (n) => { sent++; return n } })).toBe(false); expect(sent).toBe(0)
    expect(await typeWith('hello', { held: () => false, wait: async () => {}, send: () => 0 })).toBe(false)
  })
})
