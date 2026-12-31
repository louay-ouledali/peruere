import { beforeEach, describe, expect, it } from 'vitest'
import { localPlace, type Here, type Session } from '@app/shared'
import { begin, end, follow, forget, pageOf, PAIRS, useChanging, type Sight } from '../src/renderer/src/lib/changing.ts'

let at = 0, shot = 0, url: string | undefined = 'http://localhost:5173/'
const here = (): Here => ({ folder: 'f', repositories: [], changed: [{ path: 'a.ts', at: String(at), how: 'changed' }], running: url ? [{ id: 's', name: 'site', kind: 'server', url }] : [] })
const sight: Sight = { here: async () => here(), take: async () => `picture ${++shot}`, wait: async () => {} }
const pairs = (chat = 'c') => useChanging.getState()[chat] ?? []
const answer = async (changes: boolean, with_: Sight = sight): Promise<void> => { begin('c', with_); await new Promise((r) => setTimeout(r)); if (changes) at++; await end('c', with_) }

beforeEach(() => { forget('c'); url = 'http://localhost:5173/' })

describe('pictures of what is changing', () => {
  it('keeps a pair only when files changed and the page looks different', async () => {
    await answer(false); expect(pairs()).toEqual([])
    await answer(true, { ...sight, take: async () => 'the same' }); expect(pairs()).toEqual([])
    await answer(true); expect(pairs()).toHaveLength(1); expect(pairs()[0]!.before).not.toBe(pairs()[0]!.after)
  })
  it('takes none without a page of this computer', async () => {
    const taken = shot
    url = 'https://example.com/'; await answer(true)
    url = undefined; await answer(true)
    expect(shot).toBe(taken); expect(pairs()).toEqual([])
    expect(pageOf(here())).toBeNull()
    expect([localPlace('http://127.0.0.1:5173/x'), localPlace('http://[::1]:5173'), localPlace('http://localhost.example.com:5173'), localPlace('file:///c')]).toEqual(['localhost:5173', 'localhost:5173', null, null])
  })
  it('keeps the newest twenty, and nothing of a chat that is gone', async () => {
    for (let i = 0; i < PAIRS + 3; i++) await answer(true)
    expect(pairs()).toHaveLength(PAIRS)
    follow({ sessions: [], open: null }, { sessions: [{ id: 'c' } as Session] }, sight)
    expect(pairs()).toEqual([])
  })
  it('discards a pending picture when its chat is deleted', async () => {
    let release!: (picture: string) => void
    const pending = { ...sight, take: () => new Promise<string>((done) => { release = done }) }
    begin('c', pending)
    await Promise.resolve()
    const done = end('c', pending)
    forget('c')
    release('before')
    await done
    expect(pairs()).toEqual([])
  })
  it('starts on the open chat and finishes after the reader leaves', async () => {
    const of = (state: Session['state']): Session => ({ id: 'c', kind: 'work', state }) as Session
    const taken = shot
    follow({ sessions: [of('answering')], open: 'other' }, { sessions: [of('idle')] }, sight)
    await new Promise((r) => setTimeout(r)); expect(shot).toBe(taken)
    follow({ sessions: [of('answering')], open: 'c' }, { sessions: [of('idle')] }, sight)
    await new Promise((r) => setTimeout(r)); at++
    follow({ sessions: [of('needs-you')], open: 'c' }, { sessions: [of('answering')] }, sight)
    follow({ sessions: [of('idle')], open: 'other' }, { sessions: [of('needs-you')] }, sight)
    await new Promise((r) => setTimeout(r, 20)); expect(pairs()).toHaveLength(1)
  })
})
