import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Message, Session, ToolCall } from '@app/shared'
import { KIND, recentFolders, rightOf, rightsFor } from '../src/renderer/src/lib/kinds.ts'
import { itemsOf, notesTitle, wayOf } from '../src/renderer/src/lib/steps.ts'

const call = (id: string, tool: string, more: Partial<ToolCall> = {}): ToolCall => ({ id, tool, input: {}, risk: 'read', summary: tool, state: 'done', output: '', ...more })
const step = (...calls: ToolCall[]) => ({ text: '', thinking: '', calls })

describe('two types', () => {
  it('has two, each with an icon of its own', () => { expect(Object.keys(KIND)).toEqual(['chat', 'work']); expect(KIND.chat.icon).not.toBe(KIND.work.icon) })
  it('offers the last folders once, newest first, and none of a chat', () => {
    const s = (kind: 'chat' | 'work', folder: string | null): Pick<Session, 'kind' | 'folder'> => ({ kind, folder })
    expect(recentFolders([s('work', 'a'), s('work', null), s('chat', 'x'), s('work', 'b'), s('work', 'a'), s('work', 'c'), s('work', 'd')])).toEqual(['a', 'b', 'c'])
  })
})
describe('what work may do', () => {
  it('offers the freest step only with a folder', () => { expect(rightsFor(true).map((r) => r.level)).toEqual(['read-only', 'ask-always', 'ask-risky', 'free-in-folder']); expect(rightsFor(false).map((r) => r.level)).toEqual(['read-only', 'ask-always', 'ask-risky']) })
  it('shows the step that counts when the folder is missing', () => { expect(rightOf('free-in-folder', false).level).toBe('ask-risky'); expect(rightOf('free-in-folder', true).text).toMatch(/Pages and programs still ask/); expect(rightOf('read-only', false).level).toBe('read-only') })
  it('says nothing about files where there are none', () => { for (const r of rightsFor(false)) expect(r.text).not.toMatch(/file|folder|command/) })
})
describe('the steps of an answer', () => {
  const of = (m: Partial<Message>): string[] => itemsOf(m as Message, false).map((i) => (i.kind === 'notes' ? `notes ${i.asked}` : i.kind === 'looked' ? `looked ${i.calls.length}` : i.kind === 'call' ? i.call.tool : i.kind))
  it('keeps what changed the app or began a chat in sight, though it is no risk', () => { expect(of({ steps: [step(call('1', 'about_this_app'), call('2', 'old_chats'), call('3', 'start_chat'), call('4', 'change_chat'), call('5', 'start_work'))] })).toEqual(['looked 2', 'start_chat', 'change_chat', 'start_work']) })
  it('shows notes where they were written, also right before the last words', () => {
    expect(of({ steps: [step(call('1', 'compact_memory'))], notes: [{ step: 1, text: 'x', asked: true }] })).toEqual(['notes true']); expect(of({ steps: [step(call('1', 'compact_memory', { state: 'failed' }))] })).toEqual(['compact_memory'])
    expect(of({ steps: [step(call('1', 'open')), step(call('2', 'open'))], notes: [{ step: 1, text: 'x' }] })).toEqual(['open', 'notes false', 'open']); expect(of({ notes: [{ step: 0, text: 'x' }] })).toEqual(['notes false'])
  })
  it('makes one line of a longer way, and leaves outside what gives something or failed to end', () => {
    const c = (id: string, tool: string, risk: string, more = {}): object => ({ id, tool, input: {}, risk, summary: '', state: 'done', output: '', ...more }), way = (...calls: object[]): ReturnType<typeof wayOf> => wayOf(itemsOf({ steps: [{ text: 'First I look.', thinking: '', calls }] } as never, false))
    expect(way(c('1', 'read_file', 'read'), c('2', 'read_file', 'read'))).toBeNull()
    const w = way(c('1', 'read_file', 'read'), c('2', 'list_files', 'read'), c('3', 'write_file', 'change', { input: { path: 'a.ts' } }), c('7', 'edit_file', 'change', { input: { path: 'a.ts' } }), c('4', 'run_command', 'risky'), c('5', 'run_command', 'risky', { state: 'failed' }), c('6', 'make_file', 'change'))!
    expect(w.line).toBe('Looked at 2 places, changed 1 file, ran 1 command, 1 did not work'); expect(w.outside.map((i) => i.key)).toEqual(['6'])
  })
  it('gives two notes at one place two names', () => { const keys = itemsOf({ steps: [], notes: [{ step: 0, text: 'a' }, { step: 0, text: 'b', asked: true }] }, false).map((i) => i.key); expect(new Set(keys).size).toBe(2) })
  it('speaks of a full window only when it was full', () => { expect(notesTitle(true)).toBe('It shortened what it reads here'); expect(notesTitle(false)).toMatch(/window was full/) })
})

describe('beginning', () => {
  type Store = typeof import('../src/renderer/src/lib/store.ts')
  let store: Store, asked: [string, unknown][]
  beforeAll(async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
    store = await import('../src/renderer/src/lib/store.ts'); const { client } = await import('../src/renderer/src/lib/client.ts')
    vi.spyOn(client, 'ask').mockImplementation((async (method: string, input: unknown) => { asked.push([method, input]); return method === 'sessions.create' ? { id: 's', ...(input as object) } : method === 'sessions.messages' ? [] : null }) as never)
  })
  beforeEach(() => { asked = [] })
  it('begins work without a folder', async () => { store.newChat({ kind: 'work' }); await store.beginSession(); expect(asked[0]).toEqual(['sessions.create', { kind: 'work' }]); expect(store.useApp.getState().notice).toBeNull() })
  it('begins work in the folder that was chosen', async () => { store.newChat({ kind: 'work', folder: 'C:/x' }); await store.beginSession(); expect(asked[0]).toEqual(['sessions.create', { kind: 'work', folder: 'C:/x' }]) })
})
