import { afterEach, describe, expect, it, vi } from 'vitest'

/** The phone's own side, as the page sees it. */
const phone = { postMessage: (text: string): void => { asked.push(JSON.parse(text) as Asked); void Promise.resolve().then(() => answer(asked.at(-1)!)) }, onmessage: null as ((e: { data: string }) => void) | null }
interface Asked { id: number; do: string; name?: string; value?: string | null }
let asked: Asked[] = [], vault: Record<string, string | null> = {}
function answer(q: Asked): void {
  if (q.do === 'keep') vault[q.name!] = q.value ?? null
  phone.onmessage?.({ data: JSON.stringify({ id: q.id, ok: true, result: q.do === 'kept' ? vault[q.name!] ?? null : null }) })
}
const settled = (): Promise<void> => new Promise((ok) => setTimeout(ok, 0))
async function start(): Promise<Storage> {
  vi.resetModules()
  vi.stubGlobal('window', { phone, localStorage: null })
  const { bringStorage } = await import('../../android/web/src/storage.ts')
  await bringStorage()
  return window.localStorage
}
afterEach(() => { vi.unstubAllGlobals(); asked = []; vault = {} })

describe('what the desktop’s screens keep, on the phone', () => {
  it('is there although the page has no storage, and lies in the vault', async () => {
    const s = await start()
    expect(s.getItem('language')).toBeNull()
    s.setItem('language', 'de'); s.setItem('used follow', '1')
    await settled()
    expect(JSON.parse(vault['storage']!)).toEqual({ language: 'de', 'used follow': '1' })
    const again = await start()
    expect([again.getItem('language'), again.length, again.key(1)]).toEqual(['de', 2, 'used follow'])
  })
  it('writes only what changed, and forgets everything at once', async () => {
    const s = await start()
    s.setItem('a', '1'); s.setItem('a', '1'); s.removeItem('b')
    expect(asked.filter((q) => q.do === 'keep').length).toBe(1)
    s.clear()
    await settled()
    expect([s.getItem('a'), vault['storage']]).toEqual([null, '{}'])
  })
  it('begins empty when what lies there can’t be read', async () => { vault = { storage: '{half' }; expect((await start()).length).toBe(0) })
  it('leaves the storage of a browser alone', async () => {
    const own = { getItem: () => 'x' }
    vi.resetModules(); vi.stubGlobal('window', { phone, localStorage: own })
    await (await import('../../android/web/src/storage.ts')).bringStorage()
    expect(window.localStorage).toBe(own)
  })
})
