import { useEffect, type ReactNode } from 'react'
import { create } from 'zustand'
import type { Listening, Message, Session } from '@app/shared'
import { client } from '../lib/client.ts'
import { content } from '../lib/files.ts'
import { attempt, go, useApp } from '../lib/store.ts'
import { IconButton } from '../ui/Icons.tsx'
import { Ring } from '../ui/Ring.tsx'
import { Slide } from '../ui/Slide.tsx'
import './listen.css'

/** Answers that were made into a talk between two voices, by chat. */
const useAll = create<Record<string, Listening[]>>(() => ({}))
const put = (x: Listening): void => useAll.setState((all) => ({ [x.sessionId]: [...(all[x.sessionId] ?? []).filter((o) => o.messageId !== x.messageId), x] }))
let listens = false
function useListening(sessionId: string, messageId: string): Listening | undefined {
  const connected = useApp((s) => s.connected)
  useEffect(() => {
    if (!connected) return
    if (!listens) { listens = true; client.on('listen', put) }
    if (!useAll.getState()[sessionId]) void client.ask('listen.list', { sessionId }).then((x) => useAll.setState((all) => ({ [sessionId]: [...x, ...(all[sessionId] ?? []).filter((o) => !x.some((n) => n.messageId === o.messageId))] })), () => {})
  }, [sessionId, connected])
  return useAll((s) => s[sessionId]?.find((x) => x.messageId === messageId))
}
export const listenTo = (sessionId: string, messageId: string): void => void attempt(async () => put(await client.ask('listen.make', { sessionId, messageId })))
/** Shorter ones are read aloud faster than two people can talk about them. */
export const worthListening = (m: Message): boolean => m.role === 'assistant' && m.state === 'done' && m.text.length > 900

/** Only one plays at a time, and it goes on while somebody reads elsewhere in the chat. */
const usePlay = create<{ id: string | null; on: boolean; at: number; seconds: number }>(() => ({ id: null, on: false, at: 0, seconds: 0 }))
let context: AudioContext | null = null, buffer: AudioBuffer | null = null, source: AudioBufferSourceNode | null = null, began = 0, clock: ReturnType<typeof setInterval> | undefined
function hush(): void { clearInterval(clock); if (source) { source.onended = null; source.stop(); source = null } usePlay.setState({ on: false }) }
function playFrom(at: number): void {
  hush()
  source = context!.createBufferSource(); source.buffer = buffer; source.connect(context!.destination); source.start(0, at); began = context!.currentTime - at
  source.onended = () => { hush(); usePlay.setState({ at: 0 }) }
  clock = setInterval(() => usePlay.setState({ at: Math.min(buffer!.duration, context!.currentTime - began) }), 200)
  usePlay.setState({ on: true, at })
}
async function press(fileId: string): Promise<void> {
  const p = usePlay.getState()
  if (p.id === fileId && buffer) { if (p.on) hush(); else playFrom(p.at); return }
  hush(); context ??= new AudioContext()
  const bytes = await content(fileId); buffer = await context.decodeAudioData(bytes.buffer)
  usePlay.setState({ id: fileId, at: 0, seconds: buffer.duration }); playFrom(0)
}
const clockWords = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** Below the answer: how far it is, then the talk itself with the line that is spoken now. */
export function ListenLine({ session, m }: { session: Session; m: Message }): ReactNode {
  const x = useListening(session.id, m.id), p = usePlay()
  if (!x || x.state === 'stopped') return null
  if (x.state === 'writing' || x.state === 'speaking') return <p className="listen-wait" role="status"><Ring size={22} {...(x.state === 'speaking' ? { part: x.part } : {})} /><span>{x.state === 'writing' ? 'Writing what the two say' : 'Giving the two their voices'}</span><button type="button" className="link alone" onClick={() => void attempt(() => client.ask('listen.stop', { sessionId: session.id, messageId: m.id }))}>Stop</button></p>
  if (x.state === 'failed' || !x.file) return <div className="listen-wait"><span>{x.problem ?? 'It did not work.'}</span><button type="button" className="link alone" onClick={() => listenTo(session.id, m.id)}>Try again</button>{/voice/i.test(x.problem ?? '') && <button type="button" className="link" onClick={() => go('voice')}>Open the voices</button>}</div>
  const mine = p.id === x.file.id, all = x.chapters ?? [], now = mine ? all.findLast((c) => c.at <= p.at + 0.05) ?? all[0] : all[0], last = all.at(-1), long = mine ? p.seconds : last ? last.at + last.text.length / 14 : 0
  return (
    <section className={`listen ${mine && p.on ? 'on' : ''}`} aria-label="As a talk of two">
      <IconButton icon={mine && p.on ? 'pause' : 'play'} look="main" tip={mine && p.on ? 'Pause' : 'Listen'} tipAt="above" onClick={() => void attempt(() => press(x.file!.id))} />
      <div><Slide name={now?.who ?? 'Ada and Noah'} value={mine ? p.at : 0} min={0} max={Math.max(1, long)} step={1} say={mine ? `${clockWords(p.at)} of ${clockWords(long)}` : `About ${Math.max(1, Math.round(long / 60))} min`} onChange={(v) => { if (!mine) return void attempt(async () => { await press(x.file!.id); playFrom(v) }); if (p.on) playFrom(v); else usePlay.setState({ at: v }) }} />
        {now && <p dir="auto">{now.text}</p>}</div>
    </section>
  )
}
