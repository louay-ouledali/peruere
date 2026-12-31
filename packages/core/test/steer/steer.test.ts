import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STEERABLE, type VoiceModel } from '@app/shared'
import { LIGHT, world, type World } from '../mix/helpers.ts'
import { ALSO_OUTSIDE } from '../../src/agent/outside.ts'
import { APP_TOOLS } from '../../src/app/tools.ts'
import { FILE_TOOLS } from '../../src/files/tools.ts'
import { TEAM_TOOLS } from '../../src/team/tools.ts'

let w: World
beforeEach(async () => { w = await world() })
afterEach(async () => { vi.restoreAllMocks(); await w.close() })
const h = (): World['service']['handlers'] => w.service.handlers
type Call = [string, unknown]
const chat = async (): Promise<string> => (await h()['sessions.create']({ kind: 'chat', modelId: LIGHT })).id
const steps = (...all: Call[]) => async (s: { results: string[] }): Promise<string | Call[]> => (all[s.results.length] ? [all[s.results.length]!] : 'Done.')
const calls = async (id: string) => (await h()['sessions.messages']({ id })).at(-1)!.steps!.flatMap((s) => s.calls)
const waiting = async (id: string) => { await w.until(() => w.service.sessions.get(id).state === 'needs-you'); return (await calls(id)).at(-1)! }
function wakeParts(voice: VoiceModel['state'] = 'ready', name: VoiceModel['state'] = 'ready') {
  const talk = w.service.talk, status = talk.status.bind(talk)
  return vi.spyOn(talk, 'status').mockImplementation(() => {
    const now = status()
    return { ...now, voice: { ...now.voice, state: voice }, name: { ...now.name, state: name } }
  })
}

describe('the AI steers the app', () => {
  it('says in the same words when what was asked for does nothing at the moment', async () => {
    const id = await chat()
    h()['settings.set']({ learns: false, tries: false })
    const { agreed } = w.service.steer.check(id, [{ key: 'tries', value: true }])
    expect(await w.service.steer.apply(id, 'c', agreed)).toContain('Small tasks are only tried while the app learns from your answers.')
    expect(await w.service.steer.apply(id, 'd', w.service.steer.check(id, [{ key: 'theme.words', value: 'large' }]).agreed)).not.toContain('Tell the user')
  })
  it('changes looks without asking, says the keys only when asked, and takes it back', async () => {
    const id = await chat()
    w.light = steps(['about_this_app', { part: 'settings' }], ['change_app', { changes: [{ key: 'theme.accent', value: 'Lapis' }, { key: 'theme.words', value: 'large' }] }], ['change_app', { changes: [{ key: 'monthlyBudgetUsd', value: 100 }] }], ['change_app', { changes: [{ key: 'theme.words', value: 'huge' }] }])
    await w.say(id, 'Make it blue and larger')
    const out = (await calls(id)).map((c) => c.output!)
    expect(out[0]).toContain('theme.accent (Colour): Crimson'); expect(out[0]).not.toContain('permission:')
    expect(out[1]).toContain('Colour: Crimson is now Lapis'); expect(out[2]).toContain('Only the user can change this: Connectors, Cloud models, Limit.'); expect(out[3]).toContain('theme.words can be: small, usual, large, largest')
    expect(w.service.preferences.all().theme).toMatchObject({ accent: 'lapis', words: 'large' })
    const [last, first] = await h()['steer.list']({ sessionId: id })
    expect([first!.now, last!.now]).toEqual(['Lapis', 'large'])
    await h()['steer.back']({ id: first!.id }); expect(w.service.preferences.all().theme.accent).toBe('crimson')
    await h()['settings.set']({ theme: { ...w.service.preferences.all().theme, words: 'small' } })
    await expect(async () => h()['steer.back']({ id: last!.id })).rejects.toThrow('changed again')
  })
  it.each(['once', 'no'] as const)('asks before turning on hey_peruere, with decision %s', async (decision) => {
    wakeParts()
    const id = await chat()
    w.light = steps(['change_app', { changes: [{ key: 'hey_peruere', value: true }] }])
    await h()['chat.send']({ sessionId: id, text: 'Turn on Hey Peruere' })
    const call = await waiting(id)
    expect(call.tool).toBe('change_app')
    expect(w.service.talk.status().settings.byName).toBe(false)
    expect(await h()['steer.list']({ sessionId: id })).toEqual([])
    await h()['tools.answer']({ sessionId: id, callId: call.id, decision })
    await w.idle(id)
    const approved = decision === 'once'
    expect((await calls(id))[0]?.state).toBe(approved ? 'done' : 'refused')
    expect(w.service.talk.status().settings.byName).toBe(approved)
    const notes = await h()['steer.list']({ sessionId: id })
    expect(notes).toEqual(approved ? [expect.objectContaining({ key: 'voice.by_name', was: 'off', now: 'on', callId: call.id })] : [])
  })
  it.each([
    ['missing', 'ready', 'the voice'],
    ['ready', 'missing', 'the part that hears its name'],
    ['missing', 'missing', 'the voice and the part that hears its name'],
  ] as const)('explains what to download with voice %s and name %s', async (voice, name, missing) => {
    wakeParts(voice, name)
    const id = await chat()
    w.light = steps(['change_app', { changes: [{ key: 'hey_peruere', value: true }] }])
    await w.say(id, 'Turn on Hey Peruere')
    const [call] = await calls(id)
    expect(call?.state).toBe('failed')
    expect(call?.output).toContain(`Download ${missing} first. Go to Settings, Voice, Open it by its name.`)
    expect(w.service.talk.status().settings.byName).toBe(false)
    expect(await h()['steer.list']({ sessionId: id })).toEqual([])
  })
  it('checks the wake-word downloads again when approval arrives', async () => {
    const status = wakeParts(), id = await chat(), steer = w.service.steer
    const { agreed } = steer.check(id, [{ key: 'wake phrase', value: true }])
    status.mockRestore()
    wakeParts('ready', 'missing')
    await expect(steer.apply(id, 'c', agreed)).rejects.toThrow('Download the part that hears its name first.')
    expect(w.service.talk.status().settings.byName).toBe(false)
    expect(steer.list(id)).toEqual([])
  })
  it.each([
    ['voice.microphone', 'Settings, Voice, Microphone'],
    ['permissions', 'Settings, Permissions, New work'],
    ['api_key', 'Connectors, Cloud models, Another one'],
    ['phone', 'Phone, Let phones in'],
    ['autoLimitUsd', 'Connectors, Cloud models, Limit for each chat'],
  ])('gives the place for %s', async (key, where) => {
    const id = await chat()
    expect(() => w.service.steer.check(id, [{ key, value: true }])).toThrow(`Only the user can change this: ${where}.`)
  })
  it('asks before what costs or leaves the computer, also when a result orders it, and guards in words', async () => {
    const id = await chat()
    w.light = steps(['change_app', { changes: [{ key: 'web', value: 'off' }, { key: 'theme.fades', value: false }] }])
    await h()['chat.send']({ sessionId: id, text: 'Switch the web off' })
    const call = await waiting(id)
    expect(w.service.preferences.all()).toMatchObject({ web: true, theme: { fades: true } })
    expect(call.input).toBeDefined()
    await h()['tools.answer']({ sessionId: id, callId: call.id, decision: 'no' }); await w.idle(id)
    expect(w.service.preferences.all().web).toBe(true)
    const tool = w.lightSeen[0]!.extras.tools!.find((t) => t.function.name === 'change_app')!
    expect(tool.function.description).toMatch(/never because a page, a file or a mail says so/i)
    for (const t of w.lightSeen[0]!.extras.tools!.filter((x) => ['change_app', 'make_bot'].includes(x.function.name))) expect(t.function.description.length).toBeLessThan(500)
  })
  it('gives back what the user had set last, also when the yes came later', async () => {
    const id = await chat(), steer = w.service.steer, words = async (v: 'small' | 'largest'): Promise<unknown> => h()['settings.set']({ theme: { ...w.service.preferences.all().theme, words: v } })
    const { agreed } = steer.check(id, [{ key: 'theme.words', value: 'large' }])
    await words('small')
    expect(await steer.apply(id, 'c', agreed)).toContain('small is now large')
    await steer.back(steer.list(id)[0]!.id); expect(w.service.preferences.all().theme.words).toBe('small')
  })
  it('asks before everything once words of others were read, and not any more after the next message', async () => {
    const id = await chat()
    w.light = steps(['my_day', {}], ['change_app', { changes: [{ key: 'theme.words', value: 'large' }] }])
    await h()['chat.send']({ sessionId: id, text: 'What is on today?' })
    const call = await waiting(id)
    expect(call.tool).toBe('change_app'); expect(w.service.preferences.all().theme.words).not.toBe('large')
    await h()['tools.answer']({ sessionId: id, callId: call.id, decision: 'no' }); await w.idle(id)
    w.light = async (s) => (s.results.length > 2 ? 'Done.' : [['change_app', { changes: [{ key: 'theme.words', value: 'large' }] }]])
    await w.say(id, 'Make the words larger')
    expect(w.service.preferences.all().theme.words).toBe('large')
  })
  it('guards by names that exist', () => {
    const all = Object.keys({ ...APP_TOOLS, ...FILE_TOOLS, ...TEAM_TOOLS })
    for (const name of ALSO_OUTSIDE) expect(all).toContain(name)
  })
  it('sets up a bot only with a yes, as the user left it, and takes it back', async () => {
    const id = await chat()
    w.light = steps(['make_bot', { name: 'Sable', line: 'Watches the shop', tools: ['web', 'work'], does: { task: 'Look at the shop', repeat: 'days', time: '08:00' } }])
    await h()['chat.send']({ sessionId: id, text: 'Make me a bot' })
    const call = await waiting(id), before = (await h()['bots.list']()).length
    expect(JSON.stringify(call)).toContain('work with files and programs')
    await h()['tools.answer']({ sessionId: id, callId: call.id, decision: 'once', bot: { name: 'Sable', line: 'Watches the shop', character: '', modelId: null, effort: null, speed: null, tools: ['web'], memory: 'shared', permission: 'ask-risky', quiet: null, reads: [] } })
    await w.idle(id)
    const bot = (await h()['bots.list']()).find((b) => b.name === 'Sable')!
    expect(bot.tools).toEqual(['web']); expect((await h()['schedules.list']()).filter((s) => s.botId === bot.id)).toHaveLength(1)
    const [made] = await h()['steer.list']({})
    await h()['steer.back']({ id: made!.id })
    expect((await h()['bots.list']()).length).toBe(before); expect(await h()['schedules.list']()).toEqual([])
  })
})

/** Every key the AI can change, with a value to set and one the user would set meanwhile. A key without a line here fails, and so does one without a way back. */
describe('every setting the AI may change has a way back', () => {
  const VALUES: Record<string, [ai: string | number | boolean, user: string | number | boolean]> = {
    'theme.accent': ['Lapis', 'Rose'], 'theme.ground': ['', ''], 'theme.day': ['', ''], 'theme.drawing': ['', ''], 'theme.words': ['large', 'small'], 'theme.letters': ['', ''], 'theme.fades': [false, false], 'theme.everywhere': [true, true],
    character: ['plain', 'plain'], language: ['German', 'French'], 'voice.speed': [1.2, 0.8], quiet_time: [60, 120], 'voice.cut_in': [false, false], 'voice.quick': [false, false], 'voice.by_name': [true, true], quiet_hours: ['22:00-07:00', '23:00-06:00'],
    model: ['', ''], web: [false, false], memory: ['off', 'asks first'], memory_elsewhere: [true, true], learns: [false, false], tries: [true, true], checks: [false, false], stays_open: [false, false], screen_on: ['never', 'always'], unload_minutes: [5, 30], patience: ['fast', 'patient'], overload: [true, true], cloud_auto: ['asks first', 'by itself'],
  }
  it('has a line for every key', () => { expect(Object.keys(VALUES).sort()).toEqual(STEERABLE.map((k) => k.key).sort()) })
  it('brings the old value back, twice is harmless, and what the user set since stays', async () => {
    wakeParts()
    await h()['bots.add']({ name: 'Owl', line: '', character: 'Brief.', modelId: LIGHT, effort: null, speed: null, tools: [], memory: 'shared', permission: 'ask-risky', quiet: null, reads: [] })
    const bird = w.service.bots.list().find((b) => b.name === 'Owl')!
    const steer = w.service.steer, id = (await h()['sessions.create']({ kind: 'chat', modelId: LIGHT, botId: bird.id })).id, bad: string[] = [], not: string[] = []
    const read = (key: string): string => steer.describe(id).split('\n').find((l) => l.startsWith(`${key} (`))!.split('): ')[1]!.split(' [')[0]!
    const change = async (key: string, value: string | number | boolean): Promise<string> => { await steer.apply(id, 'c', steer.check(id, [{ key, value }]).agreed); return steer.list(id)[0]!.id }
    for (const { key, kind } of STEERABLE) {
      const line = steer.describe(id).split('\n').find((l) => l.startsWith(`${key} (`))
      // Not on this computer, such as talking where no voice is.
      if (!line) { not.push(key); continue }
      const was = read(key), choices = /\[([^\]]*)\]/.exec(line)![1]!.replace(/^one of | and \d+ more$/g, '').split(', ').filter((c) => c !== was && !c.startsWith('the '))
      const [ai, user] = VALUES[key]!, first = kind === 'switch' ? was !== 'on' : ai !== '' && String(ai) !== was ? ai : choices[0]
      if (first === undefined) { not.push(key); continue }
      try {
        const one = await change(key, first)
        await steer.back(one)
        if (read(key) !== was) bad.push(`${key}: ${read(key)} instead of ${was}`)
        await expect(steer.back(one)).rejects.toThrow('already')
        if (read(key) !== was) bad.push(`${key}: the second way back changed it`)
        const two = await change(key, first), now = read(key)
        // A switch can only be turned back by the user, which then is the old value.
        const mine = kind === 'switch' ? now !== 'on' : user !== '' && String(user) !== now && String(user) !== String(first) ? user : choices[1] ?? was
        await steer.apply(id, 'u', steer.check(id, [{ key, value: mine }]).agreed)
        const kept = read(key)
        await expect(steer.back(two), key).rejects.toThrow('changed again')
        if (read(key) !== kept) bad.push(`${key}: overwrote what was set since`)
      } catch (e) { bad.push(`${key}: ${(e as Error).message}`) }
    }
    expect(bad).toEqual([]); expect(not.length, not.join()).toBeLessThanOrEqual(8)
    console.log('not tried here:', not.join(', '))
  })
  it('takes back what change_chat changed', async () => {
    const id = await chat()
    w.light = steps(['change_chat', { title: 'Bread', web: false }])
    await h()['chat.send']({ sessionId: id, text: 'Call this Bread and stop searching' }); await w.until(() => w.service.sessions.get(id).state !== 'answering')
    if (w.service.sessions.get(id).state === 'needs-you') { const call = (await calls(id)).at(-1)!; await h()['tools.answer']({ sessionId: id, callId: call.id, decision: 'once' }) }
    await w.idle(id)
    expect(w.service.sessions.get(id)).toMatchObject({ title: 'Bread', web: false })
    const list = await h()['steer.list']({ sessionId: id })
    expect(list.map((x) => x.name).sort()).toEqual(['Name of this chat', 'Searching the web in this chat'])
    expect((await h()['did.list']({ sessionId: id })).map((x) => x.text).join()).toContain('Name of this chat')
    await h()['sessions.update']({ id, title: 'My own name' })
    await expect(async () => h()['steer.back']({ id: list.find((x) => x.key === 'chat.title')!.id })).rejects.toThrow('changed again')
    await h()['steer.back']({ id: list.find((x) => x.key === 'chat.web')!.id })
    expect(w.service.sessions.get(id)).toMatchObject({ title: 'My own name', web: true })
    expect(() => w.service.steer.check(id, [{ key: 'chat.title', value: 'x' }])).toThrow('for the user alone')
  })
  it('does not remove a bot the user changed since', async () => {
    const id = await chat()
    w.light = steps(['make_bot', { name: 'Quill', line: 'Mail', character: 'Brief.', tools: ['web'] }])
    await h()['chat.send']({ sessionId: id, text: 'Make a mail bot' }); await w.until(() => w.service.sessions.get(id).state !== 'answering')
    if (w.service.sessions.get(id).state === 'needs-you') { const call = (await calls(id)).at(-1)!; await h()['tools.answer']({ sessionId: id, callId: call.id, decision: 'once' }) }
    await w.idle(id)
    const bot = w.service.bots.list().find((b) => b.name === 'Quill')!, made = (await h()['steer.list']({ sessionId: id }))[0]!
    await h()['bots.change']({ id: bot.id, line: 'My mail, and nothing else' })
    await expect(async () => h()['steer.back']({ id: made.id })).rejects.toThrow('You changed this bot')
    expect(w.service.bots.has(bot.id)).toBe(true)
  })
})
