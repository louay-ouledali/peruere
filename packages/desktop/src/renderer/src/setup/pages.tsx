import { memo, useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { ACCENTS, ARTS, BRAND, GROUNDS, LIVING, lineOf, SETUP_PEOPLE, type Hardware, type Level, type SetupModel, type ArtId, type Theme } from '@app/shared'
import { client } from '../lib/client.ts'
import { bytes, wait as span } from '../lib/format.ts'
import { wear } from '../lib/look.ts'
import { attempt, saveSettings, useApp } from '../lib/store.ts'
import { samples } from '../talk/sound.ts'
import { useTalk } from '../talk/state.ts'
import { reason, record, type Recorder } from '../voice/recorder.ts'
import { useVoice } from '../voice/state.ts'
import { factsOf } from '../ui/Computer.tsx'
import { Art } from '../ui/Wall.tsx'
import { DRAWS, type DrawnIcon } from './icons.tsx'
import { Person } from './People.tsx'

const still = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches

export function Hello({ onBring }: { onBring: () => void }): ReactNode {
  return <>
    <h1>Hello. I'm {BRAND.name}.</h1>
    <p className="s-say">Your own AI, on your own computer. We talk, write, draw and get work done together, and what you tell me stays here.</p>
    <p className="s-more">It takes about two minutes, and you can change everything later.</p>
    <div className="s-try"><button type="button" className="s-round right" aria-label="Bring in what you saved" data-tip="Bring in what you saved" onClick={onBring}>{DRAWS.bring}</button><span>Moving from another computer? Bring your chats along.</span></div>
  </>
}

/** One of several, with an icon, a name and a sentence. */
function Choice({ icon, title, text, on, onClick, small = false }: { icon: DrawnIcon; title: string; text: string; on: boolean; onClick: () => void; small?: boolean }): ReactNode {
  return <button type="button" role="radio" aria-checked={on} className={`s-way ${small ? 'small' : ''}`} onClick={onClick}>{DRAWS[icon]}<span><b>{title}</b>{text}</span></button>
}

const LEVELS: { is: Level; icon: DrawnIcon; title: string; text: string }[] = [
  { is: 'vibe', icon: 'simple', title: 'Just the results', text: 'I choose the settings and use plain words.' },
  { is: 'between', icon: 'middle', title: 'The main choices', text: 'Each with a short explanation.' },
  { is: 'advanced', icon: 'all', title: 'Every switch', text: 'With the numbers behind it.' },
]
export function Name({ name, onName, level, onLevel }: { name: string; onName: (name: string) => void; level: Level; onLevel: (level: Level) => void }): ReactNode {
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => { const t = setTimeout(() => box.current?.focus(), 500); return () => clearTimeout(t) }, [])
  return <>
    <h1>What should I call you?</h1>
    <p className="s-say">Type your name and watch the fire. Only this computer knows it.</p>
    <input ref={box} className="s-name" value={name} maxLength={24} autoComplete="off" spellCheck={false} placeholder="Your name" aria-label="Your name" onChange={(e) => onName(e.target.value)} />
    <h2>How much should I show you?</h2>
    <div className="s-ways" role="radiogroup" aria-label="How much should I show you?">{LEVELS.map((l) => <Choice key={l.is} small icon={l.icon} title={l.title} text={l.text} on={l.is === level} onClick={() => onLevel(l.is)} />)}</div>
  </>
}

const FIRST_GROUNDS = ['black', 'midnight', 'wine', 'forest', 'graphite', 'marble', 'mist', 'linen'] as const
const FIRST_ACCENTS = ['crimson', 'ember', 'gold', 'laurel', 'verdigris', 'aegean', 'lapis', 'amethyst', 'rose', 'ash'] as const
const FIRST_ARTS: ArtId[] = ['none', ...(Object.keys(LIVING) as ArtId[])]
export function LookPage({ theme }: { theme: Theme }): ReactNode {
  /** The new look opens like a flame from where it was pressed. */
  const put = (e: MouseEvent<HTMLButtonElement>, change: Partial<Theme>): void => {
    const b = e.currentTarget.getBoundingClientRect(), root = document.documentElement, to = { ...theme, ...change }
    root.style.setProperty('--px', `${b.x + b.width / 2}px`); root.style.setProperty('--py', `${b.y + b.height / 2}px`)
    const keep = (): void => void saveSettings({ theme: to })
    if (still() || !document.startViewTransition) { keep(); return }
    document.startViewTransition(() => wear(to)).updateCallbackDone.then(keep, keep)
  }
  return <>
    <h1>Make it yours</h1>
    <p className="s-say">Press one, and everything changes with it. There are many more under Look.</p>
    <h2>Theme</h2>
    <div className="s-grounds" role="radiogroup" aria-label="Theme">{FIRST_GROUNDS.map((id) => { const g = GROUNDS[id]; return <button key={id} type="button" role="radio" aria-checked={theme.ground === id} style={{ '--g': g.ground, '--r': g.raise, '--t': g.text } as CSSProperties} onClick={(e) => put(e, { ground: id, day: null })}><i><b /></i>{g.name}</button> })}</div>
    <h2>Your colour</h2>
    <div className="s-accents" role="radiogroup" aria-label="Your colour">{FIRST_ACCENTS.map((id) => <button key={id} type="button" role="radio" aria-checked={theme.accent === id} aria-label={ACCENTS[id].name} data-tip={ACCENTS[id].name} style={{ '--c': ACCENTS[id].line } as CSSProperties} onClick={(e) => put(e, { accent: id })}>{DRAWS.tick}</button>)}</div>
    <h2>Background</h2>
    <div className="s-arts" role="radiogroup" aria-label="Background">{FIRST_ARTS.map((id) => <button key={id} type="button" role="radio" aria-checked={theme.wall.art === id} onClick={(e) => put(e, { wall: { art: id, clear: 2 } })}><i>{id !== 'none' && <Art art={id} size="small" />}</i>{id === 'none' ? 'Still' : ARTS[id]}</button>)}</div>
  </>
}

/** In one sentence, what this computer is good for. Only what follows from its memory. */
function verdict(hw: Hardware): string {
  const own = Math.max(0, ...hw.gpus.filter((g) => !g.shared).map((g) => g.vramBytes ?? 0)) / 1e9, ram = hw.memory.totalBytes / 1e9
  if (own >= 11.5) return 'A strong one. Big models run here, and pictures come quickly.'
  if (own >= 5.5) return 'A good one. Most models run here, and I can draw for you too.'
  if (ram >= 15) return 'An able one. Small and middle-sized models run here without a big graphics card.'
  return 'A light one. Small models run here, and a stronger one elsewhere can help when you want it.'
}
export function ThisComputer({ hw }: { hw: Hardware | null }): ReactNode {
  const [shown, setShown] = useState(0), facts = hw ? factsOf(hw) : []
  useEffect(() => {
    if (!hw) return
    if (still()) { setShown(9); return }
    const t = setInterval(() => setShown((n) => { if (n > facts.length) clearInterval(t); return n + 1 }), 560)
    return () => clearInterval(t)
  }, [!hw])
  return <>
    <h1>This is your computer</h1>
    <p className="s-say">{hw ? 'I only looked. Nothing was changed.' : 'I am having a look. This takes a few seconds.'}</p>
    <div className="s-rows">{facts.map((f, i) => <div key={f.name} className={i < shown ? 'on' : ''}>{DRAWS[f.is]}<span><b>{f.name}</b>{f.more}</span><strong>{f.value}</strong></div>)}</div>
    {hw && <p className={`s-verdict ${shown > facts.length ? 'on' : ''}`}>{verdict(hw)}</p>}
  </>
}

/** Stays free on the disk while something arrives (downloadRoom in the core). */
const SPARE = 2e9

/** A number that runs to its new value. */
function useCount(to: number): number {
  const [now, setNow] = useState(to), from = useRef(to)
  useEffect(() => {
    if (still()) { from.current = to; setNow(to); return }
    const start = performance.now(), was = from.current
    let frame = requestAnimationFrame(function count(t) { const q = Math.min(1, Math.max(0, t - start) / 420); from.current = was + (to - was) * q; setNow(from.current); if (q < 1) frame = requestAnimationFrame(count) })
    return () => cancelAnimationFrame(frame)
  }, [to])
  return now
}
export function ModelsPage({ offers, picked, asked, free, hw, onPick }: { offers: SetupModel[] | null; picked: ReadonlySet<string>; asked: ReadonlySet<string>; free: number | null; hw: Hardware | null; onPick: (key: string) => void }): ReactNode {
  const lost = useApp((s) => Object.values(s.downloads).filter((d) => d.state === 'failed').map((d) => d.id).join(' ')).split(' ')
  const all = (offers ?? []).reduce((n, m) => n + (picked.has(m.key) && !m.ready && !asked.has(m.key) ? m.bytes : 0), 0), shown = useCount(all)
  const room = free ?? Math.max(0, ...(hw?.disks ?? []).filter((d) => !d.removable).map((d) => d.freeBytes)), chats = (offers ?? []).filter((m) => m.kind === 'chat')
  if (offers && !offers.length) return <><h1>Nothing in the store fits yet</h1><p className="s-say">Free some disk space, or add a model file that you already have. You can also use a model elsewhere. All of it waits in the store.</p></>
  return <>
    <h1>These fit your computer</h1>
    <p className="s-say">Take what you like. They arrive while you go on, and you can swap them at any time.</p>
    <div className="s-models">{offers?.map((m) => {
      const here = m.ready ? 'Here already' : asked.has(m.key) ? 'On its way' : null
      return <button key={m.key} type="button" role="checkbox" aria-checked={!!here || picked.has(m.key)} disabled={!!here} onClick={() => onPick(m.key)}>{DRAWS[m.kind === 'pictures' ? 'draw' : m === chats[0] ? 'talk' : 'think']}<span><b>{m.name}</b>{m.why}</span><em>{here ?? (lost.includes(m.id) ? `${bytes(m.bytes)}, did not arrive` : bytes(m.bytes))}</em><i>{DRAWS.tick}</i></button>
    })}</div>
    <p className="s-sum" aria-live="polite">{!offers ? 'Looking for what fits.' : !all ? 'Nothing more to get now. The store is always open.' : room && all + SPARE > room ? <><b>{bytes(all)}</b> together, but only {bytes(room)} are free{all < room ? ', and some of that has to stay free' : ''}. Take fewer for now.</> : <><b>{bytes(shown)}</b> together. {room ? `${bytes(room)} are free.` : ''}</>}</p>
  </>
}

/** Something small that isn't on this computer, with the way to get it. */
function Absent({ what, text }: { what: 'voice' | 'name'; text: string }): ReactNode {
  const part = useTalk((s) => s.status?.[what]), coming = part && ['waiting', 'running', 'checking'].includes(part.state)
  if (!part || part.state === 'ready') return null
  return <div className="s-try">{!coming && <button type="button" className="s-round right" aria-label="Get it" data-tip="Get it" onClick={() => void attempt(() => client.ask('talk.download', { what }))}>{DRAWS.get}</button>}<span>{coming ? `On its way: ${bytes(part.arrived)} of ${bytes(part.bytes)}.` : `${text} It is ${bytes(part.bytes)}.`}</span></div>
}

const Card = memo(function Card({ p, on, state, open, onClick }: { p: (typeof SETUP_PEOPLE)[number]; on: boolean; state: '' | 'talks' | 'waits' | 'away'; open: number; onClick: (id: string) => void }): ReactNode {
  return <button type="button" role="radio" aria-checked={on} disabled={state === 'away'} className={state} onClick={() => onClick(p.id)}><Person id={p.id} open={open} /><b>{p.name}</b><span>{state === 'away' ? 'Waits in the voice store' : p.from}</span></button>
})
export function VoicePage({ name, here, chosen, onChoose, onLoud }: { name: string; here: string[] | null; chosen: string | null; onChoose: (id: string) => void; onLoud: (loud: number) => void }): ReactNode {
  const [talks, setTalks] = useState<string | null>(null), [waits, setWaits] = useState<string | null>(null), [open, setOpen] = useState(0), [said, setSaid] = useState(0), [line, setLine] = useState('')
  const turn = useRef(0), sound = useRef<AudioContext | null>(null), node = useRef<AudioBufferSourceNode | null>(null), made = useRef(new Map<string, Promise<{ sound: string; sampleRate: number }>>())
  const loud = useRef(onLoud); loud.current = onLoud
  const get = (id: string): Promise<{ sound: string; sampleRate: number }> => {
    let p = made.current.get(id)
    if (!p) { p = client.ask('setup.voice.try', { id, ...(name ? { name } : {}) }); made.current.set(id, p); p.catch(() => made.current.delete(id)) }
    return p
  }
  useEffect(() => () => { turn.current++; node.current?.stop(); void sound.current?.close(); loud.current(0) }, [])
  const usual = chosen ?? SETUP_PEOPLE[0]!.id, ready = here?.includes(usual)
  // The one that is chosen can answer at once.
  useEffect(() => { if (ready) void get(usual).catch(() => {}) }, [ready])
  const speak = (id: string): void => {
    const mine = ++turn.current
    node.current?.stop(); node.current = null
    onChoose(id); setTalks(null); setWaits(id); setLine(''); setSaid(0)
    void attempt(async () => {
      await client.ask('talk.voices.choose', { id })
      const r = await get(id)
      if (mine !== turn.current) return
      const ctx = (sound.current ??= new AudioContext()), numbers = samples(r.sound), buffer = ctx.createBuffer(1, Math.max(1, numbers.length), r.sampleRate), from = ctx.createBufferSource(), ear = ctx.createAnalyser(), wave = new Uint8Array(256)
      buffer.copyToChannel(numbers, 0); from.buffer = buffer; ear.fftSize = 256; from.connect(ear).connect(ctx.destination); node.current = from
      setWaits(null); setTalks(id); setLine(lineOf(id, name) ?? '')
      const quiet = still(), began = ctx.currentTime
      let frame = 0, level = 0
      const move = (): void => {
        ear.getByteTimeDomainData(wave)
        level += (Math.min(1, Math.sqrt(wave.reduce((n, x) => n + ((x - 128) / 128) ** 2, 0) / wave.length) * 5) - level) * 0.5
        setSaid(Math.min(1, (ctx.currentTime - began) / buffer.duration)); if (!quiet) { setOpen(level); loud.current(level) }
        frame = requestAnimationFrame(move)
      }
      await new Promise<void>((over) => { from.onended = () => over(); from.start(); move() })
      cancelAnimationFrame(frame)
    }).finally(() => { if (mine === turn.current) { setTalks(null); setWaits(null); setOpen(0); setSaid(1); loud.current(0) } })
  }
  const press = useRef(speak); press.current = speak
  const [onCard] = useState(() => (id: string) => press.current(id))
  let from = 0
  return <>
    <h1>Who should speak to you?</h1>
    <p className="s-say">{here?.length === 0 ? 'Each of them speaks on this computer, without the internet, once the small part below is here.' : 'Press one to hear it. Each of them speaks on this computer, without the internet.'}</p>
    {here?.length === 0 && <Absent what="voice" text="The first voice isn't here yet." />}
    <div className="s-people" role="radiogroup" aria-label="Voice">{SETUP_PEOPLE.map((p) => <Card key={p.id} p={p} on={p.id === usual && here?.length !== 0} state={here && !here.includes(p.id) ? 'away' : p.id === talks ? 'talks' : p.id === waits ? 'waits' : ''} open={p.id === talks ? open : 0} onClick={onCard} />)}</div>
    <p className="s-line" aria-live="polite">{line.split(' ').map((w, i) => { const at = from / Math.max(1, line.length); from += w.length + 1; return <i key={`${line} ${i}`} className={said >= at ? 'on' : ''}>{w} </i> })}</p>
  </>
}

export type Way = 'name' | 'own' | 'off'
/** How long it listens at most, and how long a pause ends it, in ms. */
const LISTENS = 4_000, PAUSE = 800
export function WakePage({ name, here, way, onWay, phrase, onPhrase, onLoud }: { name: string; here: boolean | null; way: Way; onWay: (way: Way) => void; phrase: string; onPhrase: (phrase: string) => void; onLoud: (loud: number) => void }): ReactNode {
  const [says, setSays] = useState('Say it once, and see if I hear you.'), [on, setOn] = useState(false), box = useRef<HTMLInputElement>(null), recorder = useRef<Recorder | null>(null), gone = useRef(false)
  const loud = useRef(onLoud); loud.current = onLoud
  useEffect(() => { gone.current = false; return () => { gone.current = true; recorder.current?.drop(); recorder.current = null; loud.current(0) } }, [])
  const choose = (to: Way): void => { onWay(to); setSays('Say it once, and see if I hear you.'); if (to === 'own') setTimeout(() => box.current?.focus(), 60) }
  const listen = async (): Promise<void> => {
    if (on) return
    if (way === 'own' && !phrase.trim()) { box.current?.focus(); setSays('Write your words first.'); return }
    setOn(true); setSays('Listening.')
    const pieces: string[] = []
    let spoke = false, quiet = 0, lost = false
    try {
      const began = performance.now(), r = await record(useVoice.getState().status?.settings.microphone ?? null, (sound, l) => { pieces.push(atob(sound)); const now = performance.now(); if (l > 0.02) { spoke = true; quiet = now } loud.current(Math.min(1, l * 9)) }, () => { lost = true })
      if (gone.current) { r.drop(); return }
      recorder.current = r
      while (!gone.current && !lost && performance.now() - began < LISTENS && !(spoke && performance.now() - quiet > PAUSE)) await new Promise((w) => setTimeout(w, 60))
      if (gone.current) return
      await r.end(); recorder.current = null; loud.current(0)
      if (lost || !pieces.length) { setSays('The microphone went away. Plug it in and press again.'); return }
      setSays('One moment.')
      const { heard } = await client.ask('setup.wake.try', { phrase: way === 'own' ? phrase.trim() : null, sound: btoa(pieces.join('')) })
      void client.ask('setup.save', { microphone: heard ? 'heard' : 'quiet' }).catch(() => {})
      if (!gone.current) setSays(heard ? (name ? `I heard you, ${name}.` : 'I heard you.') : spoke ? 'I heard something, but not those words. Try once more, a bit slower.' : 'It was very quiet. Come closer, or choose another microphone later.')
    } catch (e) {
      if (!gone.current) setSays(e instanceof DOMException ? reason(e) : e instanceof Error ? e.message : String(e))
    } finally { recorder.current?.drop(); recorder.current = null; loud.current(0); if (!gone.current) setOn(false) }
  }
  return <>
    <h1>Call me from across the room</h1>
    <p className="s-say">I listen only for these words, on this computer. Nothing is recorded.</p>
    <div className="s-ways" role="radiogroup" aria-label="How do you want to call me?">
      <Choice icon="ear" title={`\u201CHey ${BRAND.name}\u201D`} text="I wake up and listen." on={way === 'name'} onClick={() => choose('name')} />
      <Choice icon="own" title="My own words" text="Two or three words work best." on={way === 'own'} onClick={() => choose('own')} />
      <Choice icon="off" title="Not now" text="You press the microphone instead." on={way === 'off'} onClick={() => choose('off')} />
    </div>
    <div className={`s-own ${way === 'own' ? 'on' : ''}`} inert={way !== 'own'}><input ref={box} className="s-name" value={phrase} maxLength={30} autoComplete="off" spellCheck={false} placeholder="Hello computer" aria-label="Your own words" onChange={(e) => onPhrase(e.target.value)} /></div>
    {here === false ? <Absent what="name" text="What hears my name isn't here yet." /> : way !== 'off' && <div className="s-try"><button type="button" className={`s-round right ${on ? 'on' : ''}`} aria-label="Try it now" data-tip="Try it now" onClick={() => void listen()}>{DRAWS.ear}</button><span aria-live="polite">{says}</span></div>}
  </>
}

export function Ready({ name, offers, asked, voice, said }: { name: string; offers: SetupModel[]; asked: ReadonlySet<string>; voice: string | null; said: string | null }): ReactNode {
  const first = offers.find((m) => asked.has(m.key)), here = useApp((s) => s.models.length > 0 || s.outside.models.length > 0), d = useApp((s) => (first ? s.downloads[first.id] : undefined))
  // The engine counts too: without it the model waits for ever.
  const lost = useApp((s) => !!first && Object.values(s.downloads).some((x) => x.state === 'failed' && (x.id === first.id || x.kind === 'engine')))
  const left = d && d.bytesPerSecond > 0 ? (d.totalBytes - d.bytes) / d.bytesPerSecond : null, who = SETUP_PEOPLE.find((p) => p.id === (voice ?? SETUP_PEOPLE[0]!.id))!
  return <>
    <h1>{name ? `Ready, ${name}.` : 'Ready.'}</h1>
    <p className="s-say">{first && d?.state === 'done' ? `${first.name} is here. We can begin.` : first && lost ? `${first.name} could not be downloaded. You can try again later in the store.` : first && d?.state === 'paused' ? `${first.name} is paused. You can go on with it in the store.` : first ? `${first.name} ${left ? `arrives in about ${span(left)}` : 'is on its way'}. Look around until then.` : here ? 'Your models are here. We can begin.' : 'Take a model from the store, and we can begin.'}</p>
    <p className="s-more">{who.name} speaks to you{said ? `, and I listen for \u201C${said}\u201D` : ''}.</p>
  </>
}
