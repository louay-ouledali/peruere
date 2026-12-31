import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Connected, Group, GroupMember, Message } from '@app/shared'
import { ahead, byWords, canGroup, placeName, todayOf, freeName, gapsIn, goesOn, groupLine, groupNote, heldBy, heldWords, holdsWords, listOf, moved, placesOf, roomOf, stateOf } from '../src/renderer/src/lib/groups.ts'
import { whoWords } from '../src/renderer/src/lib/duo.ts'

const now = new Date(2026, 11, 30, 15, 0, 0), at = (...t: [number, number, number, number, number]): string => new Date(...t).toISOString(), clock = (h: number, m: number): string => new Date(2026, 0, 1, h, m).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const m = (id: string, more: Partial<GroupMember> = {}): GroupMember => ({ modelId: `@${id}/x`, label: id, connectionId: id, connection: id, where: 'cloud', contextMax: 1, state: 'ready', why: null, until: null, requests: null, tokens: null, today: 0, ...more })
const g = (members: GroupMember[], more: Partial<Group> = {}): Group => ({ id: 'g', modelId: '@group/g', name: 'Free', way: 'turns', waits: true, members, waiting: null, ...more })
const rests = (until: string): Partial<GroupMember> => ({ state: 'resting', why: 'Its limit for today is reached.', until })

describe('times ahead', () => {
  it('says them like a person, also over midnight and new year', () => {
    const s = (n: number): string => ahead(new Date(now.getTime() + n * 1_000).toISOString(), now)
    expect([s(-50), s(1), s(8), s(38), s(89)]).toEqual(['in a moment', 'in a moment', 'in 8 seconds', 'in 40 seconds', 'in 90 seconds'])
    expect(ahead(at(2026, 11, 30, 15, 42), now)).toBe(`at ${clock(15, 42)}`); expect(ahead(at(2026, 11, 31, 9, 0), now)).toBe(`tomorrow at ${clock(9, 0)}`)
    expect(ahead(at(2027, 0, 3, 9, 0), now)).toMatch(/^on .*3.* at /)
    expect(ahead(at(2026, 11, 31, 0, 0), new Date(2026, 11, 30, 23, 59, 0))).toBe('in 60 seconds')
  })
})
describe('a group in words', () => {
  const soon = at(2026, 11, 30, 15, 42), late = at(2026, 11, 31, 9, 0)
  it('says how many can answer, or when it goes on', () => {
    expect(groupLine(g([m('a'), m('b')]), now)).toBe('2 models, all ready'); expect(groupLine(g([m('a'), m('b', rests(late))]), now)).toBe('2 models, 1 ready')
    expect(groupLine(g([m('a', rests(late)), m('b', rests(soon))]), now)).toBe(`All at their limit, goes on at ${clock(15, 42)}`); expect(groupLine(g([]), now)).toBe('No models in it yet')
    expect(groupLine(g([m('a'), m('b', { state: 'stuck', why: 'x' })]), now)).toBe('2 models, 1 ready, one needs you'); expect(groupLine(g([m('a', { state: 'gone' })]), now)).toBe('None of its models can be asked')
    // A wrong key is no limit, so it doesn't say that all are at theirs.
    expect(groupLine(g([m('a', rests(soon)), m('b', { state: 'stuck' })]), now)).toBe(`None can be asked now, goes on at ${clock(15, 42)}, one needs you`)
    expect(goesOn(g([m('a')]))).toBeNull(); expect(goesOn(g([m('a', rests(late))], { waiting: soon }))).toBe(soon)
  })
  it('says why somebody is not asked, once and with one full stop', () => {
    expect(stateOf(m('a'), now)).toBe('Ready'); expect(stateOf(m('a', rests(late)), now)).toBe(`Its limit for today is reached. Asked again tomorrow at ${clock(9, 0)}.`)
    expect(stateOf(m('a', { state: 'stuck', why: 'The key is wrong' }), now)).toBe('The key is wrong.'); expect(stateOf(m('a', { state: 'gone' }), now)).toBe('a no longer offers it.')
  })
  it('tells what is left only as long as it is true', () => {
    expect(roomOf({ requests: { left: 38, of: 50, until: late }, tokens: { left: 40_000, of: 100_000, until: at(2026, 11, 30, 14, 59) } }, now)).toBe(`38 of 50 requests left, full again tomorrow at ${clock(9, 0)}.`); expect(roomOf({ requests: null, tokens: null }, now)).toBe('')
  })
  it('names the places the words may go to', () => {
    expect(placesOf(g([m('Groq'), m('Groq'), m('Ollama on this computer'), m('own', { where: 'network' }), m('Ollama on this computer', { where: 'here' })]))).toEqual(['Groq', 'Ollama Cloud', 'own in your own network', 'this computer'])
    expect([groupNote(g([m('a'), m('b')])), groupNote(g([m('a'), m('b')], { way: 'order' })), listOf(['a', 'b', 'c'], 'or')]).toEqual(['2 models take turns', '2 models, the first that can', 'a, b or c'])
  })
  it('waits only for a group that this answer uses', () => {
    const o: Connected = { connections: [], models: [], groups: [g([m('a')], { waiting: soon })] }
    expect(heldBy(o, '@group/g')?.name).toBe('Free'); expect(heldBy(o, 'other', undefined)).toBeUndefined(); expect(heldBy({ ...o, groups: [g([])] }, '@group/g')).toBeUndefined()
    expect(heldWords(o.groups[0]!, now)).toBe(`All models of Free are at their limit. It goes on at ${clock(15, 42)}.`)
  })
  it('says how many can take over', () => {
    const grid = { holds: [{ contextTokens: 131_072, members: 3 }, { contextTokens: 32_768, members: 5 }, { contextTokens: 1_048_576, members: 0 }] }
    expect([131_072, 32_768, 1_048_576, 7].map((c) => holdsWords(grid, c, 5))).toEqual(['At 128K, 3 of 5 models can take over.', 'At 32K, all 5 models can take over.', 'At 1M, none of the 5 models can take over.', '']); expect(holdsWords(grid, 32_768, 2)).toBe('At 32K, both models can take over.'); expect(holdsWords({}, 32_768, 5)).toBe('')
  })
})
describe('who answered', () => {
  const by = (n: number): string[] => Array.from({ length: n }, (_, i) => `m${i} at P${i}`), stats = (more: object): Pick<Message, 'modelId' | 'mix' | 'stats'> => ({ modelId: 'g', stats: { by: by(1), ...more } as never })
  it('names up to three, then two and how many more', () => { expect(byWords(by(1))).toBe('m0 at P0'); expect(byWords(by(3))).toBe('m0 at P0, m1 at P1 and m2 at P2'); expect(byWords(by(5))).toBe('m0 at P0, m1 at P1 and 3 more') })
  it('stands in the line below an answer, also with a second model', () => {
    const name = (id: string): string => ({ g: 'Free', l: 'Light' })[id] ?? id
    expect(whoWords(stats({}), name).who).toBe('m0 at P0'); expect(whoWords(stats({ by: undefined }), name).who).toBe('Free'); expect(whoWords(stats({ shares: [{ modelId: 'l', calls: 1 }] }), name).who).toBe('Free with Light (m0 at P0)')
  })
})
describe('names, addresses and order', () => {
  it('suggests a name nobody has', () => { expect(freeName('Groq', [])).toBe('Groq'); expect(freeName('Groq', ['groq ', 'Groq 2'])).toBe('Groq 3') })
  it('finds what has to be put into an address', () => {
    expect(gapsIn('https://api.cloudflare.com/client/v4/accounts/ACCOUNT_ID/ai/v1')).toEqual(['ACCOUNT_ID']); expect(gapsIn('https://RESOURCE.example.com/ACCOUNT_ID/ACCOUNT_ID')).toEqual(['RESOURCE', 'ACCOUNT_ID']); expect(gapsIn('http://192.168.1.20:8080/v1/AI%2FB')).toEqual([]); expect(gapsIn('https://api.groq.com/openai/v1')).toEqual([])
  })
  it('moves one, and not over the ends', () => { expect(moved(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']); expect(moved(['a', 'b'], 'a', -1)).toEqual(['a', 'b']); expect(moved(['a', 'b'], 'x', 1)).toEqual(['a', 'b']) })
})

describe('words that no longer count', () => {
  type Store = typeof import('../src/renderer/src/lib/store.ts')
  let store: Store, say: (topic: string, data: unknown) => void
  beforeAll(async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
    const { client } = await import('../src/renderer/src/lib/client.ts'), on = new Map<string, (d: never) => void>()
    vi.spyOn(client, 'on').mockImplementation(((t: string, run: (d: never) => void) => { on.set(t, run); return () => true }) as never)
    store = await import('../src/renderer/src/lib/store.ts'); store.listen(); say = (t, d) => on.get(t)!(d as never)
  })
  const begin = (): void => store.useApp.setState({ messages: { s: [{ id: 'a', role: 'assistant', text: '', thinking: '', state: 'streaming', steps: [{ text: 'Step one', thinking: '', calls: [] }] } as never] } }), last = (): Message => store.useApp.getState().messages['s']![0]!, wait = (): Promise<void> => new Promise((r) => setTimeout(r, 80))
  const d = (more: object): void => say('answer.delta', { sessionId: 's', messageId: 'a', ...more })
  it('throws them away when another model begins again, shown or not, and keeps the steps', async () => {
    begin(); d({ text: 'Half a sen', thinking: 'Hm' }); await wait(); expect(last().text).toBe('Half a sen')
    d({ text: 'tence' }); d({ again: true }); d({ text: 'A new ' }); d({ text: 'start' }); await wait()
    expect(last()).toMatchObject({ text: 'A new start', thinking: '' }); expect(last().steps).toHaveLength(1)
    d({ text: ' goes on' }); await wait(); expect(last().text).toBe('A new start goes on')
    d({ again: true, text: 'Third' }); await wait(); expect(last().text).toBe('Third')
  })
})

describe('small words about groups', () => {
  it('counts the answers of today', () => { expect([0, 1, 3].map(todayOf)).toEqual(['No answers today', '1 answer today', '3 answers today']) })
  it('never lets a model of the Ollama here look as if it ran here when it runs there', () => {
    expect(placeName('Ollama on this computer', 'cloud')).toBe('Ollama Cloud')
    expect(placeName('Ollama on this computer', 'here')).toBe('Ollama on this computer'); expect(placeName('OpenRouter', 'cloud')).toBe('OpenRouter')
  })
  it('offers a group only with two models to put into it', () => {
    const c = (models: number): never => ({ models }) as never
    expect(canGroup([])).toBe(false); expect(canGroup([c(1)])).toBe(false); expect(canGroup([c(1), c(1)])).toBe(true); expect(canGroup([c(2)])).toBe(true)
  })
})
