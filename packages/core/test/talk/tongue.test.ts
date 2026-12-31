import { afterEach, describe, expect, it } from 'vitest'
import { pageName, type AppPage } from '@app/shared'
import { spoken, tongueOf, WORDS } from '../../src/talk/tongue.ts'
import { stage, type Stage } from './stage.ts'

describe('the language of the app\'s own sentences', () => {
  let s: Stage | null = null
  afterEach(() => { s?.close(); s = null })

  it('is told from the words', () => {
    for (const [said, tongue] of [['Open the shop', 'en'], ['Goodbye', 'en'], ['Öffne den Laden', 'de'], ['Mach den Shop auf', 'de'], ['Ähm, zeig mir bitte die Einstellungen', 'de'], ['Tschüss', 'de'], ['Ouvre la boutique', 'fr'], ['Euh, montre-moi les réglages', 'fr'], ['Au revoir', 'fr']] as const) expect([said, tongueOf(said)]).toEqual([said, tongue])
    expect(['Okay', 'Store', 'Qwen 3.5', ''].map((t) => tongueOf(t, 'de'))).toEqual(['de', 'de', 'de', 'de'])
  })
  it('has every page in every language, and in English as before', () => {
    const pages = Object.keys(WORDS.en.shown) as AppPage[]
    for (const p of pages) expect(WORDS.en.shown[p].replace(/^Here (?:is|are) /, '')).toBe(`${pageName(p)}.`)
    for (const t of ['de', 'fr'] as const) { expect(Object.keys(WORDS[t].shown)).toEqual(pages); expect(Object.keys(WORDS[t].atDesk)).toEqual(Object.keys(WORDS.en.atDesk)) }
  })
  it('stands on the screen in the language of the one who talks, and is said in English', async () => {
    s = stage(); await s.start(); s.say('Öffne den Laden')
    await s.until(() => s!.pieces.some((p) => p.text === WORDS.en.shown.store))
    expect(s.events().findLast((e) => e.type === 'answer.done')).toMatchObject({ text: WORDS.de.shown.store })
  })
  it('is turned back for the voice, and every other answer is left as it is', () => {
    expect([WORDS.fr.shown.settings, WORDS.de.atDesk.phone!, 'Hier ist der Ball.'].map(spoken)).toEqual([WORDS.en.shown.settings, WORDS.en.atDesk.phone, 'Hier ist der Ball.'])
  })
})
