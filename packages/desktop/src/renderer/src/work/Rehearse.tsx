import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { create } from 'zustand'
import type { Rehearsal, RehearsalPoint } from '@app/shared'
import { client } from '../lib/client.ts'
import { wrong } from '../lib/format.ts'
import { listOf } from '../lib/groups.ts'
import { inPieces } from '../lib/pieces.ts'
import { attempt, notify, ways } from '../lib/store.ts'
import { Button } from '../ui/basics.tsx'
import { Icon } from '../ui/Icons.tsx'
import { Ring } from '../ui/Ring.tsx'
import { Slide } from '../ui/Slide.tsx'
import { record, type Recorder } from '../voice/recorder.ts'
import { Ribbon } from '../voice/Ribbon.tsx'
import { refreshVoice, useVoice } from '../voice/state.ts'
import { VoiceModelRow } from '../voice/VoiceSettings.tsx'
import './follow.css'
import './rehearse.css'

interface Slides { ref: string; name: string }
/** One talk at a time, over everything, like the live talk. */
const useStage = create<{ open: boolean; sessionId?: string | undefined; offers: Slides[]; one: Rehearsal | null }>(() => ({ open: false, offers: [], one: null }))
let listens = false
export function openRehearsal(sessionId?: string, offers: Slides[] = [], one: Rehearsal | null = null): void {
  if (!listens) { listens = true; client.on('rehearse', (r) => { if (useStage.getState().one?.id === r.id) useStage.setState({ one: r }) }) }
  void refreshVoice(); useStage.setState({ open: true, sessionId, offers, one })
}
const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const LONGEST = 30
/** The slide is enough. The line in it helps nobody who speaks. */
const place = (where: string): string => where.replace(/, line \d+$/, '')

export function RehearseStage(): ReactNode {
  const open = useStage((s) => s.open)
  return <AnimatePresence>{open && <Stage key="stage" />}</AnimatePresence>
}
function Stage(): ReactNode {
  const one = useStage((s) => s.one), close = (): void => { const r = useStage.getState().one; if (r && r.state !== 'done') void client.ask('rehearse.stop', { id: r.id }).catch(() => {}); useStage.setState({ open: false }) }
  useEffect(() => ways.over(close), [])
  // Whatever had the focus before gets it back.
  useEffect(() => { const was = document.activeElement as HTMLElement | null; return () => was?.focus() }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() } else if (e.key === 'Tab') {
      e.stopPropagation()
      // Tab goes round inside, what lies behind is not reached.
      const box = document.querySelector('.rehearse'), all = [...box?.querySelectorAll<HTMLElement>('button:not(:disabled), input, textarea, [tabindex="0"]') ?? []], at = all.indexOf(document.activeElement as HTMLElement), next = e.shiftKey ? at - 1 : at + 1
      if (all.length && (at < 0 || next < 0 || next >= all.length)) { e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0]!.focus() }
    } }
    addEventListener('keydown', key, true)
    return () => removeEventListener('keydown', key, true)
  }, [])
  return (
    <motion.section className="rehearse" role="dialog" aria-modal="true" aria-label="Rehearse a talk" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.22 }}>
      {!one ? <Begin onClose={close} /> : one.state === 'done' ? <Result r={one} onClose={close} /> : one.state === 'reads' || one.state === 'looks' ? <Waits r={one} onClose={close} /> : <Speak key={one.id} r={one} onClose={close} />}
    </motion.section>
  )
}

function Begin({ onClose }: { onClose: () => void }): ReactNode {
  const { sessionId, offers } = useStage(), [files, setFiles] = useState(offers), [text, setText] = useState(''), [minutes, setMinutes] = useState(10), [busy, setBusy] = useState(false), [past, setPast] = useState<Rehearsal[]>([])
  const voice = useVoice((s) => s.status), model = voice?.models.find((m) => m.id === voice.settings.model), ready = model?.state === 'ready'
  useEffect(() => { void client.ask('rehearse.list').then((all) => setPast(all.filter((r) => r.end).slice(0, 3)), () => {}) }, [])
  const pick = async (): Promise<void> => { const p = await window.bridge.pick('document'); if (p) setFiles([{ ref: p, name: p.split(/[\\/]/).at(-1)! }]) }
  const begin = (): void => { setBusy(true); void attempt(async () => useStage.setState({ one: await client.ask('rehearse.begin', { minutes, ...(files.length ? { files: files.map((f) => f.ref) } : { text: text.trim() }), ...(sessionId ? { sessionId } : {}) }) })).then(() => setBusy(false)) }
  return (
    <form className="rehearse-begin" onSubmit={(e) => { e.preventDefault(); begin() }}>
      <h1>Rehearse a talk</h1>
      <p className="soft">Say it once out loud, as if they were sitting here. Then you see what you left out, how long it took and what they could ask you.</p>
      {files.length ? <div className="rehearse-files">{files.map((f) => <p key={f.ref}><b>{f.name}</b><button type="button" className="link alone" onClick={() => setFiles(files.filter((x) => x !== f))}>Leave out</button></p>)}</div>
        : <><Button onClick={() => void attempt(pick)}>Choose your slides</Button><label><span>Or write down what you want to say</span><textarea className="field" rows={5} maxLength={60_000} value={text} onChange={(e) => setText(e.target.value)} /></label></>}
      <Slide name="How long you have" value={minutes} min={1} max={LONGEST} step={1} say={minutes === 1 ? '1 minute' : `${minutes} minutes`} onChange={setMinutes} />
      {model && !ready && <div><p className="soft">To hear you, the app needs this once:</p><VoiceModelRow model={model} chosen plain name={`${model.name}, to understand you`} /></div>}
      <div className="rehearse-foot"><Button type="submit" look="main" disabled={busy || !ready || (!files.length && !text.trim())}>Get ready</Button><Button look="quiet" onClick={onClose}>Close</Button></div>
      {past.length > 0 && <div className="rehearse-past"><h2>Earlier</h2>{past.map((r) => <button key={r.id} type="button" onClick={() => useStage.setState({ one: r })}><b>{r.title}</b><small>{r.end!.missing.length ? `${r.end!.missing.length} left out` : 'Nothing left out'}, {clock(r.end!.seconds)}</small></button>)}</div>}
    </form>
  )
}

function Waits({ r, onClose }: { r: Rehearsal; onClose: () => void }): ReactNode {
  const looked = r.points.filter((p) => p.state !== 'open').length, reads = r.state === 'reads'
  return (
    <div className="rehearse-mid" role="status">
      <Ring size={64} {...(reads || !r.points.length ? {} : { part: looked / r.points.length })} />
      <h1>{reads ? 'Reading what you want to say' : 'Listening to it again'}</h1>
      <p className="soft">{reads ? (r.points.length ? `${r.points.length} ${r.points.length === 1 ? 'point' : 'points'} so far` : 'This takes a moment.') : 'Your words are held against your points.'}</p>
      <Button look="quiet" onClick={onClose}>Stop</Button>
    </div>
  )
}

/** Nothing but the time and the voice. The points stay hidden until somebody asks for them, as in the real talk. */
function Speak({ r, onClose }: { r: Rehearsal; onClose: () => void }): ReactNode {
  const [on, setOn] = useState<'no' | 'waits' | 'yes' | 'writes'>('no'), [seconds, setSeconds] = useState(0), [help, setHelp] = useState(false), loud = useRef(0), now = useRef<{ id: string; recorder: Recorder; from: number } | null>(null), gone = useRef(false)
  const all = (r.minutes ?? 10) * 60, left = all - seconds
  const drop = (): void => { const it = now.current; if (!it) return; now.current = null; it.recorder.drop(); void client.ask('voice.stop', { id: it.id }).catch(() => {}) }
  useEffect(() => { gone.current = false; return () => { gone.current = true; drop() } }, [])
  const start = async (): Promise<void> => {
    setOn('waits'); const id = crypto.randomUUID()
    try {
      if (useVoice.getState().taken) throw new Error('The microphone is in use in the app right now.')
      await client.ask('voice.start', { id })
      const recorder = await record(useVoice.getState().status?.settings.microphone ?? null, (sound, l) => { loud.current = Math.min(1, l * 9); client.ask('voice.sound', { id, sound }).catch(() => {}) }, () => void end())
      now.current = { id, recorder, from: performance.now() }
      if (gone.current) return drop()
      setSeconds(0); setOn('yes')
    } catch (e) { void client.ask('voice.stop', { id }).catch(() => {}); notify(wrong(e)); setOn('no') }
  }
  const end = async (): Promise<void> => {
    const it = now.current
    if (!it) return
    now.current = null; setOn('writes'); const long = Math.round((performance.now() - it.from) / 1_000)
    try {
      await it.recorder.end()
      const { text } = await client.ask('voice.finish', { id: it.id })
      if (!text.trim()) throw new Error('No words were heard. Look at the microphone under Voice in the settings.')
      for (const piece of inPieces(text)) await client.ask('rehearse.said', { id: r.id, text: piece, seconds: long }); const next = await client.ask('rehearse.end', { id: r.id })
      if (useStage.getState().one?.id === r.id && useStage.getState().one?.state !== 'done') useStage.setState({ one: next })
    } catch (e) { void client.ask('voice.stop', { id: it.id }).catch(() => {}); notify(wrong(e)); setOn('no') }
  }
  useEffect(() => { if (on !== 'yes') return; const t = setInterval(() => { const it = now.current; if (!it) return; const s = (performance.now() - it.from) / 1_000; setSeconds(s); if (s > LONGEST * 60 - 5) void end() }, 250); return () => clearInterval(t) }, [on])
  return (
    <div className="rehearse-mid">
      <h1 className="rehearse-title">{r.title}</h1>
      <p className={`rehearse-clock ${left < 0 ? 'over' : ''}`} role="timer">{clock(seconds)}</p>
      <p className="soft">{on === 'writes' ? 'Writing down what you said' : left < 0 ? `${clock(-left)} over your time` : on === 'yes' ? `${clock(left)} left` : `You have ${r.minutes === 1 ? '1 minute' : `${r.minutes ?? 10} minutes`}, and ${r.points.length} ${r.points.length === 1 ? 'point' : 'points'} to make`}</p>
      <div className="rehearse-voice">{on === 'yes' ? <Ribbon loud={loud} /> : on === 'writes' || on === 'waits' ? <Ring size={30} /> : null}</div>
      <div className="rehearse-foot">{on === 'yes' ? <Button look="main" onClick={() => void end()}>I’m done</Button> : <Button look="main" disabled={on !== 'no'} onClick={() => void start()}>Start speaking</Button>}<Button look="quiet" onClick={() => setHelp(!help)}>{help ? 'Hide my points' : 'Show my points'}</Button><Button look="quiet" onClick={onClose}>Close</Button></div>
      {r.problem && <p className="soft">{r.problem}</p>}
      {help && <ul className="rehearse-points">{r.points.map((p) => <li key={p.id}><small>{place(p.where)}</small>{p.text}</li>)}</ul>}
    </div>
  )
}

const pace = (n: number): string => (n < 105 ? 'slow' : n <= 165 ? 'easy to follow' : 'fast')
function Point({ p }: { p: RehearsalPoint }): ReactNode {
  return <li className={`follow-point ${p.state === 'open' ? 'missing' : p.state === 'said' ? 'there' : 'unsure'}`}><div className="point-head"><i aria-hidden="true">{p.state === 'said' ? <Icon name="done" /> : p.state === 'unsure' ? '?' : ''}</i><span><b dir="auto">{p.text}</b><small>{place(p.where)}{p.at ? `, said in minute ${p.at}` : ''}</small></span></div></li>
}
function Result({ r, onClose }: { r: Rehearsal; onClose: () => void }): ReactNode {
  const e = r.end!, [all, setAll] = useState(false), out = r.points.filter((p) => p.state === 'open'), unsure = r.points.filter((p) => p.state === 'unsure'), said = r.points.filter((p) => p.state === 'said'), over = r.minutes ? e.seconds - r.minutes * 60 : 0, slow = [...e.slides].sort((a, b) => b.seconds - a.seconds)[0]
  const again = (): void => void attempt(async () => useStage.setState({ one: await client.ask('rehearse.again', { id: r.id }) }))
  return (
    <div className="rehearse-result">
      <p className="soft">{r.title}</p>
      <h1>{out.length ? `You left out ${out.length === 1 ? 'one point' : `${out.length} points`}` : unsure.length ? 'Nothing is missing for certain' : r.points.length ? 'You said everything' : 'You held your talk'}</h1>
      <p className="rehearse-facts">It took {clock(e.seconds)}{r.minutes ? (Math.abs(over) < 15 ? ', just as planned' : over > 0 ? `, ${clock(over)} too long` : `, ${clock(-over)} less than you have`) : ''}. You spoke {e.perMinute} words a minute, which is {pace(e.perMinute)}.{e.fillers.length > 0 && <> You often said {listOf(e.fillers.slice(0, 3).map((f) => `“${f.word}” (${f.count})`))}.</>}{slow && e.slides.length > 2 && <> {place(slow.where)} took longest, {clock(slow.seconds)}.</>}{r.before && <> Last time {r.before.missing === 0 ? 'nothing was' : r.before.missing === 1 ? 'one point was' : `${r.before.missing} points were`} missing, and it took {clock(r.before.seconds)}.</>}</p>
      {r.problem && <p role="alert">{r.problem}</p>}
      {out.length + unsure.length > 0 && <ul className="follow-points">{[...out, ...unsure].map((p) => <Point key={p.id} p={p} />)}</ul>}
      {said.length > 0 && (all ? <ul className="follow-points">{said.map((p) => <Point key={p.id} p={p} />)}</ul> : <button type="button" className="link" onClick={() => setAll(true)}>Show what you said, {said.length} {said.length === 1 ? 'point' : 'points'}</button>)}
      {e.order.length > 0 && <p className="soft">In another order than on your slides: {listOf(e.order.map((x) => `“${x}”`))}.</p>}
      {e.questions.length > 0 && <><h2>What they could ask</h2><ul className="rehearse-asks">{e.questions.map((q) => <li key={q}>{q}</li>)}</ul></>}
      <div className="rehearse-foot"><Button look="main" onClick={again}>Once more</Button><Button look="quiet" onClick={onClose}>Close</Button></div>
    </div>
  )
}
