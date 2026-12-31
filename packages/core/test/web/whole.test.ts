import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Message, Push } from '@app/shared'
import { Engine } from '../../src/engine/engine.ts'
import { Service } from '../../src/service.ts'
import type { Shelf } from '../../src/shelf.ts'
import { CATALOG, LAPTOP } from '../tuning/samples.ts'
import { PNG, world, you, type World } from './helpers.ts'

const FAKE = join(import.meta.dirname, '..', 'fake-engine.mjs')
const facts = { arch: 'x', name: null, quant: null, paramsB: null, layers: null, contextMax: null, expertCount: 0, layout: null, kvBytesPerToken: null, kvFixedBytes: null, hasChatTemplate: true, drafts: false }
let w: World, folder: string, service: Service
const start = async (): Promise<Service> => {
  const shelf: Shelf = {
    catalog: () => CATALOG, models: () => [{ id: 'm1', specId: 'dense-4b', name: 'Small', files: [{ path: join(folder, 'm.gguf'), bytes: 1, role: 'weights' }], bytes: 1, facts, downloaded: false, addedAt: '' }], addModels: async () => [], removeModel: async () => {},
    engineBuilds: () => [], bestEngine: () => null, engines: () => [{ id: 'e', engine: 'llama.cpp', version: 'x', backend: 'cuda', folder, program: 'engine.exe' }], addEngine: async () => { throw new Error('no') },
    downloads: () => [], download: async () => { throw new Error('no') }, pause: () => {}, resume: () => {}, cancel: () => {}, onDownload: () => {}, close: async () => {},
  }
  const s = new Service({ folder, version: '0', shelf, readHardware: async () => LAPTOP, web: w.options, engine: new Engine(folder, (_, args) => ({ program: process.execPath, args: [FAKE, ...args] })) })
  await s.ready
  await s.web.set({ service: 'you', on: true })
  return s
}
beforeEach(async () => {
  w = await world(); folder = mkdtempSync(join(tmpdir(), 'webway-')); mkdirSync(folder, { recursive: true }); writeFileSync(join(folder, 'engine.exe'), ''); service = await start()
  w.services['api.you.com'] = () => ({ text: you([1, 2, 3, 4].map((n) => ({ title: `Soup ${n}`, url: `http://s${n}.test/`, snippets: [`Soup number ${n}`], thumbnail_url: `http://s${n}.test/p.png` }))) })
  w.sites['s1.test/p.png'] = PNG
})
afterEach(async () => { await service.close().catch(() => {}); await w.end(); rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })
async function ask(id: string, script: unknown[]): Promise<Message> {
  const { finished } = service.chat.send(id, `do ${JSON.stringify(script)}`); await finished
  return service.sessions.messages(id).at(-1)!
}

describe('the web in a session', () => {
  it('finds, shows and remembers, also after a restart', async () => {
    const early: Push['web.found'][] = []
    service.onPush((t, data) => { if (t === 'web.found') early.push(data as Push['web.found']) })
    const { id } = await service.handlers['sessions.create']({ kind: 'chat' })
    const m = await ask(id, [[['search_web', { question: 'soup' }]], 'Soup is good [1].']), call = m.steps![0]!.calls[0]!
    expect(call).toMatchObject({ state: 'done', risk: 'read', summary: 'Search the web for soup', web: { sources: [{ n: 1, picture: { site: 's1.test' } }, { n: 2 }, { n: 3 }, { n: 4 }] } })
    expect(m.stats!.webAsked).toContain('You.com'); expect(m.stats!.webOpened).toContain('s1.test')
    expect(early[0]).toMatchObject({ sessionId: id, callId: call.id })
    const p = await service.handlers['web.picture']({ id: call.web!.sources[0]!.picture!.id })
    expect(p).toEqual({ type: 'image/png', data: PNG.toString('base64') })
    await service.close(); service = await start()
    expect(service.sessions.messages(id).at(-1)!.steps![0]!.calls[0]!.web).toEqual(call.web)
    // The number still means the same page.
    const next = await ask(id, [[['read_page', { page: '1' }]], 'x'])
    expect(next.steps![0]!.calls[0]!.output).toContain('does not exist any more')
  }, 30_000)
  it('says that nothing was asked when the answer was already here', async () => {
    const { id } = await service.handlers['sessions.create']({ kind: 'chat' })
    for (const n of [1, 2, 3, 4]) w.sites[`s${n}.test/`] = `<body><p>${'Words about soup. '.repeat(30)}</p></body>`
    await ask(id, [[['search_web', { question: 'soup' }]], 'a'])
    const other = await service.handlers['sessions.create']({ kind: 'chat' }), before = w.asked.length + w.opened.filter((o) => !o.endsWith('.png')).length
    const m = await ask(other.id, [[['search_web', { question: 'soup' }]], 'b'])
    expect(w.asked.length + w.opened.filter((o) => !o.endsWith('.png')).length).toBe(before)
    expect(m.stats!.webAsked).toBeUndefined()
  }, 30_000)
  it('isn\'t there when it is off, for one session or for all', async () => {
    const { id } = await service.handlers['sessions.create']({ kind: 'chat' })
    await service.handlers['sessions.update']({ id, web: false })
    expect((await ask(id, [[['search_web', { question: 'soup' }]], 'x'])).steps![0]!.calls[0]!.output).toContain('There is no tool called search_web')
    const other = await service.handlers['sessions.create']({ kind: 'chat' })
    service.handlers['settings.set']({ web: false })
    expect((await ask(other.id, [[['search_web', { question: 'soup' }]], 'x'])).steps![0]!.calls[0]!.output).toContain('There is no tool called search_web')
    expect(w.asked).toEqual([])
  }, 30_000)
  it('reads a PDF in the locked reader, and leaves nothing of it', async () => {
    const stream = 'BT /F1 12 Tf 72 720 Td (The bridge is 412 metres long.) Tj ET', parts = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', `<</Length ${stream.length}>>stream\n${stream}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']
    let pdf = '%PDF-1.4\n'; const at = parts.map((p, i) => { const n = pdf.length; pdf += `${i + 1} 0 obj${p}endobj\n`; return n }), x = pdf.length
    pdf += `xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`
    w.sites['doc.test/bridge.pdf'] = { body: Buffer.from(pdf), type: 'application/pdf' }
    const page = await service.web.read('http://doc.test/bridge.pdf', { asked: new Set(), opened: new Set() })
    expect([page.title, page.blocks.join()]).toEqual(['bridge.pdf', expect.stringContaining('412 metres')])
    await expect(service.web.read('http://doc.test/none.pdf', { asked: new Set(), opened: new Set() })).rejects.toThrow()
  }, 30_000)
})
