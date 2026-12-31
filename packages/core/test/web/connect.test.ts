import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { wholeWeb } from '@app/shared'
import { SOURCES } from '../../src/web/services.ts'
import { WebDesk } from '../../src/web/desk.ts'
import type { Trail } from '../../src/web/web.ts'
import { keen, world, you, type World } from './helpers.ts'

const trail = (): Trail => ({ asked: new Set(), opened: new Set() })
const WIKI = { text: JSON.stringify({ query: { pages: [{ index: 1, title: 'Soup', fullurl: 'https://en.wikipedia.org/wiki/Soup', extract: 'Soup is food.' }] } }) }
const pages = (n: number): object[] => Array.from({ length: n }, (_, i) => ({ title: `Soup ${i}`, url: `http://s${i}.test/`, snippets: [`Soup number ${i}`], highlights: [`Soup number ${i}`], content: `Soup number ${i}` }))
const run = { max: 6_000, signal: new AbortController().signal }
let w: World
const hosts = (): string[] => [...new Set(w.asked.map((a) => new URL(a.url).hostname))]
const state = (id: string): string => w.web.status().services.find((s) => s.id === id)!.state
beforeEach(async () => { w = await world({}, []); w.services['en.wikipedia.org'] = () => WIKI })
afterEach(() => w.end())

describe('without any account', () => {
  it('asks only open sources, and no company', async () => {
    const t = trail(), found = await w.web.search('soup', 'anything', 6, t)
    expect([found.hits.map((h) => h.title), found.open, found.note]).toEqual([['Soup'], true, undefined])
    expect([hosts(), [...t.asked]]).toEqual([['en.wikipedia.org'], ['Wikipedia']])
    expect([wholeWeb(w.web.status()), w.web.whole()]).toEqual([false, null])
    // Whoever is added to the list later has to be connected as well.
    for (const s of SOURCES.filter((x) => x.whole)) expect([s.id, ['off', 'needs'].includes(state(s.id))]).toEqual([s.id, true])
  })
  it('tells the model and the window, but not for recipes and news that were found', async () => {
    const desk = new WebDesk(w.web, [], new Map())
    expect(await desk.search('soup', 'anything', 'c', run)).toContain('connect a search for the whole web')
    expect(desk.given()).toMatchObject({ open: true })
    w.services['en.wikibooks.org'] = () => ({ text: JSON.stringify({ query: { pages: [{ index: 1, title: 'Cookbook:Soup', fullurl: 'https://en.wikibooks.org/wiki/Cookbook:Soup', revisions: [{ slots: { main: { content: '== Ingredients ==\n* 1 onion\n* 2 carrots\n== Procedure ==\n# Cook it.' } } }] }] } }) })
    expect(await desk.search('soup', 'recipes', 'c', run)).not.toContain('connect a search')
    expect(desk.given()?.open).toBeUndefined()
    w.services['en.wikipedia.org'] = () => ({ text: '{}' })
    expect(await desk.search('xyzzy', 'anything', 'c', run)).toMatch(/^Nothing was found.*connect a search/s)
    expect(desk.given()).toEqual({ sources: [], cards: [], open: true })
  })
  it('does not answer from what open sources said once a search is connected', async () => {
    await w.web.search('soup', 'anything', 6, trail())
    w.services['api.you.com'] = () => ({ text: you(pages(4)) })
    await w.web.set({ service: 'you', on: true })
    const again = await w.web.search('soup', 'anything', 6, trail())
    expect([again.hits.length > 3, again.open]).toEqual([true, undefined])
  })
})

describe('connecting a search', () => {
  it('asks one test question and saves only a key that works', async () => {
    w.services['api.exa.ai'] = () => ({ status: 401, text: '{}' })
    const no = await w.web.try({ service: 'exa', key: 'wrong-key' })
    expect([no.works, no.problem, state('exa')]).toEqual([false, 'Exa does not accept this key. Check that you copied all of it.', 'needs'])
    w.services['api.exa.ai'] = () => ({ text: JSON.stringify({ results: pages(8) }) })
    const yes = await w.web.try({ service: 'exa', key: ' right-key ' })
    expect([yes.works, yes.found, yes.problem, state('exa'), wholeWeb(yes.status)]).toEqual([true, 8, undefined, 'ready', true])
    expect(w.asked.map((a) => a.headers['x-api-key'])).toEqual(['wrong-key', 'right-key'])
    expect(JSON.stringify(yes)).not.toContain('right-key')
    // A test of what is saved goes with the saved key. When it fails, the key stays where it is.
    w.services['api.exa.ai'] = () => ({ status: 402, text: '' })
    const later = await w.web.try({ service: 'exa' })
    expect([w.asked.at(-1)!.headers['x-api-key'], later.problem, state('exa')]).toEqual(['right-key', 'Exa knows this key, but the account has no questions left. Look in your account there.', 'ready'])
  })
  it('asks Tavily the way its documents say', async () => {
    w.services['api.tavily.com'] = () => ({ text: JSON.stringify({ results: [{ title: 'Soup', url: 'http://s.test/', content: 'Warm soup. '.repeat(10), published_date: '2026-12-01' }] }) })
    expect((await w.web.try({ service: 'tavily', key: 'tvly-test' })).works).toBe(true)
    const { hits } = await w.web.search('soup of the week', 'news', 6, trail())
    expect(hits.find((h) => h.from.includes('Tavily'))).toMatchObject({ title: 'Soup', address: 'http://s.test/', date: '2026-12-01' })
    expect(w.asked.findLast((a) => a.url.includes('tavily'))).toMatchObject({ url: 'https://api.tavily.com/search', headers: { authorization: 'Bearer tvly-test' }, body: { search_depth: 'basic', topic: 'news', time_range: 'month' } })
    w.services['api.tavily.com'] = () => ({ status: 432, text: '' })
    expect((await w.web.try({ service: 'tavily' })).problem).toContain('no questions left')
  })
  it('goes through Ollama on this computer without a key, and says what is missing there', async () => {
    const say = async (r: { status?: number; text: string } | null): Promise<string | undefined> => { if (r) w.services['127.0.0.1'] = () => r; return (await w.web.try({ service: 'ollama' })).problem }
    expect(await say({ status: 401, text: '{}' })).toContain('not signed in')
    w.services['127.0.0.1'] = () => ({ status: 401, text: '{"error":"unauthorized","signin_url":"https://ollama.com/connect?name=x"}' })
    expect((await w.web.try({ service: 'ollama' })).signIn).toBe('https://ollama.com/connect?name=x')
    w.services['127.0.0.1'] = () => ({ status: 401, text: '{"signin_url":"https://evil.test/"}' })
    expect((await w.web.try({ service: 'ollama' })).signIn).toBeUndefined()
    expect(await say({ status: 402, text: '{"error":"Add usage credits to use web search"}' })).toContain('A free account is not enough')
    expect(await say({ status: 404, text: '' })).toContain('too old')
    expect(state('ollama')).toBe('needs')
    expect(await say({ text: JSON.stringify({ results: pages(5) }) })).toBeUndefined()
    expect(state('ollama')).toBe('ready')
    expect(w.asked.every((a) => new URL(a.url).hostname === '127.0.0.1' && !a.headers['authorization'])).toBe(true)
  })
  it('explains what a server of the user needs', async () => {
    expect((await w.web.try({ service: 'searxng' })).problem).toContain('address')
    await expect(w.web.try({ service: 'searxng', address: 'my server' })).rejects.toThrow('whole address')
    w.services['localhost'] = () => ({ status: 403, text: '' })
    expect((await w.web.try({ service: 'searxng', address: 'http://localhost:8080' })).problem).toContain('json')
    w.services['localhost'] = () => ({ text: JSON.stringify({ results: pages(3) }) })
    const yes = await w.web.try({ service: 'searxng', address: 'http://localhost:8080/' })
    expect(yes.status.services.find((s) => s.id === 'searxng')).toMatchObject({ state: 'ready', address: 'http://localhost:8080', whole: true })
  })
  it('sends no saved key to an address that was just typed in', async () => {
    w.services['api.exa.ai'] = () => ({ text: JSON.stringify({ results: pages(2) }) })
    await w.web.try({ service: 'exa', key: 'secret-key' }); w.asked.length = 0
    expect((await w.web.try({ service: 'exa', address: 'http://other.test' })).works).toBe(false)
    expect(w.asked).toEqual([])
  })
  it('turns on the ones without an account only when the user says so', async () => {
    w.services['api.keenable.ai'] = () => ({ text: keen(pages(4)) })
    expect((await w.web.try({ service: 'keenable' })).works).toBe(true)
    await w.web.search('soup', 'anything', 6, trail())
    expect(hosts()).toContain('api.keenable.ai')
    await w.web.set({ service: 'keenable', on: false })
    expect([state('keenable'), w.web.whole()]).toEqual(['off', null])
  })
  it('never keeps their answers on the disk', async () => {
    w.services['api.search.brave.com'] = () => ({ text: JSON.stringify({ web: { results: pages(4).map((p) => ({ ...p, title: 'Brave marked words' })) } }) })
    await w.web.try({ service: 'brave', key: 'test-key' })
    await w.web.search('soup', 'anything', 6, trail())
    const asked = w.asked.length
    await w.web.search('soup', 'anything', 6, trail())
    expect(w.asked.length).toBe(asked)
    const all = (readdirSync(w.folder, { recursive: true }) as string[]).filter((f) => /db/.test(f)).map((f) => readFileSync(join(w.folder, f), 'latin1')).join('')
    expect(all.length).toBeGreaterThan(0)
    expect(all).not.toContain('Brave marked words')
  })
})

it('does not look for a copy of a page that has to be paid', async () => {
  const empty = (more: string): string => `<html><head><title>News</title>${more}</head><body><div id="root"></div><script>${'x'.repeat(3_000)}</script></body></html>`
  w.services['api.keenable.ai'] = (u) => (u.pathname.includes('fetch') ? { text: JSON.stringify({ results: [{ url: 'x', title: 'Copy', content: 'All of it. '.repeat(40) }] }) } : { text: keen(pages(4)) })
  await w.web.set({ service: 'keenable', on: true })
  w.sites['s0.test/'] = empty('<script type="application/ld+json">{"@type":"NewsArticle","headline":"News","isAccessibleForFree":"False"}</script>'); w.sites['s1.test/'] = empty('')
  await w.web.search('soup', 'anything', 6, trail())
  expect([(await w.web.read('http://s0.test/', trail())).bare, (await w.web.read('http://s1.test/', trail())).bare]).toEqual([true, false])
})
