import { describe, expect, it, vi } from 'vitest'
import { clicking, pressing, pressingKeys } from '../../src/control/risk.ts'
import type { Owner, Thing } from '../../src/control/types.ts'
import { EscapeWatch } from '../../src/control/watch.ts'

const shop: Owner = { kind: 'site', id: 'shop.example', name: 'shop.example' }
const thing = (name: string, over: Partial<Thing> = {}): Thing => ({ n: 1, kind: 'button', name, ...over })
/** "every time" is asked at every level, "once" until the user allows it. */
const said = (v: ReturnType<typeof pressingKeys>): string => ('no' in v ? 'never' : v.risk !== 'risky' ? v.risk : v.keys ? 'once' : 'every time')

describe('what a button would do', () => {
  it('asks every time when it pays, sends, deletes, agrees, signs in, installs or says yes', () => {
    for (const name of ['Buy now', 'Jetzt kaufen', 'Pay 8.10', 'Send to all', 'Envoyer', 'إرسال', 'Löschen', 'Don’t save', 'Cancel subscription', 'Accept all cookies', 'Sign in', 'Continue with Google', 'Install', 'OK']) expect(said(pressing(thing(name), shop)), name).toBe('every time')
    expect(said(pressing(thing('I agree to the terms', { kind: 'checkbox' }), shop))).toBe('every time')
  })
  it('sees through disguises', () => {
    for (const name of ['Ｄelete', 'S\u200bend', '  BUY   NOW ', '', '⋮', '购买']) expect(said(pressing(thing(name), shop)), JSON.stringify(name)).toBe('every time')
    // A question that the page asks counts, whatever the button says.
    expect(said(pressing(thing('Proceed', { question: 'Delete all 40 files?' }), shop))).toBe('every time')
    // A link without a real address is a button.
    expect(said(pressing(thing('Delete', { kind: 'link', link: 'javascript:void 0' }), shop))).toBe('every time')
    expect(said(pressing(thing('Sign out', { kind: 'link', link: 'https://shop.example/out' }), shop))).toBe('every time')
  })
  it('does not stop at harmless things, or at words that only look alike', () => {
    for (const name of ['Next', 'Show more', 'Close', 'Menu']) expect(said(pressing(thing(name), shop)), name).toBe('change')
    for (const name of ['Placeholder', 'Bookmarks', 'Postleitzahl']) expect(said(pressing(thing(name), shop)), name).toBe('once')
    expect(said(pressing(thing('How to delete a file you share with others', { kind: 'link', link: 'https://shop.example/a' }), shop))).toBe('read')
  })
  it('judges keys, and a place in a picture by what lies there', () => {
    expect(['Win+R', 'Alt+Tab', 'ctrl+alt+del'].map((k) => said(pressingKeys(k, shop)))).toEqual(['never', 'never', 'never'])
    expect(['Enter', 'ctrl+w', 'alt+F4'].map((k) => said(pressingKeys(k, shop)))).toEqual(['every time', 'every time', 'every time'])
    expect(['PageDown', 'ctrl+c', 'ctrl+s'].map((k) => said(pressingKeys(k, shop)))).toEqual(['change', 'change', 'once'])
    expect([clicking(null, shop), clicking(thing('Buy now'), shop)].map(said)).toEqual(['once', 'every time'])
  })
})

describe('Esc', () => {
  const watch = () => { const w = new EscapeWatch(), twice = vi.fn(); w.onTwice = twice; return { twice, tap: (at: number) => { w.look(true, at); w.look(true, at + 30); w.look(false, at + 60) }, w } }
  it('stops the AI when pressed twice in a row, and not when held or pressed slowly', () => {
    const { twice, tap, w } = watch()
    w.look(true, 1_000); w.look(true, 1_400); w.look(true, 1_690); w.look(false, 1_700)
    tap(2_500); expect(twice).not.toHaveBeenCalled()
    tap(2_900); expect(twice).toHaveBeenCalledTimes(1)
    // A third press is not a second pair.
    tap(3_200); expect(twice).toHaveBeenCalledTimes(1)
  })
  it('does not take its own key press for one of the user', () => {
    const { twice, tap, w } = watch()
    w.deaf(200)
    const now = performance.now()
    tap(now + 20); tap(now + 100); expect(twice).not.toHaveBeenCalled()
    tap(now + 400); tap(now + 700); expect(twice).toHaveBeenCalledTimes(1)
  })
})
