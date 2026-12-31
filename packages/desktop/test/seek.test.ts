import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { hits, isHit, PAGES, pagesWith, pieces, rowsOf, SETTINGS } from '../src/renderer/src/lib/seek.ts'

const SRC = join(import.meta.dirname, '../src/renderer/src'), NAMES = { look: 'Look', settings: 'General', models: 'Models', computer: 'Computer', team: 'Team' }
describe('finding a setting', () => {
  it('knows only titles that stand on the screen', () => {
    const all = ['screens', 'talk', 'voice'].flatMap((f) => readdirSync(join(SRC, f)).filter((n) => n.endsWith('.tsx') && n !== 'Topics.tsx').map((n) => readFileSync(join(SRC, f, n), 'utf8'))).join('\n')
      // The table of what work may do stands on the page Permissions, and on the phone too.
      + readFileSync(join(SRC, 'ui/Ladder.tsx'), 'utf8')
      // …and the engine's rows are a part of their own on the page Computer.
      + readFileSync(join(SRC, 'ui/EnginePart.tsx'), 'utf8')
    expect(SETTINGS.map(([, title]) => title).filter((t) => !all.includes(t.replace('Peruere', '${BRAND.name}')))).toEqual([])
  })
  it('names no title twice, because the other words are kept by title', () => { expect(new Set(SETTINGS.map(([, t]) => t)).size).toBe(SETTINGS.length) })
  it('lights up every page that has it, with how many there are', () => {
    const ram = pagesWith('ram', NAMES)
    expect(ram.get('settings')).toBe(1); expect(ram.get('computer')).toBe(2); expect(ram.has('team')).toBe(false)
    expect([...pagesWith('dark mode', NAMES).keys()]).toEqual(['look'])
  })
  it('counts the name of a page without a setting for it', () => { expect(pagesWith('comp', NAMES).has('computer')).toBe(true) })
  it('finds nothing for nothing', () => { expect(pagesWith('  ', NAMES).size).toBe(0); expect(hits('', 'a')).toBe(false) })
  it('needs every word, forgives one wrong letter in a long one, and none in a short one', () => {
    expect(hits('screen on', 'Keep the screen on while it works')).toBe(true); expect(hits('screen blue', 'Keep the screen on')).toBe(false)
    expect(hits('permisions', 'Permissions')).toBe(true); expect(hits('micorphone', 'Microphone')).toBe(true); expect(hits('rum', 'RAM')).toBe(false)
  })
  it('takes accents and apostrophes as they come', () => { expect(hits('ais', 'The AI’s browser')).toBe(true); expect(hits('cafe', 'Café')).toBe(true) })
  it('knows a row by its other words', () => { expect(isHit('wallpaper', 'Background of the chats')).toBe(true); expect(isHit('wallpaper', 'Something else')).toBe(false) })
  it('cuts a text at what was typed', () => { expect(pieces('ram', 'Free the RAM')).toEqual(['Free the ', 'RAM', '']); expect(pieces('ram', 'A program')).toEqual(['A program']); expect(pieces('(', 'a')).toEqual(['a']) })
})

it('knows the words people type who do not know what it is called here', () => {
  const all = { ...NAMES, ...Object.fromEntries(Object.keys(PAGES).map((id) => [id, id])) }
  const none = ['dictation', 'storage', 'system prompt', 'own words', 'agent', 'schedule', 'cron', 'plugin', 'invite', 'reset', 'sign out', 'password', 'search engine', 'lora', 'draw', 'email', 'notes', 'internet', 'backup', 'budget', 'hotkey', 'dark mode', 'start over', 'options'].filter((w) => !pagesWith(w, all).size)
  expect(none).toEqual([])
})
it('gives the rows of one page that the words fit', () => {
  expect(rowsOf('theme', 'look')).toEqual(['Theme']); expect(rowsOf('theme', 'voice')).toEqual([]); expect(rowsOf('', 'look')).toEqual([])
})
