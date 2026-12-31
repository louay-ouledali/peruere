/**
 * A picture asked for in the message box. The words and the pictures stand in the chat like a question and its answer,
 * and no model for words has to say anything: the step looks like the one the AI takes when it draws.
 */
import { randomUUID } from 'node:crypto'
import type { AnswerStats, DrawWish } from '@app/shared'
import type { EventLog } from '../sessions/log.ts'
import type { Chat } from '../sessions/chat.ts'
import type { Draw } from './draw.ts'

const NOTHING: AnswerStats = { readTokens: 0, cachedTokens: 0, writtenTokens: 0, readPerSecond: 0, writePerSecond: 0, seconds: 0 }

export function sayPictures(o: { chat: Chat; log: EventLog; draw: Draw }, sessionId: string, wish: DrawWish, count: number): void {
  const callId = randomUUID(), words = wish.text.split(/\s+/).slice(0, 4).join(' ').slice(0, 60)
  const input = { pictures: Array.from({ length: count }, () => ({ title: words, shows: wish.text })) }, line = count === 1 ? `Draw ${words}` : `Draw ${count} pictures`
  let answer = ''
  o.chat.lead(sessionId, { text: wish.text, from: 'window', first: (messageId) => ({ type: 'answer.step', messageId: (answer = messageId), text: '', thinking: '', calls: [{ callId, tool: 'make_pictures', input: JSON.stringify(input) }], stats: NOTHING }) }, async (messageId, signal) => {
    o.log.append(sessionId, { type: 'tool.asked', callId, messageId: answer, tool: 'make_pictures', input, risk: 'read', summary: line })
    const began = Date.now()
    let got: Awaited<ReturnType<Draw['said']>>
    try { got = await o.draw.said(wish, count, sessionId, signal) } catch (e) {
      const why = signal.aborted ? 'Stopped before a picture was made.' : (e as Error).message
      return [{ type: 'tool.done', callId, ok: false, output: why }, signal.aborted ? { type: 'answer.stopped', messageId, text: '', thinking: '' } : { type: 'answer.failed', messageId, text: '', error: why }]
    }
    const output = [got.files.length ? `Made ${got.files.map((f) => f.name).join(', ')} and showed it to the user.` : 'No picture was made.', got.stopped ? 'The user stopped it.' : '', got.problem ?? ''].filter(Boolean).join(' ')
    const done = { type: 'tool.done' as const, callId, ok: got.files.length > 0, output, ...(got.files.length ? { files: got.files } : {}) }
    if (got.stopped) return [done, { type: 'answer.stopped', messageId, text: '', thinking: '' }]
    if (!got.files.length) return [done, { type: 'answer.failed', messageId, text: '', error: got.problem ?? 'No picture was made.' }]
    return [done, { type: 'answer.done', messageId, text: '', thinking: '', stats: { ...NOTHING, seconds: (Date.now() - began) / 1_000, ...(got.model ? { by: [got.model] } : {}) } }]
  })
}
