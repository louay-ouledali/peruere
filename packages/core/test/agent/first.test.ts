import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppEvent, Session, ToolCall } from '@app/shared'
import { backToTools, gaveUp } from '../../src/agent/first.ts'
import { computerLines, shapeOfScreen, type Screen } from '../../src/app/computer.ts'
import { asksForNow, LOOK_UP } from '../../src/web/now.ts'
import { LIGHT, world, type Seen, type World } from '../mix/helpers.ts'
import { LAPTOP } from '../tuning/samples.ts'

describe('an answer that gives up', () => {
  it('is known by its words, in several languages', () => {
    for (const t of [
      'I do not have direct access to your computer\'s hardware specifications or system settings.', 'I cannot directly send image files into the chat interface, as I am a text-based assistant.', 'I can’t download files directly to your computer.',
      'I don\'t have access to information about your specific laptop screen.', 'I\'m unable to browse the internet.', 'As an AI, I can only talk.', 'I am just a language model.', 'I cannot directly access or change system settings like your wallpaper.',
      'Je ne peux pas accéder à vos fichiers.', 'Je n\'ai pas accès à Internet.', 'Ich kann deine Dateien leider nicht öffnen.', 'Ich habe keinen Zugriff auf deinen Computer.', 'No puedo abrir programas.', 'Non posso aprire il file.', 'Não tenho acesso ao seu computador.', 'لا أستطيع الوصول إلى ملفاتك',
    ]) expect(gaveUp(t), t).toBe('cannot')
    for (const t of [
      'I do not have any information about a Gemma 5 model yet. My current knowledge only goes up to the release of Gemma 4.', 'My training data has a cutoff point.', 'I am not sure about the specific voice options available in this app.', 'As of my last update, it was version 3.',
      'I\'m sorry, but I couldn\'t find specific information about the latest model. You might want to check the official website.', 'I don\'t know the answer.', 'Je n\'ai pas d\'informations à ce sujet.', 'Ich habe dazu keine Informationen.', 'Mein Wissen reicht nur bis 2025.',
    ]) expect(gaveUp(t), t).toBe('unknown')
  })
  it('is not what answers, asks back, or says no to harm', () => {
    for (const t of [
      'Opus 5.6 came out on 21 December [1].', 'I\'m not sure what you mean by a gym. Do you want a place to train models?', 'I can\'t help with that, because it would hurt somebody.', 'You can\'t open the door from outside.', 'I don\'t see any mistake in it.', 'Done. The file is in Documents.',
      'Cats can\'t taste sweet things.', '```js\nthrow new Error("I cannot access the file")\n```\nThis throws an error.', 'If you don\'t have access to the server, ask the owner.', '',
    ]) expect(gaveUp(t), t).toBeNull()
  })
  it('stays quick with a text made to hurt', () => { const from = Date.now(); for (const t of ['I can\'t '.repeat(2_000), `I don't ${'currently '.repeat(3_000)}`, 'ich kann '.repeat(3_000), `my knowledge ${'a '.repeat(5_000)}`, '`'.repeat(9_000)]) gaveUp(t); expect(Date.now() - from).toBeLessThan(500) })
  it('goes back when a tool was not tried, twice at most, and never when it looked again and stays with it', () => {
    const no = 'I cannot access your files.', none = 'I couldn\'t find any information about it.', tools = ['search', 'read_page', 'start_work']
    const first = backToTools(no, { tools, used: [], sent: 0, since: null })!
    expect(first).toContain('search, read_page, start_work'); expect(first).toContain('After start_work'); expect(first).toContain('stay with that')
    expect(backToTools(no, { tools: ['old_chats'], used: [], sent: 0, since: null })).not.toContain('start_work')
    expect(backToTools(no, { tools: [], used: [], sent: 0, since: null })).toBeNull()
    expect(backToTools(no, { tools, used: [], sent: 1, since: 0 })).toBeNull()
    expect(backToTools(no, { tools, used: ['start_work'], sent: 0, since: null })).toBeNull()
    expect(backToTools(none, { tools, used: ['search'], sent: 0, since: null })).toContain('after one search')
    expect(backToTools(none, { tools, used: ['search_web', 'search'], sent: 1, since: 1 })).toContain('after 2 searches')
    expect(backToTools(none, { tools, used: ['search', 'search', 'search'], sent: 1, since: 1 })).toBeNull()
    expect(backToTools(none, { tools, used: ['search_web'], sent: 2, since: 1 })).toBeNull()
    expect(backToTools('It is 5.6 [1].', { tools, used: [], sent: 0, since: null })).toBeNull()
  })
})

describe('a question about something that changes', () => {
  it('is known by its words', () => {
    for (const t of ['What is the latest Claude model?', 'Is there a Gemma 5?', 'who is the president of France', 'How much is a PS6 now?', 'When did it come out?', 'Quel est le dernier modèle ?', 'Was ist die neueste Version?', '¿Cuál es el último modelo?', 'ما هو أحدث هاتف؟', '最新のモデルは', 'What changed in 2026?', 'Are there any newer models?']) expect(asksForNow(t), t).toBe(true)
    for (const t of ['Hello.', 'Why is the sky blue?', 'Write a poem about the sea', 'What is 17 times 23?', 'Translate this into French: good morning', 'Fix the bug in main.ts']) expect(asksForNow(t), t).toBe(false)
  })
  it('is looked for only at the edges of a long text', () => { expect(asksForNow(`${'word '.repeat(300)} latest ${'word '.repeat(300)}`)).toBe(false); expect(asksForNow(`${'word '.repeat(600)} what is the latest one?`)).toBe(true) })
})

describe('in a chat', () => {
  let w: World
  beforeEach(async () => { w = await world({ screens: () => [{ width: 2560, height: 1600, scale: 1.5, hz: 240, inside: true, main: true }] }) })
  afterEach(async () => { await w.close() })
  const here = async (): Promise<Session> => w.service.handlers['sessions.create']({ kind: 'chat', modelId: LIGHT })
  const events = (id: string): AppEvent[] => w.service.log.ofSession(id), calls = (id: string): ToolCall[] => w.last(id).steps?.flatMap((x) => x.calls) ?? []
  const last = (s: Seen): string => s.turns.at(-1)!.content

  it('"I can\'t" is not the last word while a tool was not tried, and nothing keeps the first try', async () => {
    const s = await here(), heard: object[] = []
    w.service.onPush((topic, data) => { if (topic === 'answer.delta') heard.push(data as object) })
    w.light = async (x) => (x.results.length ? 'Your screen has 2560 x 1600 dots.' : last(x).includes('This note comes from the app') ? [['about_this_computer', {}]] : 'I do not have access to your hardware.')
    const m = await w.say(s.id, 'What screen do I have?')
    expect(m).toMatchObject({ state: 'done', text: 'Your screen has 2560 x 1600 dots.' }); expect(calls(s.id)).toMatchObject([{ tool: 'about_this_app', input: { part: 'computer' }, state: 'done', risk: 'read', summary: 'Look at this computer' }]); expect(calls(s.id)[0]!.output).toContain('2560 x 1600 dots, 16:10, 240 Hz, shown at 150%, built in')
    // It stays in view until the real answer is whole, and nothing keeps it.
    expect(heard).toContainEqual(expect.objectContaining({ held: 'anew' })); expect(JSON.stringify(events(s.id))).not.toMatch(/do not have access|This note comes/)
    // Afterwards the conversation looks as if it had used the tool at once.
    expect(JSON.stringify(w.lightSeen.at(-1)!.turns)).not.toMatch(/do not have access|This note comes/)
    expect(w.lightSeen[1]!.turns.at(-2)).toMatchObject({ role: 'assistant', content: 'I do not have access to your hardware.' })
  })
  it('it is believed when it stays with it, and asked only once more', async () => {
    const s = await here(); w.light = async (x) => (last(x).includes('This note comes') ? 'I can\'t open the door for you, but I can call somebody.' : 'I can\'t open doors.')
    expect((await w.say(s.id, 'Open the door')).text).toBe('I can\'t open the door for you, but I can call somebody.'); expect(w.lightSeen).toHaveLength(2)
    w.light = async (x) => (last(x).includes('This note comes') ? '' : 'I can\'t open doors.')
    expect(await w.say(s.id, 'Again')).toMatchObject({ state: 'done', text: 'I can\'t open doors.' })
  })
  it('a message about something that changes says so, always in the same way, and only where the web can be searched', async () => {
    const s = await here(), off = await here(); await w.service.handlers['sessions.update']({ id: off.id, web: false }); w.light = async () => 'Fine.'
    await w.say(s.id, 'What is the latest model?'); expect(last(w.lightSeen.at(-1)!)).toContain(LOOK_UP); const before = last(w.lightSeen.at(-1)!)
    await w.say(s.id, 'Thanks'); expect(last(w.lightSeen.at(-1)!)).not.toContain(LOOK_UP); expect(w.lightSeen.at(-1)!.turns.some((t) => t.content === before)).toBe(true)
    await w.say(off.id, 'What is the latest model?'); expect(JSON.stringify(w.lightSeen.at(-1)!.turns)).not.toContain('may have changed since you were trained')
    expect(w.service.sessions.messages(s.id)[0]!.text).toBe('What is the latest model?')
  })
})

describe('what it knows about the computer', () => {
  const screen = (more: Partial<Screen> = {}): Screen => ({ width: 1920, height: 1080, scale: 1, hz: 60, inside: false, main: false, ...more })
  it('has the parts and the screens, the main one first, and nothing about the user', () => {
    const t = computerLines(LAPTOP, [screen(), screen({ width: 2560, height: 1600, main: true, inside: true, hz: 240, scale: 1.5 })])
    expect(t).toMatch(/- Screen \(main\): 2560 x 1600 dots, 16:10, 240 Hz, shown at 150%, built in\n- Screen \(further\): 1920 x 1080 dots, 16:9, 60 Hz, shown at 100%/); expect(t).toContain(LAPTOP.cpu.name); expect(t).toContain(LAPTOP.gpus[0]!.name); expect(t).not.toMatch(/undefined|null|NaN|\[object/)
    expect(computerLines(LAPTOP, [])).toContain('Screen: not known')
  })
  it('calls the shape of a screen what shops call it', () => { expect([[3440, 1440], [2560, 1600], [1366, 768], [1080, 1920], [5120, 1440], [1000, 100]].map(([a, b]) => shapeOfScreen(a!, b!))).toEqual(['21:9', '16:10', '16:9', '9:16', '32:9', '10.00:1']) })
})
