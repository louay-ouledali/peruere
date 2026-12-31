import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Is, Thing } from '../src/renderer/src/lib/shelf.ts'

type Shelf = typeof import('../src/renderer/src/lib/shelf.ts')
let s: Shelf
beforeAll(async () => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} }); vi.stubGlobal('window', { bridge: {}, addEventListener: () => {} }); vi.stubGlobal('addEventListener', () => {}); vi.stubGlobal('document', { addEventListener: () => {}, documentElement: {} })
  s = await import('../src/renderer/src/lib/shelf.ts')
})
const pic = (id: string): Extract<Is, { kind: 'pictures' }>['files'][number] => ({ id, name: `${id}.png`, bytes: 1, sha256: '', kind: 'picture', type: 'image/png', from: 'user', opens: true })
const pics = (...ids: string[]): Is => ({ kind: 'pictures', files: ids.map(pic) })

describe('what the user keeps beside a chat', () => {
  it('puts pictures into the group that is there, nine at most, and none twice', () => {
    let all: Thing[] = s.laid([], pics('a'), 'side', '1')
    all = s.laid(all, pics('b', 'a'), 'side', '2')
    expect(all).toHaveLength(1); expect(s.filesOf(all[0]!.is).map((f) => f.id)).toEqual(['a', 'b'])
    all = s.laid(all, pics('c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'), 'side', '3')
    expect(all.map((t) => s.filesOf(t.is).length)).toEqual([2, 9])
    expect(s.laid(all, pics('a'), 'side', '4')).toBe(all)
  })
  it('brings the same thing to the top instead of having it twice', () => {
    const all = s.laid(s.laid([], { kind: 'text', text: 'One' }, 'side', '1'), { kind: 'link', url: 'https://a.test', title: 'A' }, 'side', '2'), next = s.laid(all, { kind: 'text', text: 'One' }, 'middle', '3')
    expect(next.map((t) => [t.id, t.place])).toEqual([['1', 'middle'], ['2', 'side']])
  })
  it('reads what comes from elsewhere', () => {
    const from = (d: Record<string, string>) => s.dropped((t) => d[t] ?? '', () => { throw new Error('no page here') })
    expect(from({ 'text/plain': 'A few words' })).toEqual({ kind: 'text', text: 'A few words' })
    expect(from({ 'text/uri-list': '# x\r\nhttps://www.example.com/', 'text/plain': 'x' })).toEqual({ kind: 'link', url: 'https://www.example.com/', title: 'example.com' })
    expect(from({ 'text/uri-list': 'file:///C:/x', 'text/plain': ' ' })).toBeNull()
    expect(from({ 'text/plain': 'javascript:alert(1)' })).toMatchObject({ kind: 'text' })
    expect(from({ [s.PART]: '{"kind":"live"}', 'text/plain': 'x' })).toEqual({ kind: 'text', text: 'x' })
    expect(s.tableOf([['A', 'B'], ['1 | 2']])).toBe('| A | B |\n| --- | --- |\n| 1 \\| 2 |  |')
  })
  it('takes structure only from a drag started here', () => {
    const events = new EventTarget(), listen = vi.spyOn(globalThis, 'addEventListener').mockImplementation(events.addEventListener.bind(events))
    const data = new Map([[s.PART, '{"kind":"live"}'], ['text/plain', 'Other words']])
    const file = {} as File
    const transfer = { types: [...data.keys()], files: [file], getData: (key: string) => data.get(key) ?? '', setData: (key: string, value: string) => { data.set(key, value) } } as unknown as DataTransfer
    vi.useFakeTimers()
    try {
      s.followLift()
      expect(s.taken(transfer)).toEqual({ files: [file], is: null })
      const part = pics('a')
      s.pulled(part).onDragStart({ dataTransfer: transfer, stopPropagation: () => {} })
      expect(s.taken(transfer)).toEqual({ files: [], is: part })
      const id = data.get(s.PART)!
      data.set(s.PART, 'from elsewhere')
      expect(s.taken(transfer)).toEqual({ files: [file], is: null })
      data.set(s.PART, id)
      vi.runOnlyPendingTimers()
      events.dispatchEvent(new Event('dragend'))
      expect(s.taken(transfer)).toEqual({ files: [file], is: null })
    } finally { listen.mockRestore(); vi.useRealTimers() }
  })
  it('names things', () => { expect(s.nameOf({ kind: 'text', text: '| a |\n| --- |\n| 1 |' })).toBe('Table'); expect(s.nameOf({ kind: 'text', text: '```js\n1\n```' })).toBe('Code'); expect(s.nameOf({ kind: 'text', text: '\n## **Hello** you' })).toBe('Hello you') })
})
describe('what the AI puts there, and drawings', () => {
  const held: [string, boolean][] = []
  let chats = 0
  const begin = (): string => { held.length = 0; return `chat-${++chats}` }
  const things = (chat: string): Thing[] => s.useShelf.getState()[chat] ?? []
  beforeAll(async () => {
    const { client } = await import('../src/renderer/src/lib/client.ts')
    vi.spyOn(client, 'ask').mockImplementation(((method: string, input: { id: string; on: boolean }) => { if (method === 'files.hold') held.push([input.id, input.on]); return Promise.resolve() }) as never)
  })
  const text = (t: string): Is => ({ kind: 'text', text: t })
  const ai = (id: string, is: Is): Thing => ({ id, place: 'side', is, by: 'ai' })

  it('puts nothing there twice, by its name or by what it is', () => {
    const chat = begin()
    expect(s.pinned(chat, ai('a', pics('p')))).toBe(true)
    expect(s.pinned(chat, ai('a', text('other')))).toBe(false)
    expect(s.pinned(chat, ai('b', pics('p')))).toBe(false)
    expect(things(chat)).toHaveLength(1)
    expect(held).toEqual([['p', true]])
  })
  it('takes away only its own, never the user\'s', () => {
    const chat = begin()
    s.put(chat, text('Mine')); s.pinned(chat, ai('theirs', pics('q')))
    const mine = things(chat).find((t) => !t.by)!
    s.unpinned(chat, mine.id)
    expect(things(chat)).toHaveLength(2)
    s.unpinned(chat, 'theirs')
    expect(things(chat)).toEqual([mine])
    expect(held).toEqual([['q', true], ['q', false]])
  })
  it('keeps a drawing in its place, holds the new file and lets the old one go', () => {
    const chat = begin()
    s.keepDrawing(chat, null, pic('one'), 'lines')
    const { id } = things(chat)[0]!
    held.length = 0
    s.keepDrawing(chat, id, pic('two'), 'more lines')
    expect(things(chat)).toEqual([{ id, place: 'side', is: { kind: 'drawing', file: pic('two'), strokes: 'more lines' } }])
    expect(held).toEqual([['two', true], ['one', false]])
    held.length = 0
    s.keepDrawing(chat, id, pic('two'), 'the same file again')
    expect(held).toEqual([]); expect(things(chat)[0]!.is).toMatchObject({ strokes: 'the same file again' })
  })
  it('keeps no strokes of a drawing that is too long', () => {
    const chat = begin()
    s.keepDrawing(chat, null, pic('big'), 'x'.repeat(200_001))
    expect(things(chat)[0]!.is).toMatchObject({ kind: 'drawing', strokes: '' })
    s.keepDrawing(chat, things(chat)[0]!.id, pic('next'), 'x'.repeat(200_001))
    expect(things(chat)[0]!.is).toMatchObject({ file: { id: 'next' }, strokes: '' })
  })
})
describe('sharing the room', () => {
  const p = (id: string, tall: number) => ({ id, tall })
  it('leaves small parts alone and lets the large ones share the rest', () => { const f = s.fit([p('a', 60), p('b', 900), p('c', 700)], 600); expect([...f.open]).toEqual(['a', 'b', 'c']); expect(f.most).toBe(207) })
  it('limits nothing when everything fits', () => { expect(s.fit([p('a', 60), p('b', 100)], 600)).toMatchObject({ most: 600 - 84 }) })
  it('closes the last ones when there is too little, but not what was opened by hand', () => {
    const all = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((x) => p(x, 400)), f = s.fit(all, 640), g = s.fit(all, 640, ['h'])
    expect([...f.open]).toEqual(['a', 'b', 'c']); expect(f.most).toBeGreaterThanOrEqual(96); expect(g.open.has('h')).toBe(true); expect(f.open.size * f.most + 42 * 8).toBeLessThanOrEqual(640)
  })
  it('always keeps one open', () => { expect(s.fit([p('a', 400), p('b', 400)], 100).open.size).toBe(1); expect(s.fit([], 100).open.size).toBe(0) })
})
describe('putting away', () => {
  it('goes when the next message is done or has something of its own, and stays while somebody needs it', () => {
    expect(s.past({ turn: 1 }, { now: 1, idle: true, fresh: true })).toBe(false)
    expect(s.past({ turn: 1 }, { now: 2, idle: false, fresh: false })).toBe(false)
    expect(s.past({ turn: 1 }, { now: 2, idle: true, fresh: false })).toBe(true); expect(s.past({ turn: 1 }, { now: 2, idle: false, fresh: true })).toBe(true); expect(s.past({ turn: 1 }, { now: 3, idle: false, fresh: false })).toBe(true)
    expect(s.past({ turn: 1 }, { now: 2, idle: true, fresh: true, touched: 2 })).toBe(false); expect(s.past({}, { now: 9, idle: true, fresh: true })).toBe(false)
    expect(s.past({ turn: 2 }, { now: 2, idle: true, fresh: true, gone: 2 })).toBe(true); expect(s.past({ turn: 3 }, { now: 3, idle: true, fresh: true, gone: 2 })).toBe(false); expect(s.past({}, { now: 3, idle: true, fresh: true, gone: 2 })).toBe(false)
  })
})
