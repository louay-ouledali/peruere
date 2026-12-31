import { describe, expect, it, vi } from 'vitest'
import type { Fact, ToolCall } from '@app/shared'
import { KEEPS, day, differs, fateOf, foldersOf, memoryCaption, search, sorted, tooLong, withGone } from '../src/renderer/src/lib/memory.ts'
import { itemsOf } from '../src/renderer/src/lib/steps.ts'

const fact = (id: number, text: string, more: Partial<Fact> = {}): Fact => ({ id, text, folder: null, state: 'kept', by: 'user', from: null, away: false, at: `2026-12-${String(id).padStart(2, '0')}T10:00:00.000Z`, ...more })
describe('the page of the memory', () => {
  it('has three ways, each with a line of its own', () => { expect(KEEPS.map((k) => k.value)).toEqual(['self', 'ask', 'off']); expect(new Set(KEEPS.map((k) => k.text)).size).toBe(3); expect(KEEPS[2]!.text).toMatch(/What is here stays/) })
  it('puts what waits first, then the user, then each project once however its path is written', () => {
    const s = sorted([fact(5, 'e', { folder: 'C:\\Code\\Garden' }), fact(4, 'd', { state: 'offered', folder: 'C:\\Code\\Garden' }), fact(3, 'c'), fact(2, 'b', { folder: 'c:/code/garden/' }), fact(1, 'a', { folder: '/home/x' })])
    expect(s.offered.map((f) => f.id)).toEqual([4]); expect(s.about.map((f) => f.id)).toEqual([3]); expect(s.projects.map((p) => [p.name, p.facts.map((f) => f.id)])).toEqual([['Garden', [5, 2]], ['x', [1]]])
  })
  it('keeps folders apart that only differ in capitals where that counts', () => { expect(sorted([fact(1, 'a', { folder: '/home/X' }), fact(2, 'b', { folder: '/home/x' })]).projects).toHaveLength(2) })
  it('finds words without accents and capitals, also in the name of the folder', () => {
    const all = [fact(1, 'I am learning Français'), fact(2, 'The tap is shared', { folder: 'C:\\garden' }), fact(3, 'أفضل العربية')]
    expect(search(all, 'francais LEARNING').map((f) => f.id)).toEqual([1]); expect(search(all, 'garden tap').map((f) => f.id)).toEqual([2]); expect(search(all, 'العربية').map((f) => f.id)).toEqual([3]); expect(search(all, '  ')).toHaveLength(3); expect(search(all, 'garden coffee')).toEqual([])
  })
  it('leaves what was forgotten in its place for a moment, and only once', () => { expect(withGone([fact(3, 'c'), fact(1, 'a')], [fact(2, 'b')]).map((f) => f.id)).toEqual([3, 2, 1]); expect(withGone([fact(2, 'b')], [fact(2, 'b')])).toHaveLength(1) })
  it('offers folders of work and of entries once', () => { expect(foldersOf([{ kind: 'work', folder: 'C:\\a' }, { kind: 'chat', folder: null }, { kind: 'work', folder: null }], [fact(1, 'x', { folder: 'c:\\A' }), fact(2, 'y', { folder: 'C:\\b' })])).toEqual(['C:\\a', 'C:\\b']) })
  it('says the day like people do', () => { const now = new Date(2026, 11, 26, 12); expect(day(new Date(2026, 11, 26, 1).toISOString(), now)).toBe('Today'); expect(day(new Date(2026, 11, 25, 23).toISOString(), now)).toBe('Yesterday'); expect(day(new Date(2026, 10, 3).toISOString(), now)).not.toContain('2026'); expect(day(new Date(2025, 10, 3).toISOString(), now)).toContain('2025') })
  it('counts letters only when there are too many', () => { expect(tooLong(`  ${'x'.repeat(300)}  `)).toBeNull(); expect(tooLong('x'.repeat(301))).toMatch(/^1 letter too/); expect(tooLong('x'.repeat(320))).toMatch(/^20 letters/) })
  it('says in the menu how it is', () => { expect(memoryCaption(null, undefined)).toBe('What it keeps across chats'); expect(memoryCaption([fact(1, 'a')], 'self')).toBe('1 thing it knows'); expect(memoryCaption([fact(1, 'a'), fact(2, 'b', { state: 'offered' })], 'ask')).toBe('1 waits for your yes'); expect(memoryCaption([fact(1, 'a', { state: 'offered' })], 'off')).toBe('Turned off') })
})
describe('in a chat', () => {
  const call = (id: string, tool: string): ToolCall => ({ id, tool, input: {}, risk: 'read', summary: tool, state: 'done', output: '' })
  it('never folds away what was written down or forgotten', () => { expect(itemsOf({ steps: [{ text: '', thinking: '', calls: [call('a', 'remember'), call('b', 'forget'), call('c', 'old_chats')] }] }, false).map((i) => i.kind)).toEqual(['call', 'call', 'looked']) })
  it('knows what became of a line, and says nothing before the list is there', () => { expect(fateOf(1, null)).toBeNull(); expect(fateOf(1, [])).toBe('gone'); expect(fateOf(1, [fact(1, 'a')])).toMatchObject({ state: 'kept' }) })
  it('tells other words from the same ones written a little differently', () => { expect(differs('The cat  is Minou.', 'the cat is minou.')).toBe(false); expect(differs('The cat is Minou.', 'The cat is Mina.')).toBe(true) })
})

describe('the store', () => {
  it('asks for the list when it begins, and takes each new one', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
    const store = await import('../src/renderer/src/lib/store.ts'), { client } = await import('../src/renderer/src/lib/client.ts'), on = new Map<string, (x: unknown) => void>()
    vi.spyOn(client, 'on').mockImplementation(((topic: string, f: (x: unknown) => void) => { on.set(topic, f) }) as never)
    vi.spyOn(client, 'ask').mockImplementation((async (method: string) => (method === 'memory.list' ? [fact(1, 'a')] : method === 'engines.available' ? { best: null, installed: [] } : [])) as never)
    expect(store.useApp.getState().facts).toBeNull(); store.listen(); await store.load(); await vi.waitFor(() => expect(store.useApp.getState().facts).toHaveLength(1))
    on.get('memory')!([fact(2, 'b'), fact(1, 'a')]); expect(store.useApp.getState().facts!.map((f) => f.id)).toEqual([2, 1])
  })
})
