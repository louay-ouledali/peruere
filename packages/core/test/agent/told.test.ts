import { nextTime } from '@app/shared'
import { describe, expect, it } from 'vitest'
import { claimed, unproven } from '../../src/agent/deeds.ts'
import { Repeats } from '../../src/agent/repeats.ts'
import { readWhen, soon } from '../../src/schedule/tools.ts'
import { pieces } from '../../src/sessions/context.ts'

describe('a time from now', () => {
  const now = new Date(2026, 11, 30, 15, 0, 0)
  it('is read where a time was asked for', () => {
    expect([soon('in 10 minutes'), soon('in an hour'), soon('dans 2 heures'), soon('in einer Stunde'), soon('45 min'), soon('08:00'), soon('tomorrow'), soon('90 seconds'), soon('in 30 Sekunden')]).toEqual([10, 60, 120, 60, 45, null, null, 1.5, 0.5])
    expect(readWhen({ title: 'x', task: 'x', repeat: 'once', times: ['in 1 hour'] }, now)).toEqual({ kind: 'once', day: '2026-12-30', time: '16:00' })
    expect(readWhen({ title: 'x', task: 'x', in_minutes: 10 }, now)).toEqual({ kind: 'once', day: '2026-12-30', time: '15:10' })
  })
  it('is exact to the second for a timer, and never early', () => {
    const at = (m: number, second: number, ms = 0) => readWhen({ title: 'x', task: 'x', in_minutes: m }, new Date(2026, 11, 30, 15, 0, second, ms))
    expect(at(4, 40)).toEqual({ kind: 'once', day: '2026-12-30', time: '15:04', second: 40 })
    expect(at(4, 40, 300)).toMatchObject({ second: 41 })
    expect(at(4, 59, 300)).toEqual({ kind: 'once', day: '2026-12-30', time: '15:05' })
    expect(nextTime(at(4, 40), new Date(2026, 11, 30, 15, 0, 40))).toEqual(new Date(2026, 11, 30, 15, 4, 40))
    expect(nextTime(at(4, 40), new Date(2026, 11, 30, 15, 4, 40))).toBeNull()
  })
  it('lands on the minute when it is far off', () => {
    expect(readWhen({ title: 'x', task: 'x', in_minutes: 992 }, new Date(2026, 11, 30, 15, 28, 40))).toEqual({ kind: 'once', day: '2026-12-31', time: '08:00' })
  })
  it('takes a day and a time written in one', () => {
    expect(readWhen({ title: 'x', task: 'x', repeat: 'once', times: ['2026-12-31 08:00:00'] }, now)).toEqual({ kind: 'once', day: '2026-12-31', time: '08:00' })
  })
})

describe('words about something kept in mind, with no call behind them', () => {
  const CAUGHT = [
    'C\'est noté, j\'ai mémorisé que vous habitez à Strasbourg.', 'J\'ai bien retenu que ta sœur s\'appelle Ines.', 'J\'ai noté.', 'Je m\'en souviendrai.', 'J\'ai enregistré votre allergie… enfin, j\'ai enregistré cela.',
    'Je vous rappellerai à 15 heures.', 'Ich habe mir gemerkt, dass du in Colmar wohnst.', 'Das habe ich mir notiert.', 'Ich merke mir das.', 'Ich werde dich um 15 Uhr erinnern.',
    "I'll remember that.", "I'll keep that in mind.", "I've noted that you live in Colmar.", "I've saved that to my memory.", "I'll remind you at 3.",
  ]
  const NOT = [
    'J\'ai noté que le fichier est vide.', 'J\'ai remarqué une erreur.', 'Je n\'ai pas mémorisé cette information.', 'Voulez-vous que je m\'en souvienne ?', 'Si tu veux, je te rappellerai demain.',
    'Ich habe den Text notiert gefunden.', 'Ich habe mir das nicht gemerkt.', 'Soll ich mir das merken?', 'Ich habe bemerkt, dass etwas fehlt.', 'Wenn du willst, erinnere ich dich.',
    'I noted three errors in the file.', "I've noted a few things below.", 'I remember you said that.', 'Should I keep that in mind?', 'If you like, I will remind you tomorrow.', "I won't remember that.",
  ]
  it('are caught', () => { expect(CAUGHT.filter((s) => !claimed(s).includes('memo'))).toEqual([]) })
  it('are left alone', () => { expect(NOT.filter((s) => claimed(s).includes('memo'))).toEqual([]) })
  it('send the model back only when nothing keeps or reminds', () => {
    expect(unproven("I'll remember that.", ['remember'], [])).toContain('keep something in mind')
    expect(unproven("I'll remember that.", ['remember'], [{ tool: 'remember', risk: 'read', state: 'done' }])).toBeNull()
    expect(unproven("I'll remember that.", [], [])).toBeNull()
  })
})

describe('the time beside a message', () => {
  const said = (text: string): string => JSON.stringify(pieces([{ type: 'message.user', messageId: 'm', text, at: new Date(2026, 11, 30, 15, 4).toISOString() } as never], '', {} as never))
  it('stands only where the message speaks of one', () => {
    expect(said('Remind me in ten minutes.')).toContain('(It is 15:04.)')
    expect(said('Erinnere mich um 15 Uhr.')).toContain('(It is 15:04.)')
    expect(said('Open the store.')).not.toContain('(It is ')
  })
})

describe('the same tool round and round', () => {
  const go = (tool: string, output: (n: number) => string, n: number): boolean => {
    const r = new Repeats()
    for (let i = 0; i < n; i++) r.ran(tool, JSON.stringify({ question: `again ${i}` }), true, output(i), false)
    return r.stuck
  }
  it('ends when nothing new comes of it, however the input changes', () => {
    expect(go('search', (i) => `Nothing found for again ${i}.`, 5)).toBe(true)
    expect(go('search', (i) => `Nothing found for again ${i}.`, 4)).toBe(false)
    expect(go('ask_user', () => 'The user did not answer.', 5)).toBe(true)
  })
  it('goes on while each brings something', () => {
    expect(go('search', (i) => `Page number ${i} about it`, 12)).toBe(false)
    expect(go('read_page', (i) => `Words of part ${i}`, 12)).toBe(false)
    expect(go('write_file', () => 'Saved.', 12)).toBe(false)
  })
})
