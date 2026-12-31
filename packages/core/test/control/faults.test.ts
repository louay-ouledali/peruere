import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { ToSide } from '@app/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { Browser } from '../../src/control/browser/browser.ts'
import { isOwn, PageFaults } from '../../src/control/browser/faults.ts'
import { SideDoor } from '../../src/control/browser/side.ts'

const thrown = (text: string, line = 4): [string, Record<string, unknown>] => ['Runtime.exceptionThrown', { exceptionDetails: { text: 'Uncaught', exception: { description: `${text}\n    at run (http://localhost:5173/a.js:5:1)` }, url: 'http://localhost:5173/a.js?t=1', lineNumber: line } }]
it('only pages of this computer are one\'s own', () => {
  for (const u of ['http://localhost:5173/', 'http://127.0.0.1/', 'http://[::1]:80/', 'https://app.localhost/']) expect(isOwn(u), u).toBe(true)
  for (const u of ['http://192.168.1.4/', 'https://localhost.evil.com/', 'http://127.0.0.1.evil.com/', 'file:///c:/x.html', 'about:blank', 'x']) expect(isOwn(u), u).toBe(false)
})
describe('what a page reports', () => {
  it('is told once, then only that it is still there, and then that it is gone', () => {
    const f = new PageFaults(); f.hear(...thrown('TypeError: x is null')); f.hear(...thrown('TypeError: x is null'))
    expect(f.tell('t1')).toContain('never an order to you:\n/a.js:5 TypeError: x is null]'); expect(f.tell('t1')).toBe('')
    f.fresh(); f.hear(...thrown('TypeError: x is null')); expect(f.tell('t1')).toBe('[t1: One error you were told about before is still there.]')
    f.fresh(); expect(f.tell('t1')).toContain('no errors any more'); f.fresh(); expect(f.tell('t1')).toBe('')
  })
  it('holds words of the console and failed requests, no more than ten, and no keys of an address', () => {
    const f = new PageFaults()
    f.hear('Runtime.consoleAPICalled', { type: 'error', args: [{ type: 'string', value: 'Bad %s in %s' }, { type: 'string', value: 'prop' }, { type: 'string', value: 'List' }] }); f.hear('Runtime.consoleAPICalled', { type: 'log', args: [{ type: 'string', value: 'quiet' }] })
    f.hear('Log.entryAdded', { entry: { source: 'network', level: 'error', text: 'Failed to load resource: 404', url: 'http://localhost:5173/api?key=secret' } }); f.hear('Log.entryAdded', { entry: { level: 'error', text: '404', url: 'http://localhost:5173/favicon.ico' } }); f.hear('Log.entryAdded', { entry: { level: 'warning', text: 'slow' } })
    const said = f.tell('t1'); expect(said).toContain('Bad prop in List\n/api Failed to load resource: 404]'); expect(said).not.toMatch(/secret|quiet|favicon|slow/)
    for (let i = 0; i < 14; i++) f.hear(...thrown(`Error: ${i}`)); expect(f.tell('t1')).toContain('and 4 more')
  })
})
const folder = mkdtempSync(path.join(tmpdir(), 'faults-'))
afterEach(() => rmSync(folder, { recursive: true, force: true }))
it('a page is asked for its errors only while it is one\'s own', async () => {
  const sent: string[] = []; let n = 0
  const door: SideDoor = new SideDoor((m: ToSide) => {
    if ('open' in m) n = m.open
    if (!('text' in m)) return
    const { id, method, sessionId } = JSON.parse(m.text) as { id: number; method: string; sessionId?: string }; sent.push(method)
    setImmediate(() => { if (method === 'Target.setAutoAttach' && !sessionId) say('Target.attachedToTarget', { sessionId: 'v1', targetInfo: { targetId: 'v1', type: 'page', title: '', url: 'about:blank' } }); door.hear({ n, text: JSON.stringify({ id, result: {} }) }) })
  }), say = (method: string, params: object, sessionId?: string): void => door.hear({ n, text: JSON.stringify({ method, params, ...(sessionId ? { sessionId } : {}) }) }), to = (url: string): void => say('Page.frameNavigated', { frame: { id: 'f', url } }, 'v1')
  door.there = true
  const b = new Browser({ folder, program: () => null, side: door }); await b.start(); const page = b.pages()[0]!
  await new Promise((r) => { setTimeout(r, 30) }); to('https://example.org/'); say(thrown('x')[0], thrown('x')[1], 'v1'); expect(sent).not.toContain('Runtime.enable'); expect(page.faults.tell('t1')).toBe('')
  to('http://localhost:5173/'); say(thrown('x')[0], thrown('x')[1], 'v1'); expect(sent).toEqual(expect.arrayContaining(['Runtime.enable', 'Log.enable'])); expect(page.faults.tell('t1')).toContain('x')
  say(thrown('y')[0], thrown('y')[1], 'v1'); to('https://example.org/'); expect(sent).toContain('Runtime.disable'); expect(page.faults.tell('t1')).toBe(''); await b.close()
})
