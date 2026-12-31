import { createHash } from 'node:crypto'
import { request } from 'node:http'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WebService } from '@app/shared'
import { SOURCES, titled } from '../../src/web/services.ts'
import type { Trail } from '../../src/web/web.ts'
import { keen, world, type World } from './helpers.ts'

let w: World
const trail = (): Trail => ({ asked: new Set(), opened: new Set() }), of = (id: string): WebService => w.web.status().services.find((s) => s.id === id)!
const form = (body: unknown): Record<string, string> => Object.fromEntries(new URLSearchParams(Buffer.isBuffer(body) ? body.toString() : ''))
const say = (o: object, status = 200): { text: string; status: number } => ({ text: JSON.stringify(o), status })
const kept = (): string => JSON.stringify(w.db.prepare('SELECT value FROM kept WHERE key = \'web\'').get() ?? {})
/** The browser of the user, or somebody else on this computer. */
const visit = (url: string, headers: Record<string, string> = {}): Promise<{ status: number; text: string }> => new Promise((ok, no) => { request(url, { headers }, (r) => { let text = ''; r.on('data', (d: Buffer) => { text += d.toString() }).on('end', () => ok({ status: r.statusCode!, text })) }).on('error', no).end() })
beforeEach(async () => { w = await world({ second: 1 }, []) })
afterEach(() => w.end())

const code = { device_code: 'dev-1', user_code: 'ABCD-EFGH', verification_uri: 'https://app.keenable.ai/link?code=ABCD-EFGH', expires_in: 600, interval: 5 }
describe('signing in with a code', () => {
  /** Keenable, answering each question of the app for the key with the next word of the list. */
  const keenable = (answers: { text: string; status: number }[], first: object = code): void => { w.services['api.keenable.ai'] = (u) => (u.pathname.endsWith('/code') ? say(first) : u.pathname.endsWith('/token') ? answers.shift() ?? say({ error: 'authorization_pending' }, 400) : { text: keen([{ title: 'Bicycle', url: 'http://b.test/', snippet: 'Old.' }]) }) }
  it('shows the code, waits for the yes, and keeps the key locked', async () => {
    keenable([say({ error: 'authorization_pending' }, 400), say({ error: 'slow_down', interval: 10 }, 400), say({}, 503), say({ api_key: 'keen_secret', access_token: 'keen_secret', token_type: 'Bearer' })])
    const before = await w.web.signIn('keenable')
    expect(before.services.find((s) => s.id === 'keenable')).toMatchObject({ state: 'off', signing: { code: 'ABCD-EFGH', address: 'https://app.keenable.ai/link?code=ABCD-EFGH' } })
    await vi.waitFor(() => expect(of('keenable')).toMatchObject({ state: 'ready', signed: true })); expect(of('keenable').signing).toBeUndefined()
    expect(kept()).not.toContain('keen_secret'); expect(JSON.stringify(w.web.status())).not.toContain('keen_secret'); expect(form(w.asked[1]!.body)).toEqual({ grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: 'peruere', device_code: 'dev-1' })
    expect((await w.web.try({ service: 'keenable' })).works).toBe(true); expect(w.asked.at(-1)).toMatchObject({ url: 'https://api.keenable.ai/v1/search', headers: { 'x-api-key': 'keen_secret' } })
  })
  it.each([[say({ error: 'access_denied' }, 400), 'You said no'], [say({ error: 'expired_token' }, 400), 'too old'], [say({ error: 'invalid_grant' }, 400), 'didn\'t accept']])('says why nothing came (%#)', async (answer, why) => {
    keenable([answer]); await w.web.signIn('keenable'); await vi.waitFor(() => expect(of('keenable').trouble).toContain(why)); expect(of('keenable').state).toBe('off')
  })
  it('never shows a page of somebody else', async () => {
    for (const bad of ['https://evil.test/link?code=ABCD-EFGH', 'http://app.keenable.ai/link', 'https://app.keenable.ai.evil.test/', 'https://app.keenable.ai@evil.test/', 'https://me@app.keenable.ai/', 'javascript:alert(1)']) { keenable([], { ...code, verification_uri: bad }); await expect(w.web.signIn('keenable')).rejects.toThrow('gave no code') }
    keenable([], { ...code, user_code: 'Call +1 555 and say yes' }); await expect(w.web.signIn('keenable')).rejects.toThrow('gave no code')
  })
  it('takes no key that would break a request', async () => { keenable([say({ access_token: 'a\r\nHost: evil.test' }), say({ access_token: 7 })]); await w.web.signIn('keenable'); await vi.waitFor(() => expect(of('keenable').trouble).toBeTruthy()); expect(of('keenable').signed).toBeUndefined() })
  it('stops when the user stops, and a key that comes later is not taken', async () => {
    keenable([]); await w.web.signIn('keenable'); w.web.stopSigning(); const n = w.asked.length
    await new Promise((r) => setTimeout(r, 40)); expect(w.asked.length).toBeLessThanOrEqual(n + 1); expect(of('keenable').signing).toBeUndefined(); expect(of('keenable').trouble).toBeUndefined()
  })
})

describe('signing in through the browser', () => {
  let sent: Record<string, string>[], tokens: () => { text: string; status: number }
  const evil: string[] = []
  beforeEach(() => {
    sent = []; tokens = () => say({ access_token: 'fco_first', refresh_token: 'fcr_first', token_type: 'Bearer', expires_in: 3_600 })
    w.services['www.firecrawl.dev'] = (u, body) => { if (u.pathname.endsWith('/register')) return say({ client_id: 'client-9' }, 201); sent.push({ at: u.pathname, ...form(body) }); return u.pathname.endsWith('/token') ? tokens() : say({}) }
    w.services['api.firecrawl.dev'] = () => say({ success: true, data: { web: [{ url: 'http://b.test/', title: 'Bicycle', description: 'Old.' }] } })
  })
  const begin = async (): Promise<URL> => new URL((await w.web.signIn('firecrawl')).services.find((s) => s.id === 'firecrawl')!.signing!.address)
  const back = (u: URL, more: Record<string, string>): string => `${u.searchParams.get('redirect_uri')!}?${new URLSearchParams({ state: u.searchParams.get('state')!, ...more })}`
  const enter = async (): Promise<void> => { const u = await begin(); await visit(back(u, { code: 'c-1' })); await vi.waitFor(() => expect(of('firecrawl').signed).toBe(true)) }
  it('comes back to this computer with a proof only the app has', async () => {
    const u = await begin(), q = u.searchParams
    expect(u.origin + u.pathname).toBe('https://www.firecrawl.dev/api/oauth/authorize'); expect(q.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/signed-in$/); expect(q.get('code_challenge_method')).toBe('S256'); expect(q.get('resource')).toBe('https://api.firecrawl.dev/')
    const r = await visit(back(u, { code: 'c-1' })); expect(r.status).toBe(200); expect(r.text).toContain('go back to the app')
    await vi.waitFor(() => expect(of('firecrawl')).toMatchObject({ state: 'ready', signed: true })); expect(sent[0]).toMatchObject({ grant_type: 'authorization_code', code: 'c-1', client_id: 'client-9' })
    expect(createHash('sha256').update(sent[0]!['code_verifier']!).digest('base64url')).toBe(q.get('code_challenge')); expect(kept()).not.toMatch(/fco_|fcr_/)
    await expect(visit(back(u, { code: 'c-2' }))).rejects.toThrow()
  })
  it('turns away whoever doesn\'t know the number, and goes on waiting', async () => {
    const u = await begin(), at = u.searchParams.get('redirect_uri')!, state = u.searchParams.get('state')!
    evil.splice(0, 9, `${at}?code=evil`, `${at}?code=evil&state=`, `${at}?code=evil&state=${state.slice(1)}x`, `${at}/x?code=evil&state=${state}`, back(u, { code: 'evil', iss: 'https://evil.test' }), back(u, {}), back(u, { code: 'a b' }))
    for (const e of evil) expect((await visit(e)).status).toBe(400)
    expect((await visit(back(u, { code: 'evil' }), { host: 'evil.test' })).status).toBe(400); expect(sent).toEqual([]); expect(of('firecrawl').signing).toBeDefined()
    await visit(back(u, { code: 'c-1' })); await vi.waitFor(() => expect(of('firecrawl').signed).toBe(true)); expect(sent[0]!['code']).toBe('c-1')
  })
  it('says so when the user said no there', async () => { await visit(back(await begin(), { error: 'access_denied', error_description: '<script>' })); await vi.waitFor(() => expect(of('firecrawl').trouble).toBe('You said no at Firecrawl.')) })
  it('renews the key once for all who ask, and never sends the old one again', async () => {
    tokens = () => say({ access_token: 'fco_old', refresh_token: 'fcr_1', expires_in: 30 }); await enter(); sent = []; tokens = () => say({ access_token: 'fco_new', refresh_token: 'fcr_2', expires_in: 3_600 })
    await Promise.all(['soup', 'bread', 'cheese'].map((q) => w.web.search(q, 'anything', 6, trail())))
    expect(sent).toEqual([{ at: '/api/oauth/token', grant_type: 'refresh_token', refresh_token: 'fcr_1', client_id: 'client-9', resource: 'https://api.firecrawl.dev/' }])
    expect(new Set(w.asked.filter((a) => a.url.includes('api.firecrawl')).map((a) => a.headers['authorization']))).toEqual(new Set(['Bearer fco_new']))
  })
  it('asks the user again when it has ended, and doesn\'t go on without the account', async () => {
    tokens = () => say({ access_token: 'fco_old', refresh_token: 'fcr_1', expires_in: 30 }); await enter(); tokens = () => say({ error: 'invalid_grant' }, 400)
    await w.web.search('soup', 'anything', 6, trail()).catch(() => {}); expect(of('firecrawl')).toMatchObject({ state: 'needs', trouble: 'Your sign-in has ended. Sign in again.' }); expect(w.asked.some((a) => a.url.includes('api.firecrawl'))).toBe(false)
  })
  it('keeps the sign-in when only the way there is broken', async () => {
    tokens = () => say({ access_token: 'fco_old', refresh_token: 'fcr_1', expires_in: 30 }); await enter(); tokens = () => say({}, 502)
    await w.web.search('soup', 'anything', 6, trail()).catch(() => {}); expect(of('firecrawl')).toMatchObject({ state: 'resting', signed: true })
  })
  it('gives the key back when the user signs out or enters another', async () => {
    await enter(); await w.web.set({ service: 'firecrawl', key: '' }); expect(of('firecrawl')).toMatchObject({ state: 'needs' }); expect(of('firecrawl').signed).toBeUndefined()
    await vi.waitFor(() => expect(sent.at(-1)).toEqual({ at: '/api/oauth/revoke', token: 'fcr_first', client_id: 'client-9' }))
  })
  it('leaves the first when a second is begun', async () => { const u = await begin(); w.services['api.keenable.ai'] = (x) => (x.pathname.endsWith('/code') ? say(code) : say({ error: 'authorization_pending' }, 400)); await w.web.signIn('keenable'); await vi.waitFor(async () => { await expect(visit(back(u, { code: 'c' }))).rejects.toThrow() }); expect(of('firecrawl').signing).toBeUndefined() })
})

describe('without an account', () => {
  it('is only asked after the user chose it, and says what they get', async () => {
    w.services['api.tavily.com'] = () => say({ results: [{ title: 'Bicycle', url: 'http://b.test/', content: 'Old.' }] }); expect(of('tavily')).toMatchObject({ state: 'needs', bare: expect.any(String) as string })
    expect((await w.web.try({ service: 'tavily' })).problem).toBe('Paste the key first.'); expect((await w.web.try({ service: 'tavily', bare: true })).works).toBe(true); expect(of('tavily')).toMatchObject({ state: 'ready', bareOn: true })
    expect(w.asked.at(-1)!.headers).toMatchObject({ 'x-tavily-access-mode': 'keyless' }); expect(w.asked.at(-1)!.headers['authorization']).toBeUndefined()
    await w.web.set({ service: 'tavily', key: '' }); expect(of('tavily').state).toBe('needs')
  })
  it('isn\'t offered where their terms ask for an account', async () => { await expect(w.web.try({ service: 'exa', bare: true })).rejects.toThrow('needs an account'); expect(w.asked).toEqual([]) })
})

describe('every way in', () => {
  it('stays with the company it belongs to, and nothing goes there by itself', () => {
    for (const s of SOURCES.filter((x) => x.signIn)) {
      const { begin, token, register, revoke, asks } = s.signIn!, home = (a: string): string => new URL(a).hostname.split('.').slice(-2).join('.')
      for (const a of [begin, token, register, revoke, asks]) if (a) { expect(new URL(a).protocol).toBe('https:'); expect([s.id, home(a)]).toEqual([s.id, home(s.address)]) }
      expect(['off', 'needs']).toContain(of(s.id).state)
    }
    expect(SOURCES.filter((x) => x.signIn).map((s) => s.id).toSorted()).toEqual(['exa', 'firecrawl', 'keenable', 'parallel', 'tavily', 'you'])
  })
  it('reads what the servers for assistants write', () => {
    expect(titled('Title: Soup\nURL: https://a.test/\nPublished: 2026-12-01T00:00:00Z\nAuthor: N/A\nHighlights:\nHot soup.\n\n---\n\nTitle: Bread\nURL: javascript:x\n\n---\n\nTitle: Tea\nID: 7\nURL: https://t.test/\nContent: Green tea.')).toMatchObject([{ title: 'Soup', address: 'https://a.test/', date: '2026-12-01', passages: ['Hot soup.'] }, { title: 'Tea', address: 'https://t.test/', passages: ['Green tea.'] }])
    expect(titled('{"results":[{"title":"A","url":"https://a.test/","content":"x"}]}')).toHaveLength(1); expect(titled('Nothing found')).toEqual([])
  })
})
