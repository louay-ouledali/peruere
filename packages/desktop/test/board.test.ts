import { beforeAll, describe, expect, it, vi } from 'vitest'
import { SIDE_LIMITS } from '@app/shared'
import type { Is, Thing } from '../src/renderer/src/lib/shelf.ts'

type Board = typeof import('../src/renderer/src/lib/board.ts')
let b: Board
beforeAll(async () => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} }); vi.stubGlobal('window', { bridge: {}, addEventListener: () => {} }); vi.stubGlobal('addEventListener', () => {}); vi.stubGlobal('document', { addEventListener: () => {}, documentElement: { dataset: {} } })
  b = await import('../src/renderer/src/lib/board.ts')
})
const file = (id: string, kind: 'picture' | 'text' = 'picture') => ({ id, name: `${id}.${kind === 'picture' ? 'png' : 'txt'}`, bytes: 1, sha256: '', kind, type: kind === 'picture' ? 'image/png' : 'text/plain', from: 'user' as const, opens: true })
const thing = (is: Is, name?: string): Thing => ({ id: 't', place: 'side', is, ...(name === undefined ? {} : { name }) })

describe('what the AI can look at beside a chat', () => {
  it('says each kind in its own way', () => {
    expect(b.partsOf(thing({ kind: 'link', url: 'https://a.test/x', title: 'A page' }), null)).toEqual([{ id: 't', kind: 'link', name: 'A page', url: 'https://a.test/x' }])
    expect(b.partsOf(thing({ kind: 'text', text: 'Some words' }), null)).toMatchObject([{ id: 't', kind: 'text', text: 'Some words' }])
    expect(b.partsOf(thing({ kind: 'note', id: 'n' }, 'Shopping'), 'Bread and salt')).toEqual([{ id: 't', kind: 'note', name: 'Shopping', text: 'Bread and salt' }])
    expect(b.partsOf(thing({ kind: 'note', id: null }), null)).toMatchObject([{ kind: 'note', text: '' }])
    expect(b.partsOf(thing({ kind: 'plan', at: 'm', rows: [] }), null)).toMatchObject([{ kind: 'plan', name: 'Plan' }])
    expect(b.partsOf(thing({ kind: 'letter', at: 'm', letter: { to: 'a@a.test', subject: 'Hello', body: 'Dear you' } as never }), null)).toMatchObject([{ kind: 'text', name: 'Hello' }])
    expect(b.partsOf(thing({ kind: 'file', file: file('f', 'text') }), null)).toEqual([{ id: 't', kind: 'file', name: 'f.txt', fileId: 'f' }])
    expect(b.partsOf(thing({ kind: 'drawing', file: file('d'), strokes: '' }, 'My house'), null)).toEqual([{ id: 't', kind: 'picture', name: 'My house', fileId: 'd' }])
  })
  it('counts each picture of a group by itself', () => {
    expect(b.partsOf(thing({ kind: 'pictures', files: [file('a'), file('b')] }), null)).toEqual([{ id: 't a', kind: 'picture', name: 'a.png', fileId: 'a' }, { id: 't b', kind: 'picture', name: 'b.png', fileId: 'b' }])
    expect(b.partsOf(thing({ kind: 'pictures', files: [file('a')] }), null).map((p) => p.id)).toEqual(['t'])
  })
  it('keeps to the limits and never goes without a name', () => {
    expect(b.partsOf(thing({ kind: 'text', text: 'x'.repeat(SIDE_LIMITS.text + 5) }, 'n'.repeat(SIDE_LIMITS.name + 5)), null)[0]).toMatchObject({ name: 'n'.repeat(SIDE_LIMITS.name), text: 'x'.repeat(SIDE_LIMITS.text) })
    expect(b.partsOf(thing({ kind: 'link', url: `https://a.test/${'y'.repeat(SIDE_LIMITS.url)}`, title: '' }), null)[0]!.url).toHaveLength(SIDE_LIMITS.url)
    expect(b.partsOf(thing({ kind: 'link', url: 'https://a.test', title: '' }, ''), null)[0]!.name).toBe('Without a name')
    expect(b.partsOf(thing({ kind: 'note', id: 'n' }), 'z'.repeat(SIDE_LIMITS.text + 1))[0]!.text).toHaveLength(SIDE_LIMITS.text)
  })
})
