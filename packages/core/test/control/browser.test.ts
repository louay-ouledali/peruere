import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Browser } from '../../src/control/browser/browser.ts'
import { findBrowsers } from '../../src/control/browser/find.ts'
import { practiceSite } from './practice.ts'
import { setUp } from './desk.ts'

/** With the real browser of this computer, without a window, on a practice site that only this computer can reach. */
describe.skipIf(!findBrowsers().length)('pages', () => {
  let site: Awaited<ReturnType<typeof practiceSite>>, d: ReturnType<typeof setUp>
  beforeAll(async () => { site = await practiceSite(); d = setUp({ line: null }); await d.control.browser.start() }, 40_000)
  afterAll(async () => { await d.close(); await site.close() })
  beforeEach(() => { site.done.length = 0 })
  afterEach(() => d.calm())
  const host = (): string => site.address.replace('http://', '')
  const out = (s: ReturnType<typeof d.start>, i = -1): string => d.calls(s).at(i)!.output
  /** A session that may already look at the practice site. */
  const known = (level?: Parameters<typeof d.start>[0]) => { const s = d.start(level); d.control.desk(s.id).allow([`site:${host()}`]); return s }

  it('asks before it goes to a site, and works there afterwards', async () => {
    const s = d.start()
    const end = d.go(s, 'buy tea', [
      () => [['open', { what: site.address }]],
      ({ text, n }) => { expect(text).toMatch(/page "Practice shop" on 127\.0\.0\.1:\d+/); expect(text).toContain('Read the ['); return [['type', { number: n('search field "Search the shop"'), text: 'green tea', enter: true }]] },
      ({ text }) => { expect(text).toContain('# Results for green tea'); return [['open', { what: 'back' }]] },
      ({ n }) => [['press', { number: n('checkbox "Gift wrapping"') }]],
      ({ text }) => { expect(text).toMatch(/Only what is new.*|\(on\)/); return 'Done.' },
    ])
    const q = await d.asking(s)
    expect(q).toMatchObject({ tool: 'open', risk: 'risky', always: [`site:${host()}`] })
    expect(q.why).toContain('home network')
    expect(site.done).toEqual([])
    d.chat.decide(s.id, q.id, 'once')
    await end
    expect(site.done).toEqual(['find green tea', 'gift=true'])
    expect(d.calls(s).every((c) => c.state === 'done')).toBe(true)
    expect(d.states.some((x) => x.state === 'working' && x.doing.startsWith('Type "green tea"'))).toBe(true)
    expect(d.control.status()).toMatchObject({ state: 'idle', sessionId: null })
  })
  it('always asks before it pays or deletes, also at the freest level', async () => {
    const s = known('free-in-folder')
    const end = d.go(s, 'x', [() => [['open', { what: site.address }]], ({ n }) => [['press', { number: n('button "Pay 8.10"') }]], () => [['press', { number: 1 }]], () => 'Done.'])
    const q = await d.asking(s)
    expect(q).toMatchObject({ why: 'This could cost money.' })
    expect(q.always).toBeUndefined()
    d.chat.decide(s.id, q.id, 'no')
    await end
    expect(site.done).toEqual([])
    expect(d.calls(s)[1]!.output).toContain('The user said no')
  })
  it('lets the page ask its own question, and gives it to the user', async () => {
    const s = known('free-in-folder')
    const end = d.go(s, 'x', [
      () => [['open', { what: site.address }]], ({ n }) => [['press', { number: n('button "Empty the basket"') }]],
      ({ n }) => [['press', { number: n('button "OK"') }]], ({ text }) => { expect(text).not.toContain('# Welcome'); return 'Done.' },
    ])
    const first = await d.asking(s)
    d.chat.decide(s.id, first.id, 'once')
    await expect.poll(() => d.calls(s).filter((c) => c.state === 'asking').length && d.calls(s).length, { timeout: 15_000 }).toBe(3)
    const second = await d.asking(s)
    expect(second.why).toContain('Delete the basket?')
    d.chat.decide(s.id, second.id, 'once')
    await end
    expect(site.done).toEqual(['deleted'])
  })
  it('never fills in passwords or cards, and hands over instead', async () => {
    const s = known('free-in-folder')
    let field = 0
    const end = d.go(s, 'x', [
      () => [['open', { what: `${site.address}/login` }]],
      ({ text, n }) => { expect(text).toContain('holds "something hidden"'); field = n('field "Password"'); return [['type', { number: field, text: 'secret' }], ['type', { number: n('field "Card number"'), text: '4111' }], ['type', { number: n('field "Name"'), text: 'Ada' }], ['type', { number: n('field "Letter"'), text: 'Dear Ada\nBye' }]] },
      () => [['hand_over', { what: 'Please sign in.' }]], () => 'Done.',
    ])
    const q = await d.asking(s)
    expect(q).toMatchObject({ tool: 'hand_over', summary: 'Please sign in.' })
    d.chat.decide(s.id, q.id, 'once')
    await end
    const [, pw, card, name, letter, hand] = d.calls(s)
    expect(pw).toMatchObject({ state: 'failed', output: expect.stringContaining('hand_over') })
    expect(card).toMatchObject({ state: 'failed' })
    expect(name!.output).toContain('holds "Ada"')
    expect(letter!.output).toContain('Dear Ada Bye')
    expect(hand!.output).toContain('The user says it is done.')
  })
  it('does nothing when a button changed its name or something lies on top', async () => {
    const s = known('free-in-folder')
    let list = 0
    await d.go(s, 'x', [
      () => [['open', { what: `${site.address}/moving` }]],
      ({ n }) => { list = n('button "Show the list"'); return [['press', { number: list }]] },
      () => { site.done.length = 0; return [['press', { number: list + 1 }]] },
      () => [['press', { number: list + 2 }]],
      () => [['press', { number: list + 1 }]],
    ])
    const all = d.calls(s)
    expect(all[2]!.output).toContain('Delete all')
    expect(all[4]).toMatchObject({ state: 'failed', output: expect.stringMatching(/Please wait|on top|cover/i) })
  })
  it('reads frames, also those of other sites, and presses inside them', async () => {
    const s = known('free-in-folder')
    await d.go(s, 'x', [() => [['open', { what: `${site.address}/frames` }]], ({ text }) => (text.includes('Press inside') ? [['press', { number: Number(/\[(\d+)\] button "Press inside"/.exec(text)![1]) }]] : [['wait', { seconds: 1 }]])])
    const first = out(s, 0)
    expect(first).toContain('The shop is closed on Sunday.')
    expect(first).toContain('button "Press inside"')
    expect(first.indexOf('After the frames')).toBeGreaterThan(first.indexOf('Press inside'))
    expect(site.done).toEqual(['inner'])
  })
  it('gives long pages in parts, and finds words in them', async () => {
    const s = known()
    await d.go(s, 'x', [() => [['open', { what: `${site.address}/long` }]], () => [['look', { where: d.control.browser.pages().at(-1)!.id, part: 2 }], ['look', { where: d.control.browser.pages().at(-1)!.id, find: 'number 777' }]]])
    const [one, two, found] = d.calls(s).map((c) => c.output)
    expect(one).toContain('(Part 1 of ')
    expect(one!.length).toBeLessThan(8_400)
    expect(two).toContain('(Part 2 of ')
    expect(found).toContain('Paragraph number 777')
    expect(found!.split('\n').length).toBeLessThan(6)
  })
  it('doesn\'t read a site it was sent on to before the user agrees', async () => {
    const s = known()
    let tab = ''
    const end = d.go(s, 'x', [
      () => [['open', { what: `${site.address}/away` }]],
      ({ text }) => { expect(text).toContain(`is now on ${site.other}`); expect(text).not.toContain('Press inside'); tab = /^(t\d+)/m.exec(text)![1]!; return [['press', { where: tab, number: 1 }], ['look', { where: tab }]] },
      ({ text }) => { expect(text).toContain('Press inside'); return 'Done.' },
    ])
    const q = await d.asking(s)
    expect(q).toMatchObject({ tool: 'look', always: [`site:${site.other}`] })
    d.chat.decide(s.id, q.id, 'always')
    await end
    expect(d.calls(s)[1]!.output).toContain('Use look first')
    expect(d.rules.list()).toEqual([{ folder: '@computer', key: `site:${site.other}` }])
    d.rules.forget('@computer', `site:${site.other}`)
  })
  it('opens no files of this computer, downloads nothing, and starts no programs where that isn\'t possible', async () => {
    const s = known('free-in-folder')
    await d.go(s, 'x', [() => [['open', { what: 'file:///C:/Windows/win.ini' }], ['open', { what: 'chrome://settings' }], ['open', { what: 'C:\\Windows\\notepad.exe' }], ['open', { what: 'Notepad' }], ['open', { what: `${site.address}/file` }], ['run_command', { command: 'dir' }]]])
    const all = d.calls(s)
    expect(all.map((c) => c.state)).toEqual(['failed', 'failed', 'failed', 'failed', expect.any(String), 'failed'])
    expect(all[4]!.output).toMatch(/thing\.exe|download/)
    expect(all[5]!.output).toContain('There is no tool called run_command')
  })
  it('only looks when that is the level, but may ask to look at a new site', async () => {
    const s = known('read-only')
    const end = d.go(s, 'x', [() => [['open', { what: site.address }]], ({ n }) => [['press', { number: n('checkbox "Gift wrapping"') }], ['press', { number: n('link "News"') }], ['open', { what: `http://${site.other}/inner` }]]])
    const q = await d.asking(s)
    expect(q.tool).toBe('open')
    d.chat.decide(s.id, q.id, 'no')
    await end
    expect(d.calls(s).map((c) => c.state)).toEqual(['done', 'refused', 'done', 'refused'])
    expect(site.done).toEqual([])
  })
  it('takes a site the user names as agreed, but not one from a long pasted text', async () => {
    const s = d.start()
    await d.go(s, `look at ${host().replace(/:\d+/, '')} and example.org please`, [() => 'ok'])
    const desk = d.control.desk(s.id)
    expect(desk.has('site:example.org', new Set())).toBe(true)
    await d.go(s, `${'blah '.repeat(200)} example.net`, [() => 'ok'])
    expect(desk.has('site:example.net', new Set())).toBe(false)
  })
  it('shows an address with a lot in it, even on a known site', async () => {
    const s = known('free-in-folder')
    const end = d.go(s, 'x', [() => [['open', { what: `${site.address}/news?words=${'a'.repeat(300)}` }]]])
    const q = await d.asking(s)
    expect(q.why).toContain('put together by the AI')
    d.chat.stop(s.id)
    await end
  })
  it('shows a picture only to models that see, and clicks at a place in it', async () => {
    const blind = known('free-in-folder')
    await d.go(blind, 'x', [() => [['open', { what: `${site.address}/drawing` }]], () => [['picture', {}], ['click_at', { x: 1, y: 1 }]]])
    expect(d.calls(blind).slice(1).map((c) => c.output)).toEqual([expect.stringContaining('no tool called picture'), expect.stringContaining('no tool called click_at')])
    const e = setUp({ line: null }, true)
    try {
      const s = e.start('ask-risky')
      e.control.desk(s.id).allow([`site:${host()}`])
      let x = 0, y = 0
      const end = e.go(s, 'x', [
        () => [['open', { what: `${site.address}/drawing` }]], () => [['picture', {}]],
        () => { [x, y] = [240, 230]; return [['wait', { seconds: 1 }]] },
        () => [['picture', {}]],
        () => [['click_at', { x: x / size.width * 1_000, y: y / size.height * 1_000 }]],
      ])
      const size = { width: 1, height: 1 }
      const page = await expect.poll(() => e.control.browser.pages().at(-1)?.url, { timeout: 8_000 }).toContain('/drawing').then(() => e.control.browser.pages().at(-1)!)
      Object.assign(size, await page.size())
      const q = await e.asking(s)
      expect(q).toMatchObject({ tool: 'click_at', risk: 'risky', always: [`click:site:${host()}`] })
      e.chat.decide(s.id, q.id, 'once')
      await end
      expect(site.done).toEqual(['at=box'])
      const [, one, , two] = e.calls(s)
      expect(e.pictures.get(one!.picture!)!.type).toBe('image/jpeg')
      expect(two!.picture).not.toBe(one!.picture)
      // Only the newest picture goes to the model, right after the step that took it.
      const seen = e.asked.at(-1)!.map((t, i) => (t.pictures ? i : -1)).filter((i) => i >= 0)
      expect(seen).toHaveLength(1)
      // The part that sees is loaded for the first picture, not because there could be one.
      const first = e.asked.findIndex((turns) => turns.some((t) => t.pictures))
      expect(first).toBeGreaterThan(1); expect(e.sight).toEqual(e.sight.map((_, i) => i >= first))
      expect(e.asked.at(-1)![seen[0]! - 1]).toMatchObject({ role: 'tool', content: expect.stringContaining('The picture of t') })
    } finally { await e.close() }
  })
  it('lets only one session use pages and programs at a time, and says so to the other one', async () => {
    const a = known(), b = known()
    const end = d.go(a, 'x', [() => [['open', { what: site.address }]], () => [['wait', { seconds: 30 }]]])
    await expect.poll(() => d.calls(a).length, { timeout: 15_000 }).toBe(2)
    await expect(d.control.take(d.control.ready(b.id, 'me too', new AbortController().signal))).rejects.toThrow('Another chat is using pages and programs')
    const t = Date.now()
    d.chat.stop(a.id)
    await end
    expect(Date.now() - t).toBeLessThan(1_500)
    const own = d.control.ready(b.id, 'me too', new AbortController().signal)
    await d.control.take(own); expect(d.control.status().sessionId).toBe(b.id); d.control.end(b.id); expect(d.control.status().sessionId).toBeNull()
  })
})
it.skipIf(!findBrowsers().length)('is really gone after closing, also when it has to be ended by force', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'browser-')), lock = join(folder, 'lockfile')
  try {
    for (const politeMs of [undefined, 0]) {
      const b = new Browser({ folder, program: () => findBrowsers()[0]!, headless: true, politeMs })
      await b.start()
      if (process.platform === 'win32') expect(existsSync(lock)).toBe(true)
      await b.close()
      expect(existsSync(lock)).toBe(false)
    }
  } finally { rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }) }
}, 60_000)
