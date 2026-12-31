import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { AppEvent, EventBody } from '@app/shared'
import { Place } from '../../src/agent/place.ts'
import { blocksIn, MadeThings } from '../../src/project/made.ts'
import { hasScript, marked } from '../../src/project/marked.ts'
import { DatabaseSync } from 'node:sqlite'
import { KeptApps } from '../../src/project/kept.ts'
import { ShowRoom } from '../../src/project/show.ts'

const over: (() => unknown)[] = []
afterEach(async () => { for (const f of over.splice(0)) await f() })
const page = (words: string): string => `<!doctype html>\n<html><head><title>Bakery</title></head>\n<body>\n<h1>${words}</h1>\n</body></html>`
const events = (all: EventBody[]): AppEvent[] => all.map((e, i) => ({ ...e, seq: i + 1, at: `2026-12-28T00:00:0${i}Z`, sessionId: 's' }) as AppEvent)
const says = (messageId: string, text: string): EventBody => ({ type: 'answer.done', messageId, text, thinking: '', stats: {} as never })

describe('lines in a page', () => {
  it('marks every element and leaves the rest as it is', () => {
    expect(marked('<p class="a > b">1 < 2</p>\n<br/>')).toBe('<p data-line="1" class="a > b">1 < 2</p>\n<br data-line="2"/>')
    expect(marked('<!-- <p> -->\n<script>if (a<b) "<p>"</script>\n<b>x</b>')).toBe('<!-- <p> -->\n<script data-line="2">if (a<b) "<p>"</script>\n<b data-line="3">x</b>')
    expect(marked('<p>open <b')).toBe('<p data-line="1">open <b')
    expect(hasScript('<button onclick="x()">')).toBe(true); expect(hasScript('<p>on time = now</p>')).toBe(false)
  })
})
describe('what the AI made', () => {
  it('finds whole pages and drawings in an answer, not a few lines', () => {
    expect(blocksIn(`Here:\n\`\`\`html\n${page('Hello')}\n\`\`\`\n`)).toEqual([{ kind: 'page', name: 'Bakery', text: page('Hello') }])
    expect(blocksIn('```svg\n<svg><circle/></svg>\n```')[0]!.kind).toBe('drawing'); expect(blocksIn('```html\n<b>x</b>\n```')).toEqual([])
  })
  it('puts the versions of one thing together', async () => {
    const made = new MadeThings({ events: () => events([says('a', `\`\`\`html\n${page('One')}\n\`\`\``), says('b', `\`\`\`html\n${page('Two')}\n\`\`\``), says('c', '```svg\n<svg></svg>\n```')]), place: () => null, data: () => Buffer.alloc(0), undo: () => null })
    const all = made.list('s'); expect(all.map((m) => [m.name, m.versions.length])).toEqual([['Drawing', 1], ['Bakery', 2]])
    expect((await made.get('s', all[1]!.id, 0)).text).toContain('One'); expect((await made.get('s', all[1]!.id, 1)).shown).toContain('<h1 data-line="4">Two')
    await expect(made.get('s', all[1]!.id, 2)).rejects.toThrow('no longer there')
  })
  it('puts in what lies beside a page, but nothing from outside the folder', async () => {
    const outer = mkdtempSync(path.join(tmpdir(), 'made-')), folder = mkdtempSync(path.join(outer, 'p-')); over.push(() => rmSync(outer, { recursive: true, force: true }))
    writeFileSync(path.join(folder, 'index.html'), '<link rel="stylesheet" href="a.css"><link rel="stylesheet" href="../b.css"><p>x</p>'); writeFileSync(path.join(folder, 'a.css'), 'p{color:red}'); writeFileSync(path.join(outer, 'b.css'), 'p{color:blue}')
    const made = new MadeThings({ events: () => events([{ type: 'answer.step', messageId: 'a', text: '', thinking: '', calls: [{ callId: 'c', tool: 'write_file', input: '{"path":"index.html"}' }], stats: {} as never }, { type: 'tool.saved', callId: 'c', before: 'x' }, { type: 'tool.saved', callId: 'c', before: 'x', after: 'y' }]), place: () => new Place(folder), data: () => Buffer.alloc(0), undo: () => null })
    const [one] = made.list('s'), view = await made.get('s', one!.id, 0)
    expect(one).toMatchObject({ name: 'index.html', from: 'folder' }); expect(view.shown).toContain('p{color:red}'); expect(view.shown).not.toContain('blue')
  })
})
describe('a page that is tried', () => {
  const get = (url: string, host?: string): Promise<{ status: number; rules: string; body: string }> => new Promise((ok, no) => { request(url, host ? { headers: { host } } : {}, (r) => { let body = ''; r.on('data', (d: Buffer) => { body += d.toString() }); r.on('end', () => ok({ status: r.statusCode!, rules: String(r.headers['content-security-policy']), body })) }).on('error', no).end() })
  it('is there only at its own address, and cut off', async () => {
    const room = new ShowRoom(); over.push(() => room.close())
    const url = await room.show('<p>x</p>'), good = await get(url)
    expect(good).toMatchObject({ status: 200, body: '<p>x</p>' }); expect(good.rules).toContain('sandbox allow-scripts'); expect(good.rules).not.toContain('allow-same-origin'); expect(good.rules).toContain("connect-src 'none'")
    expect((await get(new URL('/other', url).href)).status).toBe(404); expect((await get(url, 'evil.example')).status).toBe(404)
  })
})
describe('a small program that stays', () => {
  const send = (url: string, body: string): Promise<number> => new Promise((ok, no) => { request(url, { method: 'POST' }, (r) => { r.resume(); r.on('end', () => ok(r.statusCode!)) }).on('error', no).end(body) })
  it('keeps what it remembers, also when it is replaced', async () => {
    const db = new DatabaseSync(':memory:'), kept = new KeptApps({ db, onChange: () => {} }), room = new ShowRoom(); over.push(() => room.close(), () => db.close())
    const a = kept.add('s', 'm', ' My  list ', '<p>1</p>'), one = kept.open(a.id), url = await room.show(one.body, { all: one.memory, keep: one.keep })
    expect(a.name).toBe('My list'); expect(await send(`${url}/keep`, '{"x":"1"}')).toBe(204); expect(await send(`${url}/keep`, '{"x":1}')).toBe(413); expect(await send(url, '{}')).toBe(404)
    expect(kept.add('s', 'n', 'My list', '<p>3</p>').id).not.toBe(a.id); kept.remove(kept.list().find((k) => k.id !== a.id)!.id); expect(kept.add('s', 'm', 'Other', '<p>2</p>')).toMatchObject({ id: a.id, name: 'My list' }); expect(kept.open(a.id)).toMatchObject({ body: '<p>2</p>', memory: { x: '1' } }); kept.remove(a.id); expect(kept.list()).toEqual([])
  })
})
