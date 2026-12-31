import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { ToSide } from '@app/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { Browser } from '../../src/control/browser/browser.ts'
import { SideDoor } from '../../src/control/browser/side.ts'

/** A window that answers every question with nothing, and has one empty tab. */
function windowOf() {
  const told: ToSide[] = [], methods: string[] = []
  let n = 0
  const door: SideDoor = new SideDoor((m) => {
    told.push(m)
    if ('open' in m) n = m.open
    if (!('text' in m)) return
    const { id, method, sessionId } = JSON.parse(m.text) as { id: number; method: string; sessionId?: string }
    methods.push(method)
    setImmediate(() => {
      if (method === 'Target.setAutoAttach' && !sessionId) say({ method: 'Target.attachedToTarget', params: { sessionId: 'v1', targetInfo: { targetId: 'v1', type: 'page', title: '', url: 'about:blank' } } })
      say({ id, result: {} })
    })
  })
  const say = (m: object): void => door.hear({ n, text: JSON.stringify(m) })
  door.there = true
  return { door, told, methods, say, get n() { return n } }
}
const folder = mkdtempSync(path.join(tmpdir(), 'side-'))
afterEach(() => rmSync(folder, { recursive: true, force: true }))

describe('the browser beside the chat, seen from the service', () => {
  it('starts no other program, and lets go without closing the pages', async () => {
    const w = windowOf(), b = new Browser({ folder, program: () => { throw new Error('no other browser') }, side: w.door })
    expect(b.beside).toBe(true); await b.start(); expect([b.open, b.pages().map((p) => p.id)]).toEqual([true, ['t1']])
    await b.close(); expect(b.open).toBe(false); expect(w.told.at(-1)).toEqual({ n: 1, end: true }); expect(w.methods).not.toContain('Browser.close')
  })
  it('is over when the window goes, and the old line says nothing any more', async () => {
    const w = windowOf(), b = new Browser({ folder, program: () => null, side: w.door }); await b.start()
    w.door.hear({ there: false }); w.door.hear({ n: 1, gone: true }); expect([b.open, b.pages(), b.beside]).toEqual([false, [], false])
    // Without a window it is today's way, which needs a browser of the computer.
    await expect(b.start()).rejects.toThrow(/No browser was found/)
    w.door.hear({ there: true }); await b.start(); w.door.hear({ n: 1, gone: true }); expect(b.open).toBe(true)
  })
  it('takes up a page again whose line was cut, and tells the model', async () => {
    const w = windowOf(), b = new Browser({ folder, program: () => null, side: w.door }); await b.start(); w.say({ method: 'Side.again', params: {}, sessionId: 'v1' })
    expect(b.pages()[0]!.news.join()).toContain('Look at the page')
  })
  it('stays beside the chat when no other browser can be opened', async () => {
    const w = windowOf(), b = new Browser({ folder, program: () => null, side: w.door }); await b.start()
    await expect(b.leaveSide('https://example.org')).rejects.toThrow(/No browser/); expect([b.beside, b.open]).toEqual([true, true])
  })
  it('forgets through the window, and says so when that fails', async () => {
    const w = windowOf(), done = w.door.forget(), { forget } = w.told.at(-1) as { forget: number }; w.door.hear({ forgot: forget }); await done
    const bad = w.door.forget(); w.door.hear({ forgot: (w.told.at(-1) as { forget: number }).forget, why: 'The files are in use.' }); await expect(bad).rejects.toThrow('in use')
  })
})
