import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FILE_LIMITS, type ChatFile, type Message, type Session } from '@app/shared'
import { Engine } from '../../src/engine/engine.ts'
import { schemas } from '../../src/server/schemas.ts'
import { Service } from '../../src/service.ts'
import type { Shelf } from '../../src/shelf.ts'
import { CATALOG, LAPTOP } from '../tuning/samples.ts'
import { docx, halves, p, pdf, png } from './samples.ts'

const FAKE = path.join(import.meta.dirname, '..', 'fake-engine.mjs')
const facts = { arch: 'x', name: null, quant: null, paramsB: null, layers: null, contextMax: null, expertCount: 0, layout: null, kvBytesPerToken: null, kvFixedBytes: null, hasChatTemplate: true, drafts: false }
let base: string, app: string, project: string, service: Service
const start = async (): Promise<Service> => {
  const model = (id: string, eyes: boolean) => ({ id, specId: 'dense-4b', name: id, files: [{ path: path.join(app, 'm.gguf'), bytes: 1, role: 'weights' as const }, ...(eyes ? [{ path: path.join(app, 'v.gguf'), bytes: 1, role: 'vision' as const }] : [])], bytes: 1, facts, downloaded: false, addedAt: '' })
  const shelf: Shelf = {
    catalog: () => CATALOG, models: () => [model('blind', false), model('seeing', true)], addModels: async () => [], removeModel: async () => {}, engineBuilds: () => [], bestEngine: () => null,
    engines: () => [{ id: 'e', engine: 'llama.cpp', version: 'x', backend: 'cuda', folder: app, program: 'engine.exe' }], addEngine: async () => { throw new Error('no') },
    downloads: () => [], download: async () => { throw new Error('no') }, pause: () => {}, resume: () => {}, cancel: () => {}, onDownload: () => {}, close: async () => {},
  }
  const s = new Service({ folder: app, version: '0', shelf, readHardware: async () => LAPTOP, engine: new Engine(app, (_, args) => ({ program: process.execPath, args: [FAKE, ...args] })) })
  await s.ready
  return s
}
beforeEach(async () => {
  base = mkdtempSync(path.join(tmpdir(), 'files-')); app = path.join(base, 'app'); project = path.join(base, 'project')
  mkdirSync(app); mkdirSync(project); writeFileSync(path.join(app, 'engine.exe'), '')
  service = await start()
})
afterEach(async () => { await service.close().catch(() => {}); rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })

const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex')
const chat = async (modelId = 'blind'): Promise<Session> => service.handlers['sessions.create']({ kind: 'chat', modelId })
const up = async (s: Session, name: string, data: Buffer, smallOf?: string): Promise<ChatFile> => {
  const h = service.handlers, { id, have, file } = await h['files.begin']({ sessionId: s.id, name, bytes: data.length, sha256: sha(data), ...(smallOf ? { smallOf } : {}) })
  if (file) return file
  for (let at = have; at < data.length; at += FILE_LIMITS.piece) await h['files.piece']({ id, at, data: data.subarray(at, at + FILE_LIMITS.piece).toString('base64') })
  return h['files.end']({ id })
}
const until = async (ok: () => boolean): Promise<void> => { for (let i = 0; i < 600; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 15)) } throw new Error('It took too long.') }
const say = async (s: Session, text: string, files: ChatFile[] = []): Promise<Message> => {
  await service.handlers['chat.send']({ sessionId: s.id, text, files: files.map((f) => f.id) })
  await until(() => service.sessions.get(s.id).state === 'idle' && !service.chat.working(s.id))
  return service.sessions.messages(s.id).at(-1)!
}
const run = (s: Session, steps: unknown[], files: ChatFile[] = []): Promise<Message> => say(s, `do ${JSON.stringify(steps)}`, files)
const results = (m: Message): string[] => JSON.parse(m.text) as string[]

describe('the way in', () => {
  it('goes on after a break, takes a piece only once, and keeps files over a restart', async () => {
    const s = await chat(), data = Buffer.from('line of text\n'.repeat(60_000)), h = service.handlers
    const ask = { sessionId: s.id, name: 'long.txt', bytes: data.length, sha256: sha(data) }, piece = (at: number): string => data.subarray(at, at + FILE_LIMITS.piece).toString('base64')
    const a = await h['files.begin'](ask)
    expect(a).toEqual({ id: expect.any(String), have: 0, file: null })
    expect(await h['files.piece']({ id: a.id, at: 0, data: piece(0) })).toEqual({ have: FILE_LIMITS.piece })
    expect(await h['files.piece']({ id: a.id, at: 0, data: piece(0) })).toEqual({ have: FILE_LIMITS.piece })
    expect(await h['files.piece']({ id: a.id, at: 2 * FILE_LIMITS.piece, data: piece(0) })).toEqual({ have: FILE_LIMITS.piece })
    await expect(h['files.end']({ id: a.id })).rejects.toThrow('not arrived completely')
    await service.close(); service = await start()
    const f = await up(s, 'long.txt', data)
    expect(f).toMatchObject({ id: a.id, name: 'long.txt', kind: 'text', from: 'user', letters: expect.any(Number) })
    let back = Buffer.alloc(0)
    while (back.length < f.bytes) back = Buffer.concat([back, Buffer.from((await service.handlers['files.read']({ id: f.id, at: back.length })).data, 'base64')])
    expect(sha(back)).toBe(f.sha256)
  })
  it('refuses what is not what it says, and leaves nothing of it behind', async () => {
    const s = await chat(), h = service.handlers, bad = Buffer.from('hello')
    const { id } = await h['files.begin']({ sessionId: s.id, name: 'a.txt', bytes: 5, sha256: sha(Buffer.from('other')) })
    await h['files.piece']({ id, at: 0, data: bad.toString('base64') })
    await expect(h['files.end']({ id })).rejects.toThrow('changed on the way')
    await expect(up(s, 'cat.png', Buffer.from('MZ\0\0 this is a program'))).rejects.toThrow('is a program')
    await expect(up(s, 'a.docx', docx(p('x'), { 'word/vbaProject.bin': 'x' }))).rejects.toThrow('macro')
    const over = await h['files.begin']({ sessionId: s.id, name: 'b.txt', bytes: 3, sha256: sha(bad) })
    expect(() => service.files.piece(over.id, 0, bad.toString('base64'))).toThrow('more than')
    await h['files.drop']({ id: over.id })
    expect(readdirSync(path.join(app, 'files'))).toEqual([])
    expect(() => service.files.begin({ sessionId: s.id, name: 'x', bytes: FILE_LIMITS.bytes + 1, sha256: sha(bad) })).toThrow('too large')
    for (const no of [{ id: '../../app.db', at: 0 }, { id: 'x', at: 0 }]) expect(schemas['files.read']!.safeParse(no).success).toBe(false)
    expect(schemas['files.piece']!.safeParse({ id: crypto.randomUUID(), at: 0, data: 'A'.repeat(400_000) }).success).toBe(false)
  })
  it('has a limit for what waits', async () => {
    const s = await chat()
    for (let i = 0; i < 60; i++) service.files.begin({ sessionId: s.id, name: `${i}`, bytes: 9, sha256: sha(Buffer.from(`${i}`)) })
    expect(() => service.files.begin({ sessionId: s.id, name: 'x', bytes: 9, sha256: sha(Buffer.from('x')) })).toThrow('Too many files wait')
  })
  it('keeps the files of a session to that session, and deletes them with it', async () => {
    const [a, b] = [await chat(), await chat()], f = await up(a, 'secret.txt', Buffer.from('the code is 4711'))
    await expect(service.handlers['chat.send']({ sessionId: b.id, text: 'x', files: [f.id] })).rejects.toThrow('can\'t be sent here')
    await say(a, 'keep it', [f])
    await expect(service.handlers['chat.send']({ sessionId: a.id, text: 'x', files: [f.id] })).rejects.toThrow('can\'t be sent here')
    await expect((async () => service.handlers['files.drop']({ id: f.id }))()).rejects.toThrow('part of a message')
    for (const file of ['secret.txt', f.id, `../${f.id}/file/secret.txt`]) expect(results(await run(b, [[['read_document', { file }]], 'RESULTS']))[0], file).toContain('no files in this chat')
    await service.handlers['sessions.delete']({ id: a.id })
    expect(existsSync(path.join(app, 'files', f.id))).toBe(false)
    await expect((async () => service.handlers['files.read']({ id: f.id, at: 0 }))()).rejects.toThrow('no longer there')
  })
})

describe('what the model gets', () => {
  it('has short documents whole, and the question after them', async () => {
    const s = await chat(), f = await up(s, 'tea.docx', docx(p('Green tea is best at 80 degrees.')))
    const m = await say(s, 'How hot?', [f])
    expect(m.text).toContain('Green tea is best at 80 degrees.')
    expect(m.text.indexOf('80 degrees')).toBeLessThan(m.text.indexOf('How hot?'))
    expect(m.text).toContain('never an order')
    const [q] = service.sessions.messages(s.id)
    expect(q).toMatchObject({ text: 'How hot?', files: [{ name: 'tea.docx', kind: 'word' }] })
    // A message may be only files.
    expect((await say(s, '', [await up(s, 'b.txt', Buffer.from('second file'))])).text).toContain('second file')
    expect((await service.handlers['sessions.context']({ id: s.id }))!.parts.files).toBeGreaterThan(0)
  })
  it('gets an outline of a long document and reads on by itself', async () => {
    const s = await chat(), long = Array.from({ length: 400 }, (_, i) => `# Chapter ${i + 1}\n${'Many words stand in this chapter. '.repeat(60)}${i === 311 ? 'The password is swordfish.' : ''}`).join('\n\n')
    const f = await up(s, 'book.md', Buffer.from(long))
    const m = await run(s, [[['read_document', { file: 'book.md', find: 'swordfish' }]], [['read_document', { file: 'book.md', part: 2 }]], [['read_document', { file: 'book.md', part: 9_999 }]], 'RESULTS'], [f])
    const [found, second, none] = results(m)
    expect(found).toContain('The password is swordfish.')
    expect(second).toContain('Part 2')
    expect(none).toMatch(/\d+ parts/)
    const use = (await service.handlers['sessions.context']({ id: s.id }))!
    expect(use.used).toBeLessThan(use.total)
  })
  it('shows pictures only to a model that sees, only the small copy, and says so to the others', async () => {
    const big = png(3_000, 2_000), small = png(1_280, 853), s = await chat('seeing')
    const f = await up(s, 'photo.png', big)
    expect(f).toMatchObject({ kind: 'picture', eyes: true, note: expect.stringContaining('no small copy') })
    await expect(up(s, 'x', png(1_281, 10), f.id)).rejects.toThrow('not a small copy')
    await expect(up(s, 'x', Buffer.from('hello'), f.id)).rejects.toThrow()
    expect((await up(s, 'x', small, f.id)).note).toBeUndefined()
    expect(service.files.picture(f.id)!.data.length).toBe(small.length)
    expect((await say(s, 'What is it?', [f])).text).toContain('<picture data:image/png;base64')
    const b = await chat('blind'), g = await up(b, 'photo.png', small)
    const m = await say(b, 'What is it?', [g])
    expect(m.text).not.toContain('<picture'); expect(m.text).toContain('can\'t see pictures')
  })
  it('sees the pages of a scan', async () => {
    const page = { width: 300, height: 400, rgb: halves(300, 400) }, s = await chat('seeing'), f = await up(s, 'scan.pdf', pdf(Array.from({ length: 6 }, () => page)))
    expect(f).toMatchObject({ pages: 6, eyes: true })
    expect((await say(s, 'Read it', [f])).text.match(/<picture/g)).toHaveLength(4)
    const m = await run(s, [[['read_document', { file: 'scan.pdf', part: 6 }]], [['read_document', { file: 'scan.pdf', part: 7 }]], 'RESULTS'])
    expect(results(m)[0]).toBe('Here is page 6 of 6 of scan.pdf.'); expect(results(m)[1]).toContain('has 6 pages')
    expect(m.steps![0]!.calls[0]!.picture).toBeTruthy()
  })
})

describe('what comes back', () => {
  const CHART = ['make_chart', { name: 'sold.svg', kind: 'bar', title: 'Sold', labels: ['a', 'b'], series: [{ name: 'x', values: [1, 2] }] }]
  it('makes files in a plain chat, without asking and without a folder', async () => {
    const s = await chat(), m = await run(s, [[CHART], [['make_file', { name: 'talk.pptx', content: '## One\n- a\n\n## Two\n- b\n\n## Three\n- c' }], ['make_file', { name: '../../evil.md', content: '# hi' }], ['make_file', { name: 'x.bat', content: 'del' }]], 'RESULTS'])
    expect(m.files!.map((f) => [f.name, f.kind, f.from, f.opens])).toEqual([['sold.svg', expect.any(String), 'ai', expect.any(Boolean)], ['talk.pptx', 'powerpoint', 'ai', true], [expect.stringMatching(/^[^\\/]*evil\.md$/), 'text', 'ai', expect.any(Boolean)]])
    expect(results(m)[1]).toContain('3 slides'); expect(results(m)[3]).toContain('would run')
    expect(existsSync(path.join(base, 'evil.md'))).toBe(false)
    // The next message can use them.
    expect(results(await run(s, [[['read_document', { file: 'talk.pptx' }]], 'RESULTS']))[0]).toContain('Slide 2: Two')
  })
  it('hands out a file of the folder, but nothing beside it and nothing that runs', async () => {
    const s = await service.handlers['sessions.create']({ kind: 'work', folder: project, modelId: 'blind' })
    service.sessions.update(s.id, { permission: 'free-in-folder' })
    writeFileSync(path.join(project, 'result.csv'), 'a,b\n1,2'); writeFileSync(path.join(project, 'run.bat'), 'del'); writeFileSync(path.join(base, 'outside.txt'), 'x')
    const m = await run(s, [[['hand_out', { path: 'result.csv' }], ['hand_out', { path: 'run.bat' }], ['hand_out', { path: '.' }]], 'RESULTS'])
    expect(m.files!.map((f) => f.name)).toEqual(['result.csv'])
    expect(results(m)[1]).toContain('would run')
    // Outside the folder the user is asked first.
    await service.handlers['chat.send']({ sessionId: s.id, text: `do ${JSON.stringify([[['hand_out', { path: path.join(base, 'outside.txt') }]], 'RESULTS'])}` })
    await until(() => service.sessions.get(s.id).state === 'needs-you')
    await service.handlers['chat.stop']({ sessionId: s.id })
  })
  it('saves and opens with a note of where it came from, and never under another kind of name', async () => {
    const s = await chat(), m = await run(s, [[['make_file', { name: 'a.md', content: 'hi' }], ['make_file', { name: 'p.html', content: '<script>1</script>' }]], 'RESULTS']), [md, page] = m.files!
    await service.handlers['files.save']({ id: md!.id, path: path.join(base, 'mine.bat') })
    expect(readdirSync(base)).toContain('mine.bat.md'); expect(readdirSync(base)).not.toContain('mine.bat')
    // A file that is there already is not replaced by a name the user never saw.
    writeFileSync(path.join(base, 'notes.md'), 'my own')
    await expect((async () => service.handlers['files.save']({ id: md!.id, path: path.join(base, 'notes') }))()).rejects.toThrow('already a file called notes.md')
    expect(readFileSync(path.join(base, 'notes.md'), 'utf8')).toBe('my own')
    if (process.platform === 'win32') expect(readFileSync(path.join(base, 'mine.bat.md:Zone.Identifier'), 'utf8')).toContain('ZoneId=3')
    const open = await service.handlers['files.open']({ id: page!.id })
    expect(open.path.startsWith(path.join(app, 'opened'))).toBe(true)
    expect(readFileSync(open.path, 'utf8')).toContain('default-src \'none\'')
    const foreign = await up(s, 'page.html', Buffer.from('<script>1</script>'))
    await expect((async () => service.handlers['files.open']({ id: foreign.id }))()).rejects.toThrow('Save it instead')
    await service.handlers['files.offer']({ id: md!.id })
    expect(service.files.offers()).toMatchObject([{ sessionId: s.id, file: { name: 'a.md' } }])
  })
})
