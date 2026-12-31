import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type { TalkState } from '@app/shared'
import { bytes, wrong } from '../lib/format.ts'
import { attempt, notify, useApp, useBot, ways } from '../lib/store.ts'
import { client } from '../lib/client.ts'
import { Button } from '../ui/basics.tsx'
import { IconButton } from '../ui/Icons.tsx'
import { VoiceModelRow } from '../voice/VoiceSettings.tsx'
import { refreshVoice, useVoice } from '../voice/state.ts'
import { Strings } from './Strings.tsx'
import { endTalk, hush, loud, muteTalk, refreshTalk, showTalk, startTalk, useTalk, type Live } from './state.ts'
import { TalkVoiceRow } from './TalkSettings.tsx'
import './talk.css'

const WORDS: Record<TalkState, string> = { waking: 'Getting ready', listening: 'Listening', hearing: 'Listening', thinking: 'Thinking', speaking: 'Speaking', muted: 'Your microphone is off' }

function useNow(): { state: TalkState; line: string; asks: boolean } | null {
  const live = useTalk((s) => s.live), now = useTalk((s) => s.status?.now), asks = useApp((s) => s.sessions.some((x) => x.id === live?.sessionId && x.state === 'needs-you'))
  if (!live) return null
  const state = now?.id === live.id ? now.state : 'waking'
  return { state, line: asks ? 'A question waits in the chat' : WORDS[state], asks }
}
/** As large as the window allows, so the words below always have their place. */
function useSize(): number {
  const measure = (): number => Math.round(Math.max(190, Math.min(440, innerHeight - 380, innerWidth - 48)))
  const [size, setSize] = useState(measure)
  useLayoutEffect(() => { const on = (): void => setSize(measure()); addEventListener('resize', on); return () => removeEventListener('resize', on) }, [])
  return size
}

/** The talk, over everything. Whoever wants to read along goes back to the chat, and the talk goes on in a line at the top. */
export function Talk(): ReactNode {
  const live = useTalk((s) => s.live), big = useTalk((s) => s.big), now = useNow()
  return <AnimatePresence>{live && now && (big ? <Stage key="stage" now={now} /> : <Line key="line" now={now} />)}</AnimatePresence>
}
type Now = NonNullable<ReturnType<typeof useNow>>
const toChat = (): void => { const id = useTalk.getState().live?.sessionId; showTalk(false); if (id) void attempt(() => ways.open(id)) }

function Stage({ now }: { now: Now }): ReactNode {
  // It is still drawn for a moment while it fades away, and then there is no talk any more.
  const last = useRef<Live>(null), size = useSize(), live = (last.current = useTalk((s) => s.live) ?? last.current)!, bot = useBot(useApp((s) => s.sessions.find((x) => x.id === live?.sessionId)?.botId))
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); toChat() }
      if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); hush() }
      // Nothing behind the talk may react.
      if (e.key === 'Tab') e.stopPropagation()
    }
    addEventListener('keydown', key, true)
    return () => removeEventListener('keydown', key, true)
  }, [])
  useEffect(() => ways.over(() => showTalk(false)), [])
  const speaks = now.state === 'speaking'
  return (
    <motion.section className="talk" role="dialog" aria-modal="true" aria-label="Talk" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.28 }}>
      <motion.div initial={{ scale: 0.86 }} animate={{ scale: 1 }} exit={{ scale: 0.92 }} transition={{ duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }}><Strings size={size} state={now.state} loud={loud} /></motion.div>
      <p className="talk-state" role="status">{now.line}</p>
      <div className="talk-words" aria-live="off">
        {live.heard && <p className="talk-heard">{live.heard}</p>}
        <AnimatePresence mode="wait" initial={false}>{live.says && <motion.p key={live.says} className="talk-says" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>{live.says}</motion.p>}</AnimatePresence>
        {!live.heard && !live.says && now.state === 'listening' && <p className="talk-heard">{bot ? `You are talking with ${bot.name}. ` : ''}Say something. You can cut in at any time.</p>}
      </div>
      <div className="talk-foot">
        <Button look="quiet" onClick={toChat}>Show the chat</Button>
        <IconButton icon={live.muted ? 'micOff' : 'mic'} tip={live.muted ? 'Turn the microphone on' : 'Turn the microphone off'} tipAt="above" aria-pressed={live.muted} onClick={muteTalk} />
        <IconButton icon="stop" tip="Stop speaking" tipAt="above" disabled={!speaks && now.state !== 'thinking'} onClick={hush} />
        <Button look="main" onClick={endTalk}>End</Button>
      </div>
    </motion.section>
  )
}
function Line({ now }: { now: Now }): ReactNode {
  const muted = useTalk((s) => s.live?.muted ?? false)
  return (
    <motion.div className="talk-line" role="region" aria-label="Talk" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.18 }}>
      <button type="button" className="talk-open" onClick={() => showTalk(true)} title="Back to the talk"><Strings size={30} state={now.state} loud={loud} /><span role="status">{now.line}</span></button>
      <IconButton icon={muted ? 'micOff' : 'mic'} look="small" tip={muted ? 'Turn the microphone on' : 'Turn the microphone off'} aria-pressed={muted} onClick={muteTalk} />
      <button type="button" className="link" onClick={endTalk}>End</button>
    </motion.div>
  )
}

/** The button next to the microphone. When something is still missing, a sheet offers it first. */
export function useTalkButton(session: () => Promise<string | undefined>): { button: ReactNode; sheet: ReactNode } {
  const status = useTalk((s) => s.status), live = useTalk((s) => s.live), speech = useVoice((s) => s.status)
  const [offer, setOffer] = useState(false), [busy, setBusy] = useState(false)
  useEffect(() => { void refreshTalk() }, [])
  const missing = status?.missing ?? []
  const start = async (): Promise<void> => {
    if (live) return showTalk(true)
    if (missing.length) { void refreshVoice(); return setOffer(!offer) }
    setOffer(false); setBusy(true)
    try { const id = await session(); if (id) await startTalk(id) } catch (e) { notify(wrong(e)) } finally { setBusy(false) }
  }
  const model = speech?.models.find((m) => m.id === speech.settings.model)
  const loads = [status?.voice, model].filter((m) => m && m.state !== 'ready'), idle = loads.filter((m) => m!.state === 'missing')
  const button = <IconButton icon="talk" tip="Talk" tipAt="above" disabled={!status || busy} onClick={() => void start()} />
  const sheet = (
    <AnimatePresence>
      {offer && status && (
        <motion.div className="sheet talk-offer" role="dialog" aria-label="Talk" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} transition={{ duration: 0.17 }}>
          <h3>{loads.length ? 'Talk instead of typing' : 'Everything is there'}</h3>
          <p>{loads.length ? 'You speak, and a voice answers in English. Both run on your computer. Only the words go to the model of this chat.' : 'Speak as you would to a person. You can cut in at any time.'}</p>
          {status.voice.state !== 'ready' && <TalkVoiceRow voice={status.voice} bare={idle.length > 1} />}
          {model && missing.includes('speech') && <VoiceModelRow model={model} chosen plain bare={idle.length > 1} name={`${model.name}, to understand you`} />}
          <div className="sheet-foot">
            <Button small look="quiet" onClick={() => setOffer(false)}>Close</Button>
            {!missing.length ? <Button small look="main" onClick={() => void start()}>Start talking</Button>
              : idle.length > 1 && <Button small look="main" onClick={() => void attempt(async () => { await client.ask('talk.download'); if (model) await client.ask('voice.download', { model: model.id }) })}>Download both, {bytes(idle.reduce((n, m) => n + m!.bytes, 0))}</Button>}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
  return { button, sheet }
}
