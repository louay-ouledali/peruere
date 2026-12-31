import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { BRAND, SETUP_PEOPLE, SETUP_STEPS, worldOf, type Level, type SetupDetails, type SetupProgress } from '@app/shared'
import { client } from '../lib/client.ts'
import { colour, onLook, wornNow } from '../lib/look.ts'
import { DRAWN } from '../lib/mark.ts'
import { attempt, go as show, saveSettings, useApp, useParts } from '../lib/store.ts'
import { useTalk } from '../talk/state.ts'
import { stage } from '../lib/alive.ts'
import { Living } from '../ui/Living.tsx'
import { Drawn } from '../ui/Logo.tsx'
import { CALL, CHIP, Embers, logo, LOOK, readable, SKY, VOICE, written, type Figure } from './embers.ts'
import { DRAWS } from './icons.tsx'
import { Hello, LookPage, ModelsPage, Name, Ready, ThisComputer, VoicePage, WakePage, type Way } from './pages.tsx'
import '../setup.css'

const LAST = SETUP_STEPS.length - 1, LOGO = logo(DRAWN.mark)
const named = (name: string): Figure => { const text = name.trim() || 'Hello'; return readable(text) ? written(text) : LOGO }
/** The second light of the embers, by the colour that was chosen. */
const WARM: Record<string, string> = { crimson: '#ff8a4a', ember: '#ffc04a', gold: '#ff9a3c', laurel: '#c9d24a', verdigris: '#7be08f', aegean: '#5fe0d0', lapis: '#c58bff', amethyst: '#ff7ac0', rose: '#ffa66b', ash: '#d8c9b0' }
/** True in the app as it is. Each one is a sentence that somebody can use on the first day. */
const TIPS = [
  'Every part of me can be swapped later: the voice, the models, even the engine.', 'I can search the web. My answers then say where they come from.', 'In your home network, your phone can use the models of this computer.',
  'A private chat is never written down, and it is gone when the app closes.', 'Ask me for a timer or a list, and keep it. It works without the internet.', 'A LoRA teaches the picture model one style or one thing.',
  'Give me a folder, and I read and change the files there. I ask before anything risky.', 'I can do something for you every morning, or once next week.', 'Rehearse a talk with me, and see what you left out.',
  'F1 shows what can be done without the mouse.', 'Mark a text in any program, press a key, and take the better version.', 'Models of your own can be added too, from any folder.',
]
/** The figures stand at the left, and above the words in a narrow window. */
const place = (f: Figure): { x: number; y: number; w: number; h: number } => innerWidth > 860
  ? { x: innerWidth * (f.wide ? 0.035 : 0.08), y: innerHeight * 0.16, w: innerWidth * (f.wide ? 0.43 : 0.34), h: innerHeight * 0.64 }
  : { x: innerWidth * 0.1, y: 74, w: innerWidth * 0.8, h: innerHeight * 0.24 }

/** The first start: eight pages, and embers that take the shape of what each one asks. Under Settings, the introduction opens it again. */
export function Setup(): ReactNode {
  const { settings, hardware } = useParts('settings', 'hardware')
  const parts = useTalk((s) => `${s.status?.voice.state} ${s.status?.name.state}`)
  const [at, setAt] = useState<number | null>(null)
  const [name, setName] = useState(''), [level, setLevel] = useState<Level>('between')
  const [details, setDetails] = useState<SetupDetails | null>(null), [picked, setPicked] = useState<ReadonlySet<string> | null>(null), [asked, setAsked] = useState<ReadonlySet<string>>(new Set())
  const [voice, setVoice] = useState<string | null>(null), [way, setWay] = useState<Way | null>(null), [phrase, setPhrase] = useState('')
  const [busy, setBusy] = useState(false), [done, setDone] = useState(false), [passed, setPassed] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null), [fire, setFire] = useState<Embers | null>(null)
  const step = at === null ? null : SETUP_STEPS[at]!

  useEffect(() => {
    const f = new Embers(canvas.current!, place)
    const paint = (): void => {
      const light = document.documentElement.dataset.ground === 'light', accent = wornNow().accent
      f.paints = light ? { a: colour('accent'), b: '#4a3a3e', c: colour('accent-line'), light } : { a: colour('flame-up'), b: '#f6f1f1', c: WARM[accent] ?? colour('accent-text'), light }
    }
    paint(); setFire(f)
    const off = onLook(paint)
    return () => { off(); f.end() }
  }, [])
  // Somebody who closed the window in the middle goes on where they were.
  useEffect(() => { void attempt(async () => {
    const p = await client.ask('setup.get')
    setName(p.name); setLevel(p.level); if (p.selected) setPicked(new Set(p.selected))
    setAt(p.active ? SETUP_STEPS.indexOf(p.step) : 0)
    setPassed(p.active && SETUP_STEPS.indexOf(p.step) > SETUP_STEPS.indexOf('wake'))
    const voices = await client.ask('talk.voices.list')
    if (SETUP_PEOPLE.some((x) => x.id === voices.chosen)) setVoice((v) => v ?? voices.chosen)
  }).then(() => setAt((a) => a ?? 0)) }, [])
  useEffect(() => { void client.ask('setup.details').then((d) => {
    setDetails(d); setPicked((p) => p ?? new Set(d.models.filter((m) => m.preselected && !m.ready).map((m) => m.key)))
    setWay((w) => w ?? (!d.wake.available ? 'off' : d.wake.phrase ? 'own' : 'name')); setPhrase((p) => p || (d.wake.phrase ?? ''))
  }, () => {}) }, [parts])

  // Closed after the page about the name: what was said there holds.
  useEffect(() => { if (passed && details && !details.wake.enabled) setWay('off') }, [passed, !details])

  const offers = useMemo(() => details?.models.filter((m) => m.first) ?? [], [details])
  // What the downloads say holds, also after the app was closed in the middle. One that stopped can be asked for again.
  const states = useApp((s) => Object.values(s.downloads).map((d) => `${d.id} ${d.state}`).join('\n'))
  const [coming, begun] = useMemo(() => {
    const state = new Map(states.split('\n').map((line) => line.split(' ') as [string, string]))
    const of = (keep: (s: string | undefined, key: string) => boolean): Set<string> => new Set(offers.filter((m) => keep(state.get(m.id), m.key)).map((m) => m.key))
    return [of((s, key) => (s ? s !== 'failed' && s !== 'paused' : asked.has(key))), of((s, key) => !!s || asked.has(key))]
  }, [offers, asked, states])
  const wanted = useMemo(() => offers.filter((m) => picked?.has(m.key) && !m.ready && !coming.has(m.key)), [offers, picked, coming])
  // The figure of the page. The name is drawn while it is written.
  useEffect(() => {
    if (!fire || !step) return
    fire.wanted = 0
    const figure: Figure = { hello: LOGO, name: named(name), look: LOOK, computer: CHIP, models: SKY, voice: VOICE, wake: CALL, ready: LOGO }[step]
    let on = true
    if (step !== 'name') { fire.take(figure); return }
    const t = setTimeout(() => void document.fonts.load('600 40px "Outfit Variable"').finally(() => { if (on) fire.take(named(name), !!name) }), name ? 130 : 0)
    return () => { on = false; clearTimeout(t) }
  }, [fire, step, step === 'name' ? name : ''])
  useEffect(() => { if (fire) fire.lit = step === 'models' ? new Set(offers.flatMap((m, i) => (picked?.has(m.key) || m.ready ? [i + 1] : []))) : null }, [fire, step, offers, picked])

  const go = useCallback((to: number): void => {
    if (to < 0 || to > LAST) return
    setAt(to)
    const change: Partial<Omit<SetupProgress, 'active'>> = { step: SETUP_STEPS[to]!, name: name.trim(), level }
    void client.ask('setup.save', change).catch(() => {})
  }, [name, level])
  const end = async (open: () => void): Promise<void> => {
    fire?.fly(); setDone(true)
    await new Promise((r) => setTimeout(r, fire?.still ? 0 : 480))
    // The app comes up out of the last sparks.
    const root = document.documentElement; root.toggleAttribute('data-fresh', true); setTimeout(() => root.removeAttribute('data-fresh'), 2_000)
    const ok = await attempt(async () => { await client.ask('setup.save', { name: name.trim(), level }); await client.ask('setup.finish'); return true })
    if (ok) open(); else setDone(false)
  }
  const next = async (): Promise<void> => {
    if (busy || done || at === null) return
    const run = async (f: () => Promise<unknown>): Promise<boolean> => { setBusy(true); const ok = await attempt(async () => { await f(); return true }); setBusy(false); return !!ok }
    if (step === 'models') {
      if (wanted.length && !(await run(() => client.ask('setup.download', { selected: wanted.map((m) => m.key) })))) return
      setAsked((a) => new Set([...a, ...wanted.map((m) => m.key)]))
    }
    if (step === 'wake' && details && !(way === 'off' && !details.wake.enabled) && !(await run(() => client.ask('setup.wake', { enabled: way !== 'off', phrase: way === 'own' ? phrase.trim() || null : null })))) return
    if (at === LAST) await end(() => useApp.setState({ screen: 'chat', deep: null })); else go(at + 1)
  }
  const press = useRef(next); press.current = next
  useEffect(() => {
    const key = (e: KeyboardEvent): void => { if (e.key === 'Enter' && !e.isComposing && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); void press.current() } }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [])

  const [icon, says] = step === 'ready' ? [DRAWS.star, `Open ${BRAND.name}`] as const : step === 'models' && wanted.length ? [DRAWS.get, 'Get them and go on'] as const : [DRAWS.go, at ? 'Continue' : 'Begin'] as const
  // Somebody who moves here goes straight to the page that brings a file in. The file carries how they work.
  const bringIn = (): void => void end(() => show('settings', 'chats'))
  const lives = worldOf(settings?.theme.wall.art)
  useEffect(() => { if (lives) stage({ at: 'chat', room: null, heart: null }) }, [lives])
  if (!settings) return null
  return (
    <motion.main className={`setup ${done ? 'done' : ''}`} exit={{ opacity: 0, transition: { duration: 0.5 } }}>
      {lives ? <Living wall={{ ...settings.theme.wall, calm: true }} /> : <div className="s-glow" />}<canvas ref={canvas} aria-hidden="true" />
      <div className="s-mark"><span style={{ '--done': `${Math.round(((at ?? 0) / LAST) * 100)}%` } as CSSProperties}><Drawn of="mark" className="dim" /><Drawn of="mark" className="lit" /></span>{BRAND.name}</div>
      <div className="s-main">
        {step && <section key={step} className="s-step" aria-label={`Step ${at! + 1} of ${LAST + 1}`}>
          {step === 'hello' && <Hello onBring={bringIn} />}
          {step === 'name' && <Name name={name} onName={setName} level={level} onLevel={setLevel} />}
          {step === 'look' && <LookPage theme={settings.theme} />}
          {step === 'computer' && <ThisComputer hw={hardware ?? details?.hardware ?? null} />}
          {step === 'models' && <ModelsPage offers={details ? offers : null} picked={picked ?? new Set()} asked={coming} free={details?.plan.disks[0]?.free ?? null} hw={hardware ?? details?.hardware ?? null} onPick={(key) => setPicked((p) => { const n = new Set(p); if (!n.delete(key)) n.add(key); return n })} />}
          {step === 'voice' && <VoicePage name={name.trim()} here={details?.voices.map((v) => v.id) ?? null} chosen={voice} onChoose={setVoice} onLoud={(l) => { if (fire) fire.wanted = l }} />}
          {step === 'wake' && <WakePage name={name.trim()} here={details?.wake.available ?? null} way={way ?? 'off'} onWay={setWay} phrase={phrase} onPhrase={setPhrase} onLoud={(l) => { if (fire) fire.wanted = l }} />}
          {step === 'ready' && <Ready name={name.trim()} offers={offers} asked={begun} voice={voice} said={way === 'off' || !details?.wake.available ? null : way === 'own' && phrase.trim() ? phrase.trim() : `Hey ${BRAND.name}`} />}
        </section>}
      </div>
      <footer className="s-foot">
        <Tip />
        {!!at && <button type="button" className="s-round back above" aria-label="Back" data-tip="Back" onClick={() => go(at - 1)}>{DRAWS.go}</button>}
        <Next key={says} says={says} busy={busy} fire={fire} onClick={() => void next()}>{icon}</Next>
      </footer>
    </motion.main>
  )
}

/** The big round button. Sparks jump off it while the mouse rests on it. */
function Next({ says, busy, fire, onClick, children }: { says: string; busy: boolean; fire: Embers | null; onClick: () => void; children: ReactNode }): ReactNode {
  const hot = useRef<ReturnType<typeof setInterval>>(undefined), stop = (): void => clearInterval(hot.current)
  useEffect(() => stop, [])
  const heat = (e: React.PointerEvent<HTMLButtonElement>): void => { const b = e.currentTarget.getBoundingClientRect(); stop(); hot.current = setInterval(() => fire?.spit(b.x + b.width / 2, b.y + b.height / 2, b.width / 2), 45) }
  return <button type="button" className="s-round main above to-left" aria-label={says} data-tip={says} aria-busy={busy} onPointerEnter={heat} onPointerLeave={stop} onClick={onClick}>{children}</button>
}

function Tip(): ReactNode {
  const [i, setI] = useState(() => Math.floor(Math.random() * TIPS.length)), [on, setOn] = useState(true)
  useEffect(() => {
    let later: ReturnType<typeof setTimeout> | undefined
    const t = setInterval(() => { if (document.hidden) return; setOn(false); later = setTimeout(() => { setI((n) => (n + 1 + Math.floor(Math.random() * (TIPS.length - 1))) % TIPS.length); setOn(true) }, 420) }, 8_000)
    return () => { clearInterval(t); clearTimeout(later) }
  }, [])
  return <p className={`s-tip ${on ? '' : 'off'}`}>{DRAWS.star}<span>{TIPS[i]}</span></p>
}
