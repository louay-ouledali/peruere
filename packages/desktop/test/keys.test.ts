import { describe, expect, it, vi } from 'vitest'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} }); vi.stubGlobal('window', { bridge: {} })
const { isPressed, KEYS, pressed } = await import('../src/renderer/src/lib/keys.ts')
const press = (key: string, held = ''): Parameters<typeof pressed>[0] => ({ key, ctrlKey: held.includes('c'), altKey: held.includes('a'), shiftKey: held.includes('s'), metaKey: held.includes('m') })

describe('the keys of the window', () => {
  it('knows each key once', () => { const all = KEYS.flatMap((g) => g.keys.map((k) => k.keys)); expect(new Set(all).size).toBe(all.length) })
  it('takes exactly the keys that are held', () => {
    expect(pressed(press('k', 'c'))?.says).toBe('Find anything'); expect(pressed(press('K', 'c'))?.says).toBe('Find anything'); expect(pressed(press('k'))).toBeUndefined(); expect(pressed(press('k', 'cs'))).toBeUndefined(); expect(pressed(press('k', 'ca'))).toBeUndefined()
    expect(pressed(press('n', 'c'))?.says).toBe('New chat'); expect(pressed(press('N', 'cs'))?.says).toBe('New work'); expect(pressed(press('ArrowUp', 'a'))?.says).toBe('The chat above'); expect(pressed(press('F1'))?.says).toBe('These keys'); expect(pressed(press('n', 'cm'))).toBeUndefined()
  })
  it('finds a sign on keyboards where it needs Shift', () => { expect(pressed(press('.', 'cs'))?.says).toBe('Stop the answer'); expect(pressed(press('.', 'c'))?.says).toBe('Stop the answer'); expect(isPressed('↑', press('ArrowUp'))).toBe(true); expect(isPressed('↑', press('ArrowUp', 's'))).toBe(false) })
  it('leaves alone what the message box does itself', () => { for (const k of ['Enter', 'Tab', 'Escape', '/', '@', 'ArrowUp']) expect(pressed(press(k)), k).toBeUndefined() })
})
