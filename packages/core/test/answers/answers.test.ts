import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppEvent, Session } from '@app/shared'
import { ANSWERS, CHARACTER } from '../../src/agent/prompt.ts'
import { asksJudgement } from '../../src/auto/grade.ts'
import { GONE, pieces } from '../../src/sessions/context.ts'
import { docx, p, pdf, png } from '../files/samples.ts'
import { LIGHT, world, type Do, type World } from '../mix/helpers.ts'

let w: World
beforeEach(async () => { w = await world() })
afterEach(async () => { await w.close() })
const h = (): World['service']['handlers'] => w.service.handlers
const here = async (kind: 'chat' | 'work' = 'work'): Promise<Session> => h()['sessions.create']({ kind, modelId: LIGHT, ...(kind === 'work' ? { folder: w.project } : {}) })
const system = (): string => w.lightSeen.at(-1)!.turns[0]!.content, tail = (n = -1): string => w.lightSeen.at(n)!.turns.at(-1)!.content
/** These calls one after the other, then these last words, one after the other. */
const plays = (steps: Do[], ...ends: string[]): void => { let n = 0; w.light = async () => steps[n++] ?? ends[Math.min(n - steps.length, ends.length) - 1]! }
const outputs = (id: string): string[] => w.last(id).steps?.flatMap((s) => s.calls.map((c) => c.output ?? '')) ?? []

describe('names that stand nowhere', () => {
  const LIST = '- **alpha-tool**: Python\n- **beta_app**: Go\n- **gamma-site**: HTML\n', read: Do = [['read_file', { path: 'list.md' }]]
  beforeEach(() => w.file('list.md', LIST))
  it('go back once, unseen, and the better answer counts', async () => {
    const s = await here(); plays([read], 'They are:\n- **alpha-tool**\n- **beta_app**\n- **delta_db**', 'They are:\n- **alpha-tool**\n- **beta_app**\n- **gamma-site**')
    await w.say(s.id, 'Which projects are in list.md?')
    expect(tail()).toContain('“delta_db”'); expect(tail()).not.toContain('“alpha-tool”'); expect(w.last(s.id).text).toContain('gamma-site'); expect(w.last(s.id).unfound).toBeUndefined(); expect(JSON.stringify(w.service.sessions.messages(s.id))).not.toContain('delta_db')
  })
  it('get a mark when they come again, and it goes back no second time', async () => {
    const s = await here(), end = 'They are:\n- **alpha-tool**\n- **beta_app**\n- **delta_db**'; plays([read], end); const before = w.lightSeen.length
    await w.say(s.id, 'Which projects are in list.md?'); expect(w.lightSeen.length - before).toBe(3); expect(w.last(s.id)).toMatchObject({ text: end, unfound: ['delta_db'] })
  })
  it('are no inventions when they are the chat\u2019s own tools', async () => {
    const s = await here('chat'), table = 'These are my tools:\n\n| Tool | For |\n|---|---|\n| `old_chats` | earlier chats |\n| `change_app` | settings |\n| `set_schedule` | later |\n| `read_document` | files |\n| `ask_user` | questions |'
    const file = await w.attach(s.id, 'list.md', LIST); plays([], 'Read.'); await h()['chat.send']({ sessionId: s.id, text: 'Look.', files: [file.id] }); await w.idle(s.id)
    plays([], table); const before = w.lightSeen.length; await w.say(s.id, 'Set them all on a table')
    expect(w.lightSeen.length - before).toBe(1); expect(w.last(s.id).unfound).toBeUndefined()
  })
  it('only get the mark in a chat: an answer there is not taken back', async () => {
    const s = await here('chat'), end = 'They are:\n- **alpha-tool**\n- **beta_app**\n- **delta_db**'
    const file = await w.attach(s.id, 'list.md', LIST); plays([], 'Read.'); await h()['chat.send']({ sessionId: s.id, text: 'Look.', files: [file.id] }); await w.idle(s.id)
    plays([], end); const before = w.lightSeen.length; await w.say(s.id, 'Which projects are in it?')
    expect(w.lightSeen.length - before).toBe(1); expect(w.last(s.id)).toMatchObject({ text: end, unfound: ['delta_db'] })
  })
  it('stay alone when nothing was read, and count as read when they stood in an earlier result or message', async () => {
    const s = await here(); plays([], 'Look at src/never.ts for that.'); await w.say(s.id, 'Hi'); expect(w.last(s.id).unfound).toBeUndefined()
    plays([read], 'Fine.'); await w.say(s.id, 'Read list.md. I also have zeta_x.py.'); plays([], 'gamma-site, and your file zeta_x.py.'); await w.say(s.id, 'And?'); expect(w.last(s.id).unfound).toBeUndefined()
  })
})

describe('how it answers', () => {
  it('stands in every instruction, and the character only where it was chosen', async () => {
    const chat = await here('chat'), work = await here(), far = await w.session('chat', null), farSystem = (): string => w.asks().at(-1)!.messages[0]!.content; plays([], 'Hi.')
    // A chat and work with a model here get the short words, one elsewhere all of them.
    await w.say(chat.id, 'Hi'); expect(system()).toContain('Reply in English, unless the user asks for another language. The answer itself comes first.'); expect(system()).not.toContain(ANSWERS.trim()); expect(system()).toContain(CHARACTER.adviser.trim())
    await w.say(far.id, 'Hi'); expect(farSystem()).toContain(ANSWERS.trim()); expect(farSystem()).toContain(CHARACTER.adviser.trim())
    await w.say(work.id, 'Hi'); expect(system()).toContain('Reply in English, unless the user asks for another language. The answer itself comes first.'); expect(system()).not.toContain(ANSWERS.trim()); expect(system()).not.toContain(CHARACTER.adviser.trim()); expect(system()).toContain('Stay short and factual.')
    await h()['settings.set']({ character: 'plain' }); await w.say(far.id, 'Hi'); expect(farSystem()).not.toContain('adviser'); await w.say(chat.id, 'Hi'); expect(system()).not.toContain('adviser')
  })
  it('hears a question for a judgement', () => {
    for (const t of ['Compare the two files', 'What do you think of this project?', 'Was hältst du davon?', 'Qu\'en penses-tu ?', 'Who is this person?', 'Prüfe den Brief', 'ما رأيك في هذا المشروع؟']) expect(asksJudgement(t), t).toBe(true)
    for (const t of ['Create a file named notes.txt', 'What is the capital of France?', 'Öffne die Seite', 'Translate this to German']) expect(asksJudgement(t), t).toBe(false)
  })
  it('draws its conclusions first, once two things were read, and nobody sees the note', async () => {
    w.file('a.md', 'A'); w.file('b.md', 'B'); const s = await here(), NOTE = 'up to three conclusions', from = w.lightSeen.length; await h()['sessions.update']({ id: s.id, effort: 'low' })
    plays([[['read_file', { path: 'a.md' }]], [['read_file', { path: 'b.md' }]]], 'A is better.'); await w.say(s.id, 'Compare a.md and b.md')
    expect(w.lightSeen.slice(from).map((x) => x.turns.at(-1)!.content.includes(NOTE))).toEqual([false, false, true]); expect(JSON.stringify(w.service.log.ofSession(s.id))).not.toContain(NOTE)
    plays([[['read_file', { path: 'a.md' }]], [['write_file', { path: 'c.md', text: 'x' }]]], 'Done.'); await h()['sessions.update']({ id: s.id, permission: 'free-in-folder' }); await w.say(s.id, 'Check a.md and write c.md'); expect(tail()).not.toContain(NOTE)
    await h()['sessions.update']({ id: s.id, effort: 'off' }); plays([], 'B.'); await w.say(s.id, 'Compare them again'); expect(tail()).not.toContain(NOTE)
  })
})

describe('one tool for files of every kind', () => {
  it('reads Word and PDF in the folder, finds words in them, and says when it can\'t see', async () => {
    writeFileSync(join(w.project, 'letter.docx'), docx(p('Élodie writes from Orléans.'))); writeFileSync(join(w.project, 'paper.pdf'), pdf(['The answer is forty-two.'])); writeFileSync(join(w.project, 'photo.png'), png(8, 8)); writeFileSync(join(w.project, 'tool.bin'), Buffer.from([0x4d, 0x5a, 0, 0, 1, 2]))
    const s = await here(); plays([['letter.docx', {}], ['paper.pdf', { find: 'answer' }], ['photo.png', {}], ['tool.bin', {}]].map(([path, more]): Do => [['read_file', { path, ...(more as object) }]]), 'Done.')
    await w.say(s.id, 'Read them'); const o = outputs(s.id)
    expect(o[0]).toContain('Élodie writes from Orléans.'); expect(o[1]).toContain('forty-two'); expect(o[2]).toContain('this model sees no pictures'); expect(o[3]).toContain('is a program')
  })
  it('takes a file that was sent by its name, and says so when the folder has one with the same name', async () => {
    const s = await here(), f = await w.attach(s.id, 'note.txt', 'SENT ONE'); plays([[['read_file', { path: 'note.txt' }]]], 'Done.')
    await h()['chat.send']({ sessionId: s.id, text: 'Read it', files: [f.id] }); await w.idle(s.id); expect(outputs(s.id)[0]).toContain('SENT ONE'); expect(JSON.stringify(w.lightSeen.at(-1)!.extras.tools)).not.toContain('read_document')
    w.file('note.txt', 'FOLDER ONE'); plays([[['read_file', { path: 'note.txt' }]], [['read_file', { path: f.id.slice(0, 8) }]]], 'Done.'); await w.say(s.id, 'Again'); expect(outputs(s.id)[0]).toMatch(/FOLDER ONE[\s\S]*also sent a file with this name/); expect(outputs(s.id)[1]).toContain('SENT ONE')
  })
})

it('results of this question shrink and never go, older ones may', () => {
  const at = '2026-12-27T10:00:00', e = (seq: number, b: object): AppEvent => ({ seq, sessionId: 's', at, ...b }) as AppEvent, list = `Repositories\n${Array.from({ length: 40 }, (_, i) => `- **thing-${i}**: ${'words '.repeat(20)}`).join('\n')}`
  const step = (seq: number, m: string, c: string): AppEvent[] => [e(seq, { type: 'answer.step', messageId: m, text: '', thinking: '', calls: [{ callId: c, tool: 'github', input: '{}' }], stats: {} }), e(seq + 1, { type: 'tool.done', callId: c, ok: true, output: list })]
  const all = [e(1, { type: 'message.user', messageId: 'u1', text: 'Which?', from: 'window' }), ...step(2, 'a1', 'c1'), e(4, { type: 'message.user', messageId: 'u2', text: 'And now?', from: 'window' }), ...step(5, 'a2', 'c2')]
  const out = pieces(all, 'a2', new Map([['c1', 0], ['c2', 800]])).filter((x) => x.callId)
  expect(out.map((x) => !!x.now)).toEqual([false, true]); expect(out[0]!.turn.content).toBe(GONE); for (let i = 0; i < 40; i++) expect(out[1]!.turn.content).toContain(`thing-${i}`)
})
