import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Research, WebFound } from '@app/shared'
import { needsOwner } from '../../src/phone/allowed.ts'
import { schemas } from '../../src/server/schemas.ts'
import { EventLog } from '../../src/sessions/log.ts'
import { Sessions } from '../../src/sessions/sessions.ts'

let folder: string, log: EventLog
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'web-')); log = new EventLog(join(folder, 'app.db')) })
afterEach(() => { log.close(); rmSync(folder, { recursive: true, force: true }) })

const stats = { readTokens: 1, cachedTokens: 0, writtenTokens: 1, readPerSecond: 1, writePerSecond: 1, seconds: 1 }
const found: WebFound = { sources: [{ n: 1, title: 'Soup', address: 'https://example.org/soup', site: 'example.org' }], cards: [{ kind: 'links', links: [1] }] }
const run = (state: Research['state']): Research => ({ task: 'Tea', size: 'quick', state, phase: 'read', questions: [], pagesRead: 2, sourcesUsed: 1, wishes: [], secondsLeft: null })

describe('the web in the log', () => {
  it('keeps sources and cards at the call, also after a restart', () => {
    const { id } = new Sessions(log).create({ kind: 'chat', modelId: 'm' })
    log.append(id, { type: 'answer.started', messageId: 'a', modelId: 'm', effort: 'low' })
    log.append(id, { type: 'answer.step', messageId: 'a', text: '', thinking: '', calls: [{ callId: 'c', tool: 'search_web', input: '{}' }], stats })
    log.append(id, { type: 'tool.asked', callId: 'c', messageId: 'a', tool: 'search_web', input: {}, risk: 'read', summary: 'Search' })
    log.append(id, { type: 'tool.done', callId: 'c', ok: true, output: '[1] Soup', web: found })
    log.append(id, { type: 'answer.done', messageId: 'a', text: 'Soup [1]', thinking: '', stats: { ...stats, webAsked: ['Exa'] } })
    const m = new Sessions(log).messages(id)[0]!
    expect(m.steps![0]!.calls[0]!.web).toEqual(found)
    expect(m.stats!.webAsked).toEqual(['Exa'])
  })
  it('is on in every chat until it is turned off', () => {
    const sessions = new Sessions(log), { id, web } = sessions.create({ kind: 'chat' })
    expect(web).toBe(true)
    sessions.update(id, { web: false })
    expect(new Sessions(log).get(id).web).toBe(false)
  })
})

describe('a research in the log', () => {
  it('waits for the user, pauses, goes on and ends with a report', () => {
    const sessions = new Sessions(log), { id } = sessions.create({ kind: 'chat', modelId: 'm' })
    const now = (): [string, string] => [sessions.get(id).state, sessions.messages(id).at(-1)!.state]
    log.append(id, { type: 'answer.started', messageId: 'a', modelId: 'm', effort: 'low' })
    log.append(id, { type: 'research.changed', messageId: 'a', research: run('needs-you') })
    expect(now()).toEqual(['needs-you', 'streaming'])
    log.append(id, { type: 'research.changed', messageId: 'a', research: run('paused') })
    log.append(id, { type: 'answer.stopped', messageId: 'a', text: '', thinking: '' })
    expect(now()).toEqual(['idle', 'stopped'])
    log.append(id, { type: 'research.changed', messageId: 'a', research: run('working') })
    expect(now()).toEqual(['answering', 'streaming'])
    log.append(id, { type: 'research.changed', messageId: 'a', research: run('done') })
    log.append(id, { type: 'answer.done', messageId: 'a', text: 'Report [1]', thinking: '', stats, web: found })
    expect(now()).toEqual(['idle', 'done'])
    expect(sessions.messages(id)[0]).toMatchObject({ web: found, research: { state: 'done' } })
  })
  it('is over after a crash, and can go on', () => {
    const { id } = new Sessions(log).create({ kind: 'chat', modelId: 'm' })
    log.append(id, { type: 'answer.started', messageId: 'a', modelId: 'm', effort: 'low' })
    log.append(id, { type: 'research.changed', messageId: 'a', research: run('needs-you') })
    expect(new Sessions(log).get(id).state).toBe('idle')
  })
})

describe('what may be asked', () => {
  it('takes only pieces of the map that exist', () => {
    expect(schemas['web.tile'].safeParse({ z: 1, x: 1, y: 1 }).success).toBe(true)
    expect(schemas['web.tile'].safeParse({ z: 1, x: 2, y: 0 }).success).toBe(false)
  })
  it('lets a phone look and research, but not touch keys', () => {
    expect(needsOwner('research.start', {})).toBe(false)
    expect(needsOwner('web.picture', {})).toBe(false)
    expect(needsOwner('web.set', {})).toBe(true)
    expect(needsOwner('web.try', {})).toBe(true)
    expect(needsOwner('web.empty', {})).toBe(true)
  })
})
