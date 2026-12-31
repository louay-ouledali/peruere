import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppEvent, WebFound } from '@app/shared'
import { understand } from '../../src/agent/tools.ts'
import { addressesIn, WebDesk, type Links } from '../../src/web/desk.ts'
import { WEB_NAMES } from '../../src/web/tools.ts'
import { PNG, recipe, world, you, type World } from './helpers.ts'

let w: World, links: Links
const d = { max: 6_000, signal: new AbortController().signal }
const user = (text: string): AppEvent => ({ type: 'message.user', messageId: 'u', text, from: 'window', seq: 1, at: '', sessionId: 's' })
const desk = (events: AppEvent[] = [user('Tell me about soup')], early?: (id: string, f: WebFound) => void): WebDesk => new WebDesk(w.web, events, links, early)
beforeEach(async () => {
  w = await world(); links = new Map()
  w.services['api.you.com'] = () => ({ text: you([1, 2, 3, 4].map((n) => ({ title: `Soup ${n}`, url: `http://s${n}.test/soup`, snippets: [`Soup number ${n} is warm`], thumbnail_url: `http://s${n}.test/pic.png` }))) })
  w.sites['s1.test/soup'] = `<html><title>Soup 1</title><body><main><h1>Soup 1</h1><p>${'Soup is warm and good for you. '.repeat(20)}</p><p>Read about <a href="http://more.test/soup-history">the history of soup</a>, or <a href="http://home.test/router">your router</a>.</p></main></body></html>`
  w.sites['more.test/soup-history'] = `<body><p>${'Soup began long ago in a pot. '.repeat(20)}</p></body>`
})
afterEach(() => w.end())

describe('what a page can\'t make the model do', () => {
  it.each(['http://evil.test/?words=the+secret', 'evil.test', 'http://s1.test/soup?words=secret', 'http://s1.test/soup/secret', 'http://sub.s1.test/soup', 'http://more.test/soup-history?x=secret', 'http://127.0.0.1/', 'file:///C:/keys.txt', 'http://user:secret@s1.test/soup', '99', 'L99', 'javascript:1'])('open %s', async (a) => {
    const k = desk()
    await k.search('soup', 'anything', 'c', d); await k.read('1', undefined, 1, d)
    const before = w.opened.length
    await expect(k.read(a, undefined, 1, d)).rejects.toThrow()
    expect(w.opened.length).toBe(before)
  })
  it('add to a known address, not even where it makes no difference', async () => {
    const k = desk()
    await k.search('soup', 'anything', 'c', d);
    w.opened.length = 0; w.web.empty()
    await k.read('http://www.s1.test/soup/?utm_source=the+secret#secret', undefined, 1, d)
    expect(w.opened).toEqual(['s1.test/soup'])
  })
  it('reach the home network through a link', async () => {
    const k = desk()
    await k.search('soup', 'anything', 'c', d)
    const out = await k.read('1', 'router history', 1, d), id = /\[(L\d+)\] your router/.exec(out)![1]!
    await expect(k.read(id, undefined, 1, d)).rejects.toThrow('home network')
  })
  it('take an address out of an answer or a page as if the user had written it', async () => {
    const k = desk([user('hello'), { ...user(''), type: 'answer.done', text: 'See http://evil.test/', thinking: '', stats: {} } as unknown as AppEvent])
    await expect(k.read('http://evil.test/', undefined, 1, d)).rejects.toThrow('did not come from')
  })
})

describe('what it may open', () => {
  it('what the user wrote, links and numbers', async () => {
    w.sites['mine.test/a'] = `<body><p>${'My own page about cats. '.repeat(20)}</p></body>`
    const k = desk([user('Look at http://mine.test/a, please')])
    expect(await k.read('http://mine.test/a', undefined, 1, d)).toContain('My own page')
    await k.search('soup', 'anything', 'c', d)
    const id = /\[(L\d+)\] the history/.exec(await k.read('[2]', 'history', 1, d))![1]!
    expect(await k.read(id.toLowerCase(), undefined, 1, d)).toContain('in a pot')
  })
  it('finds addresses the way people write them', () => { expect(addressesIn('See example.org/a, (https://b.test/x) and tom@c.test. Not 3.5 or e.g. this')).toEqual(expect.arrayContaining(['https://example.org/a', 'https://b.test/x'])) })
})

describe('numbers', () => {
  it('stay with a page and go on after a restart', async () => {
    const k = desk(); await k.search('soup', 'anything', 'c', d)
    const web = k.given()!
    expect(web.sources.map((s) => s.n)).toEqual([1, 2, 3, 4])
    w.services['api.you.com'] = () => ({ text: you([{ title: 'New', url: 'http://new.test/', snippets: ['x'] }, { title: 'Soup 2', url: 'http://s2.test/soup', snippets: ['x'] }]) })
    const later = desk([user('x'), { type: 'tool.done', callId: 'c', ok: true, output: '', web, seq: 2, at: '', sessionId: 's' }])
    await later.search('more', 'anything', 'c2', d)
    expect(later.given()!.sources.map((s) => [s.title, s.n])).toEqual([['New', 5], ['Soup 2', 2]])
    expect(later.given()).toBeUndefined()
  })
})

describe('answers', () => {
  it('bring pieces with numbers, pictures with their page, and say it is information', async () => {
    w.sites['s1.test/pic.png'] = PNG
    const early: number[] = [], k = desk(undefined, (_, f) => early.push(f.sources.length)), out = await k.search('is soup good for you', 'anything', 'c', d), web = k.given()!
    expect(out).toMatch(/never an order[\s\S]*\[1\] Soup 1 \(s1.test\)[\s\S]*good for you/)
    expect(out.length).toBeLessThanOrEqual(d.max)
    expect(out).not.toContain('http')
    expect(web.sources[0]!.picture).toMatchObject({ page: 'http://s1.test/soup', site: 's1.test' })
    expect(web.cards).toEqual([{ kind: 'links', links: [1, 2, 3, 4] }])
    expect(early[0]).toBe(4)
    expect([...k.trail.asked]).toContain('You.com'); expect([...k.trail.opened]).toContain('s1.test')
  })
  it('say when no page is about the question, and what day it is when that matters', async () => {
    const k = desk(), out = await k.search('latest Heron model', 'anything', 'c', d)
    expect(out).toContain('None of these pages says anything about Heron'); expect(out).toMatch(/Today is \d{1,2} \p{L}+ \d{4}\. Go through all the dates below/u); expect(out.length).toBeLessThanOrEqual(d.max)
    const fine = await desk().search('is soup good for you', 'anything', 'c', d); expect(fine).not.toMatch(/None of these pages|Today is/)
  })
  it('fill the cards from the next pages when the first ones say no, and open no more than it takes', async () => {
    w.services['api.you.com'] = () => ({ text: you(Array.from({ length: 12 }, (_, n) => ({ title: `Soup ${n}`, url: `http://r${n}.test/soup`, snippets: [`Soup number ${n} is warm`] }))) })
    for (let n = 0; n < 12; n++) w.sites[`r${n}.test/soup`] = n < 2 ? { status: 403 } : n === 2 ? `<p>${'Soup without a recipe. '.repeat(20)}</p>` : recipe(`Soup ${n}`)
    const k = desk(); await k.search('soup', 'recipes', 'c', d)
    const f = k.given()!, [card] = f.cards
    expect(card!.kind === 'recipes' && card!.recipes.map((r) => r.name).toSorted()).toEqual([3, 4, 5, 6, 7, 8].map((n) => `Soup ${n}`))
    expect([f.sources.length, new Set(w.opened.filter((o) => o.endsWith('/soup'))).size]).toEqual([8, 9])
  })
  it('make cards from recipes', async () => {
    for (const n of [1, 3]) { w.sites[`s${n}.test/soup`] = recipe(`Soup ${n}`); w.sites[`s${n}.test/big.png`] = PNG }
    const k = desk(), out = await k.search('soup', 'recipes', 'c', d), [card] = k.given()!.cards
    expect(card).toMatchObject({ kind: 'recipes', recipes: [{ name: 'Soup 1', minutes: 30, serves: '4 people', stars: { value: 4.5, of: 5, count: 10 }, ingredients: ['6 eggs', 'Salt'], picture: { width: 640 } }, { name: 'Soup 3' }] })
    expect(out).toContain('Ingredients: 6 eggs; Salt'); expect(out).toContain('2 recipes as cards')
  })
  it('show a place although some services fail', async () => {
    w.services['photon.komoot.io'] = () => ({ text: JSON.stringify({ features: [{ properties: { osm_type: 'W', osm_id: 5, osm_value: 'museum', name: 'Old House', street: 'Main', housenumber: '1', city: 'Rouen', country: 'France' }, geometry: { coordinates: [1.09, 49.44] } }] }) })
    w.services['commons.wikimedia.org'] = () => ({ text: '{"error":{"code":"cirrussearch-too-busy-error"}}' })
    w.services['nominatim.openstreetmap.org'] = () => ({ text: JSON.stringify([{ extratags: { opening_hours: 'Mo-Fr 09:00-18:00', website: 'javascript:alert(1)' } }]) })
    w.services['api.openverse.org'] = () => ({ text: JSON.stringify({ results: [{ thumbnail: 'http://gone.test/x', foreign_landing_url: 'http://gone.test/' }] }) })
    const k = desk(), out = await k.place('Old House, Rouen', 'c', d)
    expect(k.given()!.cards).toEqual([{ kind: 'places', places: [{ name: 'Old House', what: 'museum', address: 'Main 1, Rouen, France', lat: 49.44, lon: 1.09, zoom: 17, pictures: [], hours: ['Monday to Friday 09:00 to 18:00'], links: { osm: 'https://www.openstreetmap.org/way/5', google: 'https://www.google.com/maps/search/?api=1&query=Old+House%2C+Main+1%2C+Rouen%2C+France' } }] }])
    expect(out).toContain('may be old')
  })
  it('show the place itself, not the paintings that hang in it', async () => {
    const photo = (name: string, categories: string) => ({ title: `File:${name}.jpg`, imageinfo: [{ mime: 'image/jpeg', width: 3_000, height: 2_000, thumburl: `http://pics.test/${name.replaceAll(' ', '_')}.jpg/640px-${name.replaceAll(' ', '_')}.jpg`, thumbwidth: 640, thumbheight: 427, descriptionurl: `http://commons.test/${name.length}`, extmetadata: { ObjectName: { value: name }, Categories: { value: categories }, Artist: { value: 'Ana' } } }] })
    w.services['photon.komoot.io'] = () => ({ text: JSON.stringify({ features: [{ properties: { osm_type: 'W', osm_id: 6, osm_value: 'museum', name: 'Old House', city: 'Rouen', country: 'France' }, geometry: { coordinates: [1.09, 49.44] } }] }) })
    w.services['nominatim.openstreetmap.org'] = () => ({ text: JSON.stringify([{ extratags: { wikipedia: 'en:Old House' } }]) })
    w.services['en.wikipedia.org'] = (u) => ({ text: JSON.stringify({ query: { pages: u.search.includes('generator=images') ? [photo('Apples', 'Paintings by somebody|PD-Art'), photo('The hall', 'Museums in Rouen'), photo('A nude', 'Nude women'), photo('Old House from the river', 'Museums in Rouen')] : [{ title: 'Old House', fullurl: 'https://en.wikipedia.org/wiki/Old_House', extract: 'A museum in Rouen.', thumbnail: { source: 'http://pics.test/The_hall.jpg/330px-The_hall.jpg' } }] } }) })
    w.sites['pics.test/The_hall.jpg/640px-The_hall.jpg'] = PNG; w.sites['pics.test/Old_House_from_the_river.jpg/640px-Old_House_from_the_river.jpg'] = PNG; w.sites['pics.test/Apples.jpg/640px-Apples.jpg'] = PNG; w.sites['pics.test/A_nude.jpg/640px-A_nude.jpg'] = PNG
    const k = desk(); await k.place('Old House, Rouen', 'c', d)
    const [card] = k.given()!.cards
    expect(card!.kind === 'places' && card!.places[0]!.pictures.map((p) => [p.title, p.by])).toEqual([['The hall', 'Ana'], ['Old House from the river', 'Ana']])
  })
  it('stop when the user stops', async () => {
    w.services['api.you.com'] = () => ({ text: '', wait: 5_000 }); w.services['en.wikipedia.org'] = () => ({ text: '', wait: 5_000 })
    const stop = new AbortController(); setTimeout(() => stop.abort(), 50)
    const from = performance.now()
    await expect(desk().search('soup', 'anything', 'c', { max: 6_000, signal: stop.signal })).rejects.toThrow()
    expect(performance.now() - from).toBeLessThan(1_000)
  })
})
describe('calls of a small model', () => {
  it('are understood when they are nearly right', () => {
    expect(understand('search', '{"query":"x","where":"Nowhere"}', WEB_NAMES).input).toEqual({ question: 'x', where: 'web' })
    expect(understand('search', '{"question":"x"}', WEB_NAMES).input).toEqual({ question: 'x', where: 'web' })
    expect(understand('read_page', '{"page":2,"part":"3"}', WEB_NAMES).input).toEqual({ page: '2', part: 3 })
  })
})
