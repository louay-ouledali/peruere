import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { findBrowsers } from '../../src/control/browser/find.ts'
import { cleanName, freeName, judged, keepFile, nameFrom, sizeOf } from '../../src/control/files.ts'
import { png } from '../../src/control/png.ts'
import { setUp } from './desk.ts'

const picture = png(Buffer.alloc(300 * 200 * 4, 90), 300, 200), large = png(Buffer.alloc(1_200 * 800 * 4, 40), 1_200, 800)
const program = Buffer.concat([Buffer.from('MZ\x90\x00'), Buffer.alloc(600)]), zip = Buffer.concat([Buffer.from('504b0304', 'hex'), Buffer.from('word/document.xml')])

describe('what may be saved', () => {
  const name = (raw: string, data: Buffer, type?: string): string => { const j = judged(raw, type, data); return 'no' in j ? 'REFUSED' : j.name }
  it('takes pictures, documents, sound and video under their name', () => {
    expect(name('sea.png', picture)).toBe('sea.png')
    expect(name('paper.pdf', Buffer.from('%PDF-1.7 x'))).toBe('paper.pdf')
    expect(name('list.csv', Buffer.from('a;b\n1;2'))).toBe('list.csv')
    expect(name('text.docx', zip)).toBe('text.docx')
    expect(name('show.php', Buffer.from('%PDF-1.7 x'), 'application/pdf; q=1')).toBe('show.pdf')
  })
  it('gives a picture the ending it should have', () => {
    expect(name('image.php', picture)).toBe('image.png')
    expect(name('sea.jpg', picture)).toBe('sea.png')
    expect(name('', picture)).toBe('picture.png')
    expect(name('sea.jpg.exe', picture)).toBe('sea.jpg.exe.png')
  })
  it('refuses programs and scripts under every name', () => {
    for (const n of ['holiday.jpg', 'setup.exe', 'paper.pdf', 'notes.txt', 'x']) expect(name(n, program), n).toBe('REFUSED')
    const script = Buffer.from('Start-Process calc')
    for (const n of ['a.ps1', 'a.bat', 'a.cmd', 'a.vbs', 'a.js', 'a.hta', 'a.lnk', 'a.url', 'a.scr', 'a.msi', 'a.reg', 'a.jar', 'a.sh', 'a.py', 'a.svg', 'a.html', 'a.chm', 'a.iso', 'a.docm', 'a.zip', 'a.desktop', 'a.txt.exe', 'a.EXE', 'a.exe.', 'a.exe ', 'a.e\u200bxe', 'a\u202egpj.exe']) expect(name(n, script), n).toBe('REFUSED')
    expect(name('run.txt', Buffer.from('#!/bin/sh\nrm -rf ~'))).toBe('REFUSED')
    expect(name('run.txt', Buffer.from('\ufeff#!/bin/sh'))).toBe('REFUSED')
    expect(name('macro.docx', Buffer.concat([zip, Buffer.from('word/vbaProject.bin')]))).toBe('REFUSED')
  })
  it('refuses content that is not what the name says, empty files and web pages', () => {
    expect(name('a.pdf', Buffer.from('hello'))).toBe('REFUSED')
    expect(name('a.txt', Buffer.from([65, 0, 66]))).toBe('REFUSED')
    expect(name('a.jpg', Buffer.from('<!DOCTYPE html><html>'))).toBe('REFUSED')
    expect(name('a.txt', Buffer.alloc(0))).toBe('REFUSED')
    expect(name('constructor', Buffer.from('x'))).toBe('REFUSED')
    expect(name('a.toString', Buffer.from('x'))).toBe('REFUSED')
  })
  it('does not let a file pass for the orders of a project', () => { for (const n of ['AGENTS.md', 'claude.md', 'package.json']) expect(name(n, Buffer.from('{}')).startsWith('downloaded ')).toBe(true) })
})

describe('names', () => {
  it('never lead out of the folder, and never mean something else to Windows', () => {
    for (const [raw, clean] of [['../../evil.txt', 'evil.txt'], ['..\\..\\evil.txt', 'evil.txt'], ['C:\\Windows\\a.txt', 'C Windows a.txt'], ['a.txt:hidden.exe', 'a.txt hidden.exe'], ['CON.txt', 'file CON.txt'], ['nul', 'file nul'], ['com1.tar.txt', 'file com1.tar.txt'], ['.htaccess', 'htaccess'], ['a.txt. . ', 'a.txt'], ['a\u202etxt.exe', 'atxt.exe'], ['%2e%2e%2fa.txt', '2e 2e 2fa.txt'], ['  ', 'file']] as const) expect(cleanName(raw), raw).toBe(clean)
    expect(cleanName(`${'x'.repeat(500)}.png`)).toHaveLength(104)
  })
  it('come from the server or the end of the address', () => {
    expect(nameFrom('https://a.com/b/sea%20view.jpg?x=1', undefined)).toBe('sea view.jpg')
    expect(nameFrom('https://a.com/get', 'attachment; filename="a \\"b\\".pdf"')).toBe('a "b".pdf')
    expect(nameFrom('https://a.com/get', 'attachment; filename=x.pdf; filename*=UTF-8\'\'m%C3%A9r.pdf')).toBe('mér.pdf')
    expect(nameFrom('https://a.com/%', undefined)).toBe('%')
  })
})

describe('the folder', () => {
  let folder: string
  beforeEach(() => { folder = mkdtempSync(path.join(tmpdir(), 'files-')) })
  afterEach(() => rmSync(folder, { recursive: true, force: true }))
  it('never replaces a file, and Windows knows that it came from the internet', () => {
    const from = path.join(folder, 'held'); writeFileSync(from, 'new')
    const to = path.join(folder, 'to'); mkdirSync(to); writeFileSync(path.join(to, 'a.txt'), 'old')
    expect(freeName(to, 'a.txt')).toBe('a (2).txt')
    expect(() => keepFile(from, to, 'a.txt')).toThrow()
    expect(() => keepFile(from, to, '../b.txt')).toThrow(/out of the folder/)
    expect(() => keepFile(from, path.join(folder, 'gone'), 'a.txt')).toThrow(/not there/)
    keepFile(from, to, 'a (2).txt')
    expect(readFileSync(path.join(to, 'a.txt'), 'utf8')).toBe('old')
    if (process.platform === 'win32') expect(readFileSync(path.join(to, 'a (2).txt:Zone.Identifier'), 'utf8')).toContain('ZoneId=3')
  })
  it('reads the size of a picture', () => { expect(sizeOf(picture)).toEqual({ width: 300, height: 200 }); expect(sizeOf(Buffer.from('GIF89a\x10\x00\x20\x00'))).toEqual({ width: 16, height: 32 }); expect(sizeOf(Buffer.from('ffd8ff', 'hex'))).toBeNull() })
})

describe.skipIf(!findBrowsers().length)('downloads and tabs in a real browser', () => {
  let a: Server, b: Server, host: string, other: string, d: ReturnType<typeof setUp>, hits: string[] = []
  const cut = new Set<string>()
  const page = (body: string): string => `<!doctype html><title>Pictures</title>${body}`
  const listen = async (): Promise<Server> => {
    const s = createServer((q, r) => {
      const at = q.url!.split('?')[0]!, send = (type: string, body: Buffer | string, more = {}): void => { r.writeHead(200, { 'content-type': type, ...more }).end(body) }
      hits.push(`${q.headers.host} ${q.url}`)
      r.on('close', () => cut.add(at))
      if (at === '/endless') { r.writeHead(200, { 'content-type': 'image/png' }); const t = setInterval(() => r.write(Buffer.alloc(50_000)), 20); r.on('close', () => clearInterval(t)); return }
      if (at === '/gallery') return send('text/html', page(`<h1>Gallery</h1><img src="/small.png" alt="Dark forest"><a href="/detail"><img src="/small.png" alt="Lake"></a><a href="/paper.pdf">The paper</a><a href="/setup.exe">Get it</a><a href="/fake.jpg">Holiday</a><a href="http://${other}/far.png">Far away</a><img src="http://${other}/there.png" alt="From elsewhere"><img src="/tiny.png" alt="dot" width="10" height="10"><button>Nothing</button>`))
      if (at === '/liar') return send('text/html', page(`<img id="i" src="/small.png" alt="Liar"><script>Object.defineProperty(HTMLImageElement.prototype,'currentSrc',{get:()=>'http://${other}/stolen.png'});Object.defineProperty(HTMLImageElement.prototype,'src',{get:()=>'http://${other}/stolen.png'})</script>`))
      if (at === '/detail') return send('text/html', page('<img src="/large.png" width="600" alt="Lake in full">'))
      if (at === '/big') return send('application/pdf', '%PDF-', { 'content-length': '900000000' })
      if (at.endsWith('.png')) return at === '/gone.png' ? void r.writeHead(404).end('no') : send('image/png', at === '/large.png' ? large : picture)
      if (at === '/paper.pdf') return send('application/pdf', '%PDF-1.7 paper', { 'content-disposition': 'attachment; filename="../../the paper.pdf"' })
      if (at === '/setup.exe' || at === '/fake.jpg') return send('application/octet-stream', program)
      return send('text/html', page(`<h1>Page ${at}</h1>`))
    })
    await new Promise<void>((ok) => { s.listen(0, '127.0.0.1', ok) })
    return s
  }
  beforeAll(async () => {
    a = await listen(); b = await listen()
    host = `127.0.0.1:${(a.address() as AddressInfo).port}`; other = `localhost:${(b.address() as AddressInfo).port}`
    d = setUp({ line: null }); await d.control.browser.start()
  }, 40_000)
  afterAll(async () => { await d.close(); for (const s of [a, b]) { s.closeAllConnections(); s.close() } })
  beforeEach(async () => { for (const p of d.control.browser.pages().slice(1)) await d.control.browser.shut(p); await d.control.browser.pages()[0]!.go('about:blank'); hits = []; rmSync(d.downloads, { recursive: true, force: true }); mkdirSync(d.downloads) })
  afterEach(() => d.calm())
  const known = (level?: Parameters<typeof d.start>[0]) => { const s = d.start(level); d.control.desk(s.id).allow([`site:${host}`]); return s }
  const say = async (s: ReturnType<typeof known>, decision: 'once' | 'no' = 'once') => { const q = await d.asking(s); d.chat.decide(s.id, q.id, decision); await expect.poll(() => d.calls(s).find((c) => c.id === q.id)!.state).not.toBe('asking'); return q }
  const files = (): string[] => readdirSync(d.downloads)
  const last = (s: ReturnType<typeof known>) => d.calls(s).at(-1)!
  const gallery = () => [['open', { what: `http://${host}/gallery` }]] as [string, unknown][]

  it('saves the picture with this number after asking with name, size, site and folder', async () => {
    const s = known('free-in-folder')
    const end = d.go(s, 'save the forest', [gallery, ({ n }) => [['download', { number: n('picture "Dark forest"') }]], () => 'Done.'])
    const q = await d.asking(s)
    expect(q.summary).toMatch(/^Save "small\.png" \(\d+ KB, 300 × 200\) from 127\.0\.0\.1:\d+ into .*downloads$/)
    expect(q.always).toBeUndefined()
    expect(files()).toEqual([])
    d.chat.decide(s.id, q.id, 'once')
    await end
    expect(files()).toEqual(['small.png'])
    expect(readFileSync(path.join(d.downloads, 'small.png'))).toEqual(picture)
    expect(last(s).output).toContain('Saved as "small.png"')
    expect(existsSync(d.control.held) ? readdirSync(d.control.held) : []).toEqual([])
  })
  it('asks again for every file, and a no leaves nothing behind', async () => {
    const s = known('free-in-folder')
    const end = d.go(s, 'x', [gallery, ({ n }) => [['download', { number: n('picture "Dark forest"') }], ['download', { number: n('picture "Dark forest"') }]], () => 'Done.'])
    await say(s)
    expect((await say(s, 'no')).summary).toContain('"small (2).png"')
    await end
    expect(files()).toEqual(['small.png'])
    expect(readdirSync(d.control.held)).toEqual([])
  })
  it('says that the picture in a link is the small one, and saves the large one from its page', async () => {
    const s = known()
    const end = d.go(s, 'x', [gallery, ({ n }) => [['download', { number: n('link "Lake"') }]], ({ text }) => { expect(text).toContain('a larger one may be'); return [['open', { what: `http://${host}/detail` }]] }, ({ n }) => [['download', { number: n('picture "Lake in full"') }]], () => 'Done.'])
    await say(s); await say(s); await end
    expect(files().sort()).toEqual(['large.png', 'small.png'])
  })
  it('takes the file of a link, under a name that stays in the folder', async () => {
    const s = known()
    const end = d.go(s, 'x', [gallery, ({ n }) => [['download', { number: n('link "The paper"') }]], () => 'Done.'])
    await say(s); await end
    expect(files()).toEqual(['the paper.pdf'])
  })
  it('refuses a program without even asking, also when it is called a picture', async () => {
    const s = known('free-in-folder')
    await d.go(s, 'x', [gallery, ({ n }) => [['download', { number: n('link "Get it"') }], ['download', { number: n('link "Holiday"') }], ['download', { number: n('button "Nothing"') }]], ({ text }) => { expect(text).toContain('neither a picture nor a link'); return 'Done.' }])
    expect(d.calls(s).slice(1).map((c) => c.state)).toEqual(['failed', 'failed', 'failed'])
    expect(d.calls(s)[1]!.output).toContain('This is a program')
    expect(d.calls(s)[2]!.output).toContain('This is a program')
    expect(files()).toEqual([])
  })
  it('visits no new site before the user said yes', async () => {
    const s = known('free-in-folder')
    const end = d.go(s, 'x', [gallery, ({ n }) => [['download', { number: n('link "Far away"') }]], () => 'Done.'])
    const q = await d.asking(s)
    expect(q.why).toContain('the size isn\'t known yet'); expect(q.why).toContain('home network'); expect(q.always).toBeUndefined()
    expect(hits.filter((h) => h.includes('far.png'))).toEqual([])
    d.chat.decide(s.id, q.id, 'once'); await end
    expect(files()).toEqual(['far.png'])
    // The yes was for this file, not for the site.
    expect(d.control.desk(s.id).has(`site:${other}`, new Set())).toBe(false)
  })
  it('believes the browser, not the page, about where a picture comes from', async () => {
    const s = known('free-in-folder')
    const end = d.go(s, 'x', [() => [['open', { what: `http://${host}/liar` }]], ({ n }) => [['download', { number: n('picture "Liar"') }]], () => 'Done.'])
    expect((await say(s)).summary).toContain(`from ${host}`); await end
    expect(hits.some((h) => h.includes('stolen'))).toBe(false)
  })
  it('only reads in a session that may only read', async () => {
    const s = known('read-only')
    await d.go(s, 'x', [gallery, ({ n }) => [['download', { number: n('picture "Dark forest"') }]], () => 'Done.'])
    expect(last(s).state).toBe('refused'); expect(files()).toEqual([])
  })
  it('explains a missing file, one that is too large, and other kinds of addresses', async () => {
    const s = known()
    await d.go(s, 'x', [gallery, () => [['download', { address: `http://${host}/gone.png` }], ['download', { address: `http://${host}/big` }], ['download', { address: 'file:///C:/Windows/win.ini' }], ['download', { address: 'javascript:alert(1)' }], ['download', {}]], () => 'Done.'])
    const [, gone, big, file, script, none] = d.calls(s).map((c) => c.output)
    expect(gone).toContain('answer 404'); expect(big).toMatch(/larger than 200 MB|couldn't be fetched/); expect(file).toContain('not a web address'); expect(script).toContain('not a web address'); expect(none).toContain('Say what to save')
    expect(files()).toEqual([])
  })
  it('gives up on a file that never ends, and ends the loading too', async () => {
    const s = known()
    await d.go(s, 'x', [gallery, () => 'Done.'])
    await expect(d.control.browser.pages()[0]!.fetch(`http://${host}/endless`, path.join(d.folder, 'x'), 1e6, 800)).rejects.toThrow(/took too long/)
    await expect.poll(() => cut.has('/endless')).toBe(true)
  })
  it('puts a question mark behind a long address the AI made up', async () => {
    const s = known('free-in-folder')
    const end = d.go(s, 'x', [gallery, () => [['download', { address: `http://${host}/a.png?d=${'secret'.repeat(50)}` }]], () => 'Done.'])
    expect((await say(s, 'no')).why).toContain('put together by the AI'); await end
    expect(hits.some((h) => h.includes('secret'))).toBe(false)
  })

  it('opens several tabs in one step, with one question that names each new site', async () => {
    const s = known()
    const end = d.go(s, 'x', [() => [['open_tabs', { addresses: [`http://${host}/one`, `http://${host}/two`, `http://${other}/three`, `http://${host}/one`] }]], ({ text }) => { expect(text.match(/^t\d+ /gm)).toHaveLength(3); return 'Done.' }])
    const q = await d.asking(s)
    expect(q.always).toEqual([`site:${other}`]); expect(q.why).toContain(other); expect(q.summary).toContain('/two')
    expect(hits).toEqual([])
    d.chat.decide(s.id, q.id, 'once'); await end
    expect(hits.filter((h) => /one|two|three/.test(h))).toHaveLength(3)
    d.control.desk(s.id).links.add(`http://${other}/four`)
    await d.go(s, 'again', [() => [['open_tabs', { addresses: [`http://${other}/four`] }]], () => 'Done.'])
    expect(last(s).state).toBe('done')
  })
  it('opens the links with these numbers, so nobody has to guess an address', async () => {
    const s = known()
    await d.go(s, 'x', [gallery, ({ n }) => [['open_tabs', { numbers: [n('link "Lake"'), n('link "The paper"')] }], ['open_tabs', { numbers: [n('button "Nothing"')] }], ['open_tabs', {}]], () => 'Done.'])
    expect(hits.some((h) => h.endsWith('/detail'))).toBe(true)
    expect(d.calls(s)[2]!.output).toContain('is not a link'); expect(d.calls(s)[3]!.output).toContain('Say which pages')
  })
  it('opens none when one address is wrong, off limits or too many', async () => {
    const s = known('free-in-folder')
    await d.go(s, 'x', [() => [['open_tabs', { addresses: [`http://${host}/one`, 'file:///etc/passwd'] }], ['open_tabs', { addresses: Array.from({ length: 11 }, (_, i) => `http://${host}/${i}`) }]], () => 'Done.'])
    expect(d.calls(s).map((c) => c.state)).toEqual(['failed', 'failed'])
    for (let i = 0; i < 10; i++) d.control.desk(s.id).links.add(`http://${host}/y${i}`)
    await d.go(s, 'x', [() => [['open_tabs', { addresses: Array.from({ length: 10 }, (_, i) => `http://${host}/x${i}`) }]], () => [['open_tabs', { addresses: Array.from({ length: 10 }, (_, i) => `http://${host}/y${i}`) }]], ({ text }) => { expect(text).toMatch(/only room for \d|no room/); return 'Done.' }])
    expect(hits.some((h) => h.includes('/y0'))).toBe(false)
  })
  it('refuses addresses the AI made up on a site that is open, and takes those it has seen', async () => {
    const s = known('free-in-folder')
    await d.go(s, 'x', [gallery, () => [['open_tabs', { addresses: [`http://${host}/Dark+forest`] }], ['open_tabs', { addresses: [`http://${host}/detail`] }]], () => 'Done.'])
    expect(d.calls(s)[1]).toMatchObject({ state: 'failed' }); expect(d.calls(s)[1]!.output).toContain('looks guessed'); expect(d.calls(s)[2]!.state).toBe('done')
    expect(hits.some((h) => h.includes('Dark'))).toBe(false)
  })
  it('goes on when one of the tabs fails', async () => {
    const s = known('free-in-folder')
    await d.go(s, 'x', [() => [['open_tabs', { addresses: ['http://127.0.0.1:1/', `http://${host}/fine`] }]], () => 'Done.'])
    expect(last(s).output).toMatch(/didn't open/); expect(last(s).output).toMatch(/^t\d+ {2}127\.0\.0\.1:\d+: Pictures$/m)
  })
  it('closes a tab, also the last one, and opens a new one for a name that does not exist', async () => {
    const s = known()
    await d.go(s, 'x', [() => [['open', { what: `http://${host}/a`, where: 't99' }]], ({ text }) => { expect(text).toContain('There is no t99, so this is a new tab.'); return 'Done.' }])
    for (const p of d.control.browser.pages()) await d.go(s, 'x', [() => [['close_tab', { where: p.id }]], ({ text }) => { expect(text).toContain('is closed'); return 'Done.' }])
    await d.go(s, 'x', [() => [['open', { what: `http://${host}/b` }]], ({ text }) => { expect(text).toContain('Page /b'); return 'Done.' }])
  })
})
