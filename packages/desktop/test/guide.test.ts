import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { GUIDE } from '../../core/src/app/guide.ts'
import { SETTINGS, type Topic } from '../src/renderer/src/lib/seek.ts'

/** What the AI says about the app has a word for every place and every entry of the plus, so nothing new is forgotten. */
const PAGES: Record<Topic, string> = { look: 'Look', settings: 'General', voice: 'Voice', permissions: 'Permissions', services: 'Services', models: 'Models', better: 'Improve', connections: 'Cloud models', web: 'Web', computer: 'Computer', memory: 'Memory', bots: 'Bots', programs: 'Programs', ready: 'Ready', phone: 'Phone', team: 'Team', loras: 'Pictures', voices: 'Voices', schedules: 'Bots', store: 'Store' }
const source = (p: string): string => readFileSync(join(import.meta.dirname, '../src/renderer/src', p), 'utf8')

describe('the guide of the app', () => {
  it('names every page that a setting is found on', () => {
    expect([...new Set(SETTINGS.map(([page]) => page))].filter((p) => !GUIDE.includes(PAGES[p]))).toEqual([])
  })
  it('names every entry of the plus beside the message box', () => {
    const chat = source('screens/Chat.tsx'), menu = chat.slice(chat.indexOf('<More items={['), chat.indexOf('...voice.extras')), tools = chat.match(/const TOOL = \{([^}]*)\}/)![1]!
    const word = (key: string): string => new RegExp(`${key}: '([^']*)'`).exec(tools)![1]!
    const names = [...menu.matchAll(/\{ name: (?:'([^']*)'|TOOL\.(\w+))/g)].map((m) => m[1] ?? word(m[2]!))
    expect(names.length).toBeGreaterThan(5)
    expect(names.filter((n) => !GUIDE.includes(n))).toEqual([])
  })
  it('names what is new where the user finds it', () => {
    for (const n of ['@ and its name', 'Check against a task', 'What the AI did', 'What you did', 'Better words anywhere', 'Ask about the screen', 'Ask everything you have', 'Listen as a talk of two', 'Rehearse a talk', 'What came', 'quiet', 'comment', 'What it holds']) expect(GUIDE, n).toContain(n)
  })
})
