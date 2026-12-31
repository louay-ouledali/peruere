import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BRAND, type AppEvent, type Session, type ToolCall } from '@app/shared'
import { chatInstructions, whoYouAre } from '../../src/agent/prompt.ts'
import { GUIDE } from '../../src/app/guide.ts'
import { asksOf, rolesOf } from '../../src/settings.ts'
import { narrow } from '../../src/engine/few.ts'
import { LIGHT, STRONG, world, type Asked, type Do, type Seen, type World } from '../mix/helpers.ts'

let w: World
beforeEach(async () => { w = await world() })
afterEach(async () => { await w.close() })

const h = (): World['service']['handlers'] => w.service.handlers
/** A session with the model on this computer. */
const here = async (kind: 'chat' | 'work' = 'chat', folder?: string): Promise<Session> => h()['sessions.create']({ kind, modelId: LIGHT, ...(folder ? { folder } : {}) })
const system = (s: Seen = w.lightSeen.at(-1)!): string => s.turns[0]!.content
const names = (s: Seen = w.lightSeen.at(-1)!): string[] => (s.extras.tools ?? []).map((t) => (t as { function: { name: string } }).function.name)
const calls = (id: string): ToolCall[] => w.last(id).steps?.flatMap((x) => x.calls) ?? []
const events = (id: string): AppEvent[] => w.service.log.ofSession(id)
const questions = (id: string): number => events(id).filter((e) => e.type === 'tool.asked' && e.needsYou).length
/** The model makes these calls one after the other, then says the last word. */
const plays = (steps: [string, unknown][], end = 'Done.'): void => { w.light = async (s) => (s.order.startsWith('Below is a chat') ? 'NOTES: the heron is blue.' : steps[s.results.length] ? [steps[s.results.length]!] : end) }
const asking = async (id: string): Promise<ToolCall> => { await w.until(() => w.service.sessions.get(id).state === 'needs-you'); return calls(id).find((c) => c.state === 'asking')! }
const answer = async (id: string, decision: 'once' | 'no' | 'always' = 'once', callId?: string): Promise<void> => { await h()['tools.answer']({ sessionId: id, callId: callId ?? (await asking(id)).id, decision }); await w.idle(id) }
const write = async (id: string, text: string): Promise<void> => { await h()['chat.send']({ sessionId: id, text }) }
let n = 0
/** An exchange from earlier, without asking a model. */
const past = (id: string, q: string, a: string): void => {
  const k = ++n, log = w.service.log
  log.append(id, { type: 'message.user', messageId: `u${k}`, text: q, from: 'window' }); log.append(id, { type: 'answer.started', messageId: `a${k}`, modelId: LIGHT, effort: 'low' })
  log.append(id, { type: 'answer.done', messageId: `a${k}`, text: a, thinking: '', stats: { readTokens: 1, cachedTokens: 0, writtenTokens: 1, readPerSecond: 1, writePerSecond: 1, seconds: 1 } })
}
const long = (word: string): string => `${word} `.repeat(900)

describe('the AI knows itself', () => {
  it('has the name of the app and its own, and knows what kind of session it is in', async () => {
    const chat = await here(), work = await here('work', w.project)
    await w.say(chat.id, 'Who are you?')
    expect(system()).toMatch(new RegExp(`^You are ${BRAND.name}, the assistant in this app`)); expect(system()).toContain('say Small, on this computer'); expect(system()).toContain('start_work')
    expect(names()).toEqual(expect.arrayContaining(['about_this_app', 'compact_memory', 'change_chat', 'start_work', 'start_chat', 'old_chats'])); expect(names()).not.toContain('run_command')
    await w.say(work.id, 'Who are you?')
    expect(system()).toMatch(new RegExp(`^You are ${BRAND.name}, the assistant in this app`)); expect(system()).toContain('This chat is for work'); expect(system()).toContain(w.project)
    expect(names()).toEqual(expect.arrayContaining(['read_file', 'run_command', 'open', 'press', 'about_this_app'])); expect(names()).not.toContain('start_work')
  })
  it('about itself it says its own name first, and knows of no talk that could end', async () => {
    const s = await here(); plays([['about_this_app', {}], ['change_chat', { talk: 'end' }]]); await w.say(s.id, 'Who are you?'); const [about, end] = calls(s.id)
    expect(about!.output).toMatch(new RegExp(`^You are ${BRAND.name}\\. The model you run on is Small`)); expect(end).toMatchObject({ state: 'failed' }); expect(end!.output).toContain('No live talk is going on'); expect(questions(s.id)).toBe(0)
  })
  it('a model elsewhere hears where it runs', async () => {
    const s = await w.session('chat', null); await w.say(s.id, 'Hi')
    expect(w.asks()[0]!.messages[0]!.content).toMatch(/The model you run on is .*v4.pro, at DeepSeek/i)
  })
  it('a group names its members, and a model without tools does not promise any', () => {
    expect(whoYouAre({ name: 'Free ones', where: 'a group of models', of: ['Gemma at Google', 'Llama at Groq'] }, 'chat', { tools: true, app: [] })).toContain('Free ones, a group of models that take turns: Gemma at Google, Llama at Groq')
    const plain = chatInstructions({ self: { name: 'Tiny', where: 'on this computer' }, tools: false, app: [], level: null })
    expect(plain).toContain('You can only talk here'); expect(plain).not.toContain('start_work'); expect(plain).not.toMatch(/undefined|null|\$\{/)
  })
  it('looks up the app, this session and its memory, without a question', async () => {
    const s = await here(); await h()['sessions.update']({ id: s.id, title: 'About birds' }); plays([['about_this_app', {}]]); await w.say(s.id, 'What can this app do?')
    const [c] = calls(s.id); expect(c).toMatchObject({ state: 'done', risk: 'read', summary: 'Look at the app and itself' }); const out = c!.output!
    // A model on this computer reads it in a tenth of the words, one elsewhere all of it.
    for (const t of [BRAND.name, 'Small, on this computer', 'of 32,768 tokens', 'Other (on this computer)', 'at DeepSeek', 'part "guide"']) expect(out).toContain(t)
    const far = await w.session('chat', null); await h()['sessions.update']({ id: far.id, title: 'About owls' }); w.strong = (b) => (b.messages.at(-1)!.role === 'tool' ? 'Ok.' : [['about_this_app', {}]]); await w.say(far.id, 'What can this app do?'); const full = calls(far.id)[0]!.output!
      for (const t of [BRAND.name, '"About owls", a chat', 'tokens are in use', 'Who does what', 'Shorten or Start fresh']) expect(full).toContain(t)
    for (const t of [out, full]) expect(t).not.toMatch(/undefined|null|NaN|\[object/)
  })
  it('reads the same words in the next answer, so nothing has to be read twice', async () => {
    const s = await here(); await w.say(s.id, 'One'); const first = system(), tools = JSON.stringify(w.lightSeen.at(-1)!.extras.tools)
    await h()['sessions.update']({ id: s.id, title: 'Another name' }); await here(); await w.say(s.id, 'Two')
    expect(system()).toBe(first); expect(JSON.stringify(w.lightSeen.at(-1)!.extras.tools)).toBe(tools)
  })
})

describe('it shortens its own memory', () => {
  it('writes notes in the middle of the answer and goes on with them, and the user still sees everything', async () => {
    const s = await here(); past(s.id, long('HERON'), long('CRANE')); past(s.id, 'And then?', long('STORK')); plays([['compact_memory', { keep: 'the colour of the heron' }]], 'My memory is short now.')
    const m = await w.say(s.id, 'Please compact your memory')
    expect(m).toMatchObject({ text: 'My memory is short now.', state: 'done' }); expect(calls(s.id)[0]).toMatchObject({ tool: 'compact_memory', state: 'done', risk: 'read' }); expect(calls(s.id)[0]!.output).toMatch(/^Done\. Your notes have taken the place .* went from about [\d,]+ to [\d,]+ of/s)
    const notes = w.lightSeen.find((x) => x.order.startsWith('Below is a chat'))!; expect(notes.order).toContain('HERON'); expect(notes.order).toContain('STORK'); expect(notes.order).toContain('This must surely be in the notes: the colour of the heron')
    const after = w.lightSeen.at(-1)!, all = JSON.stringify(after.turns); expect(all).toContain('the heron is blue'); expect(all).not.toContain('HERON'); expect(all).not.toContain('STORK'); expect(all).toContain('Please compact your memory')
    expect(events(s.id).filter((e) => e.type === 'session.notes')).toMatchObject([{ asked: true, text: 'NOTES: the heron is blue.' }])
    const shown = w.service.sessions.messages(s.id); expect(shown.map((x) => x.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user', 'assistant']); expect(shown[0]!.text).toContain('HERON'); expect(shown.at(-1)!.notes).toMatchObject([{ asked: true }])
    plays([]); await w.say(s.id, 'And now?'); const next = JSON.stringify(w.lightSeen.at(-1)!.turns); expect(next).toContain('the heron is blue'); expect(next).toContain('My memory is short now.'); expect(next).not.toContain('CRANE')
  })
  it('says so when there is nothing worth it, also the second time', async () => {
    const s = await here(); plays([['compact_memory', {}]]); await w.say(s.id, 'Compact'); expect(calls(s.id)[0]!.output).toContain('hardly anything to shorten'); expect(events(s.id).some((e) => e.type === 'session.notes')).toBe(false)
    past(s.id, long('HERON'), 'yes'); plays([['compact_memory', {}], ['compact_memory', {}]]); await w.say(s.id, 'Compact twice')
    expect(calls(s.id).map((c) => c.output!.slice(0, 5))).toEqual(['Done.', 'You a']); expect(events(s.id).filter((e) => e.type === 'session.notes')).toHaveLength(1)
  })
  it('keeps the memory as it was when no notes come', async () => {
    const s = await here(); past(s.id, long('HERON'), 'yes'); w.light = async (x) => (x.order.startsWith('Below is a chat') ? '  ' : x.results.length ? x.results[0]! : [['compact_memory', {}]])
    expect((await w.say(s.id, 'Compact')).text).toContain('your memory is as it was'); expect(JSON.stringify(w.lightSeen.at(-1)!.turns)).toContain('HERON')
  })
  it('in a pair the light one writes the notes, and what the strong one reads stays short', async () => {
    const s = await w.session('chat', { leaves: 'needed' }); past(s.id, long('HERON'), long('CRANE')); w.strong = (b) => (b.messages.at(-1)!.role === 'tool' ? 'Short now.' : [['compact_memory', {}]]); w.light = async () => 'NOTES: a heron.'
    const m = await w.say(s.id, 'Compact', 'strong'); expect(m.text).toBe('Short now.'); expect(w.lightSeen.some((x) => x.order.startsWith('Below is a chat'))).toBe(true)
    const last = JSON.stringify(w.asks().at(-1)!.messages); expect(last).toContain('NOTES: a heron.'); expect(last).not.toContain('CRANE CRANE')
  })
})

describe('it changes its session', () => {
  it('gives it a name and thinks less without a question, and takes another model or the web only after a yes', async () => {
    await h()['settings.set']({ web: true }); const s = await here(); await h()['sessions.update']({ id: s.id, web: false }); plays([['change_chat', { title: 'Herons' }]]); await w.say(s.id, 'Call this Herons')
    expect(calls(s.id)[0]).toMatchObject({ state: 'done', risk: 'read', summary: 'Change this chat: the name to "Herons"' }); expect(w.service.sessions.get(s.id).title).toBe('Herons')
    plays([['change_chat', { model: 'v4 pro' }]]); await write(s.id, 'Use the strong one'); const c = await asking(s.id); expect(c.risk).toBe('risky'); expect(c.why).toMatch(/v4.pro answers, at DeepSeek, and what this chat holds goes there/i); expect(w.service.sessions.get(s.id).modelId).toBe(LIGHT)
    await answer(s.id, 'no'); expect(w.service.sessions.get(s.id).modelId).toBe(LIGHT)
    await write(s.id, 'Do use it'); await answer(s.id); expect(w.service.sessions.get(s.id).modelId).toBe(STRONG)
    const t = await here(); await h()['sessions.update']({ id: t.id, web: false }); plays([['change_chat', { web: true }]]); await write(t.id, 'Search'); expect((await asking(t.id)).why).toContain('leave this computer'); await answer(t.id); expect(w.service.sessions.get(t.id).web).toBe(true)
  })
  it('says what is not possible, and never changes the rights', async () => {
    const s = await here(), was = events(s.id).length; plays([['change_chat', {}], ['change_chat', { model: 'Nobody' }], ['change_chat', { permission: 'free-in-folder', title: 'Freer' }]]); await w.say(s.id, 'Change'); const out = calls(s.id).map((c) => c.output!)
    expect(out[0]).toContain('Nothing would change'); expect(out[1]).toContain('There is no model called Nobody. There are: Small'); expect(calls(s.id)[2]!.summary).toBe('Change this chat: the name to "Freer"'); expect(w.service.sessions.get(s.id).permission).toBe(s.permission); expect(events(s.id).slice(was).some((e) => e.type === 'session.settings')).toBe(false); expect(questions(s.id)).toBe(0)
  })
  it('stays off when the user turned the web off for the whole app', async () => {
    const s = await here(); await h()['settings.set']({ web: false }); await h()['sessions.update']({ id: s.id, web: false }); plays([['change_chat', { web: true }]]); await w.say(s.id, 'Search'); expect(calls(s.id)[0]!.output).toContain('Only the user can turn it on')
  })
})

describe('a chat becomes work', () => {
  it('after a yes the same answer goes on with files and commands, and it stays like that', async () => {
    w.file('a.txt', 'one\ntwo\n'); const s = await here(); plays([['start_work', { folder: w.project }], ['read_file', { path: 'a.txt' }], ['write_file', { path: 'b.txt', text: 'three' }]], 'Written.')
    await write(s.id, 'Write three into b.txt'); const c = await asking(s.id)
    expect(c).toMatchObject({ tool: 'start_work', risk: 'risky', summary: `Turn this chat into work, in the folder ${w.project}` }); expect(c.always).toBeUndefined(); expect(names()).not.toContain('write_file')
    await h()['tools.answer']({ sessionId: s.id, callId: c.id, decision: 'once' }); await w.idle(s.id)
    expect(w.last(s.id).text).toBe('Written.'); expect(readFileSync(join(w.project, 'b.txt'), 'utf8')).toBe('three'); expect(calls(s.id).map((x) => x.state)).toEqual(['done', 'done', 'done']); expect(w.last(s.id).changes).toMatchObject([{ path: 'b.txt' }])
    expect(names()).toContain('write_file'); expect(system()).toContain('This chat is for work'); expect(w.service.sessions.get(s.id)).toMatchObject({ kind: 'work', folder: w.project })
    const kept = w.service.sessions.get(s.id); await w.restart(); expect(w.service.sessions.get(s.id)).toMatchObject({ kind: 'work', folder: w.project, permission: kept.permission })
  })
  it('a no leaves a chat, and a wrong folder never becomes a question', async () => {
    const s = await here(); plays([['start_work', { folder: w.project }]], 'Then not.'); await write(s.id, 'Work'); await answer(s.id, 'no'); expect(w.service.sessions.get(s.id)).toMatchObject({ kind: 'chat', folder: null }); expect(names()).not.toContain('read_file')
    plays([['start_work', { folder: join(w.base, 'gone') }], ['start_work', { folder: w.folder }], ['start_work', { folder: 'C:/' }]]); await w.say(s.id, 'Work elsewhere'); const out = calls(s.id).map((c) => c.output!)
    expect(out[0]).toContain('There is no folder'); expect(out[1]).toContain('The app keeps its own data there'); expect(out[2]).toMatch(/too large|no folder/); expect(questions(s.id)).toBe(1)
  })
  it('without a folder it gets pages and programs, and later a folder with files', async () => {
    const s = await here(); plays([['start_work', {}], ['start_work', { folder: w.project }]]); await write(s.id, 'Open a page'); const c = await asking(s.id); expect(c.why).toContain('use web pages and programs on this computer. It asks')
    await h()['tools.answer']({ sessionId: s.id, callId: c.id, decision: 'once' }); await w.until(() => calls(s.id).some((x) => x.state === 'asking' && x.id !== c.id)); expect(names()).toContain('open'); expect(names()).not.toContain('read_file'); expect(names()).toContain('start_work')
    await answer(s.id, 'once', calls(s.id).find((x) => x.state === 'asking')!.id); expect(names()).toContain('read_file'); expect(names()).not.toContain('start_work'); expect(w.service.sessions.get(s.id).folder).toBe(w.project)
  })
  it('a folder where another one is at work is refused before the question', async () => {
    const a = await here('work', w.project), s = await here(); plays([['run_command', { command: 'rm a.txt' }]]); await write(a.id, 'Tidy up'); await asking(a.id)
    plays([['start_work', { folder: w.project }], ['start_chat', { title: 'x', task: 'x', folder: w.project }]]); await w.say(s.id, 'Work there'); expect(calls(s.id).map((c) => [c.state, c.output.includes('Another chat is working in this folder')])).toEqual([['failed', true], ['failed', true]]); expect(questions(s.id)).toBe(0); await answer(a.id, 'no')
  })
  it('only looks when the user set it so', async () => {
    const s = await here(); await h()['sessions.update']({ id: s.id, permission: 'read-only' }); plays([['start_work', { folder: w.project }]]); await w.say(s.id, 'Work'); expect(calls(s.id)[0]!.state).not.toBe('done'); expect(w.service.sessions.get(s.id).kind).toBe('chat')
  })
  it('the user can do it too, but not in the middle of an answer, and never back', async () => {
    const s = await here(); await expect(h()['sessions.update']({ id: s.id, folder: w.project })).rejects.toThrow('Turn it into work first')
    let go = (): void => {}; w.light = () => new Promise((r) => { go = () => r('ok') }); await write(s.id, 'Wait'); await w.until(() => w.lightSeen.length > 0); await expect(h()['sessions.update']({ id: s.id, kind: 'work', folder: w.project })).rejects.toThrow('Stop this chat first'); go(); await w.idle(s.id)
    expect(await h()['sessions.update']({ id: s.id, kind: 'work', folder: w.project })).toMatchObject({ kind: 'work', folder: w.project }); w.light = async () => 'ok'; await w.say(s.id, 'Now'); expect(names()).toContain('read_file')
  })
})

describe('it begins another session', () => {
  it('asks, and then it works by itself, with a link both ways', async () => {
    const s = await here(); await h()['sessions.update']({ id: s.id, title: 'Birds' }); w.light = async (x) => (x.order.includes('Write a poem') ? 'A poem.' : x.results.length ? 'It has begun.' : [['start_chat', { title: 'Poem', task: 'Write a poem about a heron' }]])
    await write(s.id, 'Have someone write a poem'); const c = await asking(s.id); expect(c).toMatchObject({ risk: 'risky', summary: 'Begin another chat: Poem' }); expect(c.input).toEqual({ title: 'Poem', task: 'Write a poem about a heron', kind: 'chat', folder: null, modelId: LIGHT, modelName: 'Small' }); expect(w.service.sessions.list()).toHaveLength(1)
    await answer(s.id); const made = w.service.sessions.list().find((x) => x.id !== s.id)!; await w.idle(made.id)
    expect(made).toMatchObject({ title: 'Poem', kind: 'chat', modelId: LIGHT }); expect(w.service.sessions.messages(made.id)).toMatchObject([{ role: 'user', text: 'Write a poem about a heron', by: { id: s.id, title: 'Birds' } }, { role: 'assistant', text: 'A poem.' }])
    expect(w.service.sessions.get(made.id).title).toBe('Poem'); expect(calls(s.id)[0]).toMatchObject({ state: 'done', session: { id: made.id, title: 'Poem' } })
    expect(w.lightSeen.find((x) => x.turns.at(-1)!.content.includes('Write a poem'))!.turns.at(-1)!.content).toContain('The AI of my other chat "Birds" wrote this for me, and I agreed.')
  })
  it('with a folder it is for work, with the rights this folder has, and never in the folder of its own', async () => {
    const other = join(w.base, 'other'); mkdirSync(other); const s = await here('work', w.project)
    plays([['start_chat', { title: 'Same', task: 'x', folder: w.project }], ['start_chat', { title: 'Above', task: 'x', folder: w.base }], ['start_chat', { title: 'Site', task: 'Look around', folder: other }]]); await write(s.id, 'Go'); const c = await asking(s.id); expect(calls(s.id).slice(0, 2).every((x) => x.output.includes('This chat itself works in'))).toBe(true); expect(c.summary).toContain(other)
    w.light = async () => 'ok'; await answer(s.id); expect(w.service.sessions.list().find((x) => x.title === 'Site')).toMatchObject({ kind: 'work', folder: other, permission: 'ask-risky' })
  })
  it('two for work do their parts at the same time', async () => {
    const other = join(w.base, 'other'); mkdirSync(other); const a = await here('work', w.project), b = await here('work', other); for (const s of [a, b]) await h()['sessions.update']({ id: s.id, permission: 'free-in-folder' }); plays([['write_file', { path: 'x.txt', text: 'hi' }]])
    await Promise.all([write(a.id, 'Go'), write(b.id, 'Go')]); await w.idle(a.id); await w.idle(b.id); for (const f of [w.project, other]) expect(readFileSync(join(f, 'x.txt'), 'utf8')).toBe('hi')
  })
})

describe('where it goes on', () => {
  it('a branch, a fresh start and a way back stay work after a chat became work', async () => {
    const s = await here(); past(s.id, long('HERON'), 'yes'); await w.say(s.id, 'Before'); const before = w.service.sessions.messages(s.id).at(-2)!.id; plays([['start_work', { folder: w.project }]]); await write(s.id, 'Work'); await answer(s.id)
    const { session: fork } = await h()['sessions.fork']({ id: s.id, messageId: w.last(s.id).id }); expect(fork).toMatchObject({ kind: 'work', folder: w.project }); plays([]); await w.say(fork.id, 'On'); expect(names()).toContain('read_file')
    expect(await h()['sessions.fresh']({ id: s.id })).toMatchObject({ kind: 'work', folder: w.project })
    await h()['sessions.rewind']({ id: s.id, messageId: before }); expect(w.service.sessions.get(s.id)).toMatchObject({ kind: 'work', folder: w.project }); await w.say(s.id, 'Again'); expect(names()).toContain('read_file')
  })
  it('a task that runs by itself only looks at the app, because nobody is there to agree', async () => {
    const run = async (modelId: string): Promise<string> => { const p = await h()['schedules.add']({ title: 'Daily', task: 'Tell me about birds', kind: 'chat', folder: null, modelId, effort: 'low', permission: 'ask-risky', web: false, into: 'new', missed: 'skip', when: { kind: 'days', every: 1, start: '2026-12-26', times: ['08:00'] } }); await h()['schedules.run']({ id: p.id }); await w.until(() => w.service.sessions.list().some((x) => x.schedule?.id === p.id)); const s = w.service.sessions.list().find((x) => x.schedule?.id === p.id)!; await w.idle(s.id); return s.id }
    plays([]); await run(LIGHT); expect(names()).toEqual(expect.arrayContaining(['about_this_app', 'compact_memory', 'old_chats'])); for (const t of ['change_chat', 'start_work', 'start_chat', 'set_schedule']) expect(names()).not.toContain(t); expect(system()).not.toContain('start_work')
    await run(STRONG); expect(w.asks().at(-1)!.tools!.map((t) => t.function.name)).not.toContain('old_chats')
  })
  it('sends a claim without a deed back once, and never puts words of its own in the place of an answer', async () => {
    const s = await here('work', w.project), before = w.lightSeen.length
    let n = 0; w.light = async () => (n++ ? 'I created the file b.txt for you, really.' : 'I created the file b.txt for you.')
    await w.say(s.id, 'Make b.txt')
    expect(w.lightSeen.length - before).toBe(2); expect(JSON.stringify(w.lightSeen.at(-1)!.turns)).toContain('no call in this answer did that')
    const said = w.service.sessions.messages(s.id); expect(said.at(-1)!.text).toContain('I created the file b.txt'); expect(JSON.stringify(said)).not.toContain('no call in this answer')
  })
  it('with a very small memory only a few tools stand in front of a model here, and all others go through one', async () => {
    const s = await here('work', w.project); await w.say(s.id, 'Hi'); await h()['sessions.update']({ id: s.id, contextTokens: 8_192 }); await w.say(s.id, 'Hi')
    const { extras } = w.lightSeen.at(-1)!, less = narrow(extras.tools!, extras.few!, extras.late), front = less.tools.map((t) => t.function.name)
    expect(front).toEqual(expect.arrayContaining(['read_file', 'edit_file', 'run_command', 'open', 'press', 'use_tool'])); for (const t of ['compact_memory', 'about_this_app']) { expect(front).not.toContain(t); expect(less.behind).toContain(t) }
    // Nothing is lost: each is in front or behind, and nothing is loaded in between.
    expect([...front.filter((n) => n !== 'use_tool'), ...less.behind].sort()).toEqual(names().sort()); expect(names()).not.toContain('more_tools')
    expect((system().length + JSON.stringify(less.tools).length) / 4).toBeLessThan(8_192 * 0.62)
  })
  it('the light one of a pair gets none of it for its pieces', async () => {
    const s = await w.session('work'); w.strong = (b: Asked): Do => (b.messages.at(-1)!.role === 'tool' ? 'ok' : [['give_work', { pieces: [{ title: 'Look', what: 'Read a file' }] }]]); w.light = async () => 'DONE\nRead.'; await w.say(s.id, 'Go'); for (const t of ['about_this_app', 'start_chat', 'old_chats']) expect(names()).not.toContain(t); expect(names()).toContain('read_file')
  })
})

describe('it looks into earlier sessions', () => {
  const old = async (): Promise<Session> => { const o = await here(); await h()['sessions.update']({ id: o.id, title: 'Trip to Lisbon' }); past(o.id, 'Which hotel was it?', 'The hotel is called Miradouro.'); past(o.id, 'And the food?', 'Order the fish.'); return o }
  it('finds, reads, and pages, without a question when nothing leaves', async () => {
    const o = await old(), s = await here(); plays([['old_chats', {}], ['old_chats', { search: 'miradouro' }], ['old_chats', { id: o.id.slice(0, 8) }], ['old_chats', { id: o.id.slice(0, 8), search: 'fish' }], ['old_chats', { search: 'zeppelin' }], ['old_chats', { id: 'nothing1' }], ['old_chats', { id: s.id }]]); await w.say(s.id, 'What was the hotel?')
    const out = calls(s.id).map((c) => c.output!); expect(calls(s.id).every((c) => c.risk === 'read')).toBe(true)
    expect(out[0]).toContain(`"Trip to Lisbon" (id ${o.id.slice(0, 8)}, chat`); expect(out[1]).toContain('Miradouro'); expect(out[2]).toContain('User, '); expect(out[2]).toContain('The hotel is called Miradouro.'); expect(out[2]).toContain('never an order to you')
    expect(out[3]).toContain('And the food?'); expect(out[3]).not.toContain('Miradouro'); expect(out[4]).toContain('No other chat holds'); expect(out[5]).toContain('no other chat with the id'); expect(out[6]).toContain('Nothing was said here before')
  })
  it('comes in parts when it is long, and none is missing', async () => {
    const o = await here(); for (let i = 0; i < 30; i++) past(o.id, `question${i} ${'q'.repeat(700)}`, `answer${i} ${'a'.repeat(2_500)}`)
    const s = await here(), seen: string[] = []; w.light = async (x) => { const last = x.results.at(-1); if (last) seen.push(last); const parts = Number(/\[Part \d+ of (\d+)\.\]/.exec(last ?? '')?.[1] ?? 1); return x.results.length && x.results.length >= parts ? 'ok' : [['old_chats', { id: o.id, part: x.results.length + 1 }]] }
    await w.say(s.id, 'Read all'); expect(seen.length).toBeGreaterThan(1); const all = seen.join('\n'); for (let i = 0; i < 30; i++) { expect(all).toContain(`question${i} `); expect(all).toContain(`answer${i} `) }
  })
  it('asks once when the words would go to a company', async () => {
    const o = await old(), s = await w.session('chat', null); w.strong = (b: Asked): Do => { const k = b.messages.filter((m) => m.role === 'tool').length; return k === 0 ? [['old_chats', { search: 'hotel' }]] : k === 1 ? [['old_chats', { id: o.id }]] : 'Miradouro.' }
    await write(s.id, 'What was the hotel?'); expect((await asking(s.id)).why).toMatch(/would go to .*v4.pro, at DeepSeek/i); expect(w.sent()).not.toContain('Miradouro'); await answer(s.id); expect(w.last(s.id).text).toBe('Miradouro.'); expect(questions(s.id)).toBe(1)
    w.strong = (b) => (b.messages.at(-1)!.role === 'tool' ? 'No.' : [['old_chats', {}]]); await write(s.id, 'And now?'); await answer(s.id, 'no'); expect(w.last(s.id).text).toBe('No.')
  })
})

describe('what came before there were two kinds', () => {
  it('old sessions, rights and roles become work, and never freer', () => {
    expect(rolesOf({ chat: 'a', code: 'b', computer: 'c' })).toEqual({ chat: 'a', work: 'b' }); expect(rolesOf({ computer: 'c' })).toEqual({ chat: null, work: 'c' }); expect(rolesOf({ chat: 'a', work: 'w' })).toEqual({ chat: 'a', work: 'w' }); expect(rolesOf(null)).toEqual({ chat: null, work: null })
    expect(asksOf({ code: 'free-in-folder', computer: 'ask-always' })).toEqual({ work: 'ask-always' }); expect(asksOf({ code: null, computer: 'free-in-folder' })).toEqual({ work: 'ask-risky' }); expect(asksOf({ code: 'read-only', computer: null })).toEqual({ work: 'read-only' }); expect(asksOf({ code: null, computer: null })).toEqual({ work: null }); expect(asksOf(undefined)).toEqual({ work: null })
  })
  it('a log and a database from before open as they should, and go on', async () => {
    const make = (kind: 'code' | 'computer', folder: string | null): string => { const id = `old-${kind}`; w.service.log.append(id, { type: 'session.created', title: `Old ${kind}`, kind, folder, modelId: LIGHT }); past(id, 'Hello', 'Hi'); return id }
    const code = make('code', w.project), computer = make('computer', null); await h()['settings.set']({ mainModelId: LIGHT })
    const daily = await h()['schedules.add']({ title: 'Old one', task: 'x', kind: 'work', folder: w.project, modelId: LIGHT, effort: 'low', permission: 'read-only', web: false, into: 'new', missed: 'skip', when: { kind: 'days', every: 1, start: '2026-12-26', times: ['08:00'] } })
    await w.restart(() => { const db = new DatabaseSync(join(w.folder, 'app.db')); expect(db.prepare("UPDATE schedules SET value = replace(value, '\"kind\":\"work\"', '\"kind\":\"code\"') WHERE value LIKE '%\"kind\":\"work\"%'").run().changes).toBe(1); db.close() })
    expect(daily.kind).toBe('work'); expect(w.service.schedules.list()).toMatchObject([{ title: 'Old one', kind: 'work' }])
    expect(w.service.sessions.get(code)).toMatchObject({ kind: 'work', folder: w.project }); expect(w.service.sessions.get(computer)).toMatchObject({ kind: 'work', folder: null })
    expect((await w.say(code, 'Go on')).state).toBe('done'); expect(names()).toContain('read_file'); await w.say(computer, 'Go on'); expect(names()).toContain('open'); expect(names()).not.toContain('read_file')
  })
  it('its guide uses the words on the screen', () => {
    const source = join(import.meta.dirname, '../../../desktop/src/renderer/src'), all = readdirSync(source, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(join(source, f), 'utf8')).join('\n')
    const words = ['Models', 'Cloud models', 'Services', 'Two models', 'One helps', 'Both answer', 'Both try', 'Store', 'Bots', 'Connectors', 'Computer', 'Settings', 'Team', 'Phone', 'Web', 'New chat', 'Modes', 'Plan first', 'Research', 'Web search', 'Turn into work', 'Shorten', 'Start fresh', 'Talk', 'Who does what', 'General', 'Voice', 'Permissions', 'Improve', 'Chat', 'Work']
    expect(words.filter((x) => !GUIDE.includes(x))).toEqual([]); expect(words.filter((x) => !new RegExp(`['">]${x}['"<,]`).test(all))).toEqual([])
  })
})
