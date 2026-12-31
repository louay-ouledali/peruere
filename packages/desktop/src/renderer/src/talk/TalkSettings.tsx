import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BRAND, TALK_RATE, type Level, type TalkPart, type TalkStatus, type VoiceModel } from '@app/shared'
import { client } from '../lib/client.ts'
import { bytes, wrong } from '../lib/format.ts'
import { attempt, notify } from '../lib/store.ts'
import { Button, Row, Sure, Switch } from '../ui/basics.tsx'
import { Ring } from '../ui/Ring.tsx'
import { Speaks, Waits } from '../ui/Scenes.tsx'
import { Drawn } from '../ui/Shown.tsx'
import { refreshTalk, saveTalk, useTalk } from './state.ts'
import { waitAgain } from './wait.ts'

const STATE: Partial<Record<VoiceModel['state'], string>> = { waiting: 'Waiting for its turn', checking: 'Checking the files', paused: 'Paused' }
/** The voice with what can be done with it now. */
export function TalkVoiceRow({ voice: v, what = 'voice', bare = false, source = false, full = false }: { voice: VoiceModel; what?: TalkPart; /** Another button starts the download. */ bare?: boolean; source?: boolean; full?: boolean }): ReactNode {
  const call = (method: 'talk.download' | 'talk.pause' | 'talk.remove'): void => void attempt(() => client.ask(method, { what }))
  const moving = v.state === 'running' || v.state === 'waiting' || v.state === 'checking'
  return (
    <div className="download">
      {(moving || v.state === 'paused') && <Ring size={32} label={`${v.name}, loading`} state={moving ? 'runs' : 'waits'} part={v.arrived / v.bytes} />}
      <div>
        <h3>{v.name}</h3>
        {v.state === 'failed' ? <p className="failed">{v.error ?? 'The download stopped.'}</p>
          : <p>{moving || v.state === 'paused' ? `${STATE[v.state] ? `${STATE[v.state]}, ` : ''}${bytes(v.arrived)} of ${bytes(v.bytes)}` : `${v.summary} ${bytes(v.bytes)}.`}</p>}
        {source && <p><a href={v.source} target="_blank" rel="noreferrer">Where it comes from</a>, <a href={v.license.url} target="_blank" rel="noreferrer">{v.license.name}</a></p>}
      </div>
      <div className="row-side">
        {v.state === 'missing' && !bare && <Button small onClick={() => call('talk.download')}>Download</Button>}
        {moving && <Button small onClick={() => call('talk.pause')}>Pause</Button>}
        {(v.state === 'paused' || v.state === 'failed') && <Button small onClick={() => call('talk.download')}>{v.state === 'paused' ? 'Go on' : 'Try again'}</Button>}
        {(moving || v.state === 'paused' || v.state === 'failed') && <Button small look="quiet" onClick={() => call('talk.remove')}>Cancel</Button>}
        {v.state === 'ready' && full && <Sure quiet label="Delete" yes="Delete it" onYes={() => call('talk.remove')} />}
      </div>
    </div>
  )
}
const near = <T extends number>(all: readonly T[], to: number): T => all.reduce((a, b) => (Math.abs(b - to) < Math.abs(a - to) ? b : a))
const SPEEDS = [0.85, 1, 1.15] as const, WAITS = [500, 800, 1_400] as const

/** What belongs to a talk, below the settings for speaking. */
export function TalkSettings({ level }: { level: Level }): ReactNode {
  const status = useTalk((s) => s.status)
  useEffect(() => { void refreshTalk() }, [])
  if (!status) return null
  const { voice, turn, settings } = status
  return (
    <>
      <TalkVoiceRow voice={voice} full source={level === 'advanced'} />
      <Row title="How fast it speaks" below={<Drawn low name="How fast it speaks" value={String(near(SPEEDS, settings.speed))} onChange={(v) => saveTalk({ speed: Number(v) })} all={[{ value: '0.85', label: 'Calm', draw: <Speaks step={12} /> }, { value: '1', label: 'Normal', draw: <Speaks step={8.6} /> }, { value: '1.15', label: 'Quick', draw: <Speaks step={6} /> }]} />}>{voice.state === 'ready' && <Try speed={settings.speed} />}</Row>
      <Row title="Pauses" text="How long you may think before it answers." below={<Drawn low name="Pauses" value={String(near(WAITS, settings.patience))} onChange={(v) => saveTalk({ patience: Number(v) })} all={[{ value: '500', label: 'Short', draw: <Waits gap={20} /> }, { value: '800', label: 'Normal', draw: <Waits gap={38} /> }, { value: '1400', label: 'Long', draw: <Waits gap={74} /> }]} />} />
      {voice.state === 'ready' && (turn.state !== 'ready' || level === 'advanced') && <TalkVoiceRow voice={turn} what="turn" full source={level === 'advanced'} />}
      <Row title="Cut in by speaking" text="Turn it off if the voice in your speakers interrupts itself. The button still stops it."><Switch label="Cut in by speaking" on={settings.cutIn} onChange={(cutIn) => saveTalk({ cutIn })} /></Row>
      {level !== 'vibe' && <Row title="Quick answers" text="In a talk the model thinks as little as it can, so the voice comes sooner."><Switch label="Quick answers" on={settings.quick} onChange={(quick) => saveTalk({ quick })} /></Row>}
      {window.bridge.name && <ByName status={status} level={level} />}
    </>
  )
}
/** Opening a talk by its name. The microphone is open for that, so it is off until somebody wants it, and says what it means. */
function ByName({ status: { name, voice, settings, phrase }, level }: { status: TalkStatus; level: Level }): ReactNode {
  const [own, setOwn] = useState(settings.phrase ?? ''), ready = name.state === 'ready' && voice.state === 'ready'
  return (
    <>
      <Row title="Open it by its name" text={<>Say “{phrase}” and a talk begins. For that the microphone stays open while the app runs. Nothing is kept, nothing leaves this computer, and it rests when the screen is locked or the battery is low.{!ready && name.state === 'ready' ? ' Download the voice first.' : ''}</>}>
        {name.state === 'ready' && <Switch label="Open it by its name" on={settings.byName && ready} onChange={(byName) => { if (ready) { waitAgain(); saveTalk({ byName }) } }} />}
      </Row>
      {(name.state !== 'ready' || level === 'advanced') && <TalkVoiceRow voice={name} what="name" full source={level === 'advanced'} />}
      {ready && settings.byName && <Row title="What you say" text="Two or three English words. Longer ones are heard by mistake less often."><form className="own-phrase" onSubmit={(e) => { e.preventDefault(); saveTalk({ phrase: own.trim() || null }) }}><input aria-label="What you say" value={own} maxLength={60} placeholder={`Hey ${BRAND.name}`} onChange={(e) => setOwn(e.target.value)} /><Button small disabled={(own.trim() || null) === settings.phrase}>Save</Button></form></Row>}
    </>
  )
}
function Try({ speed }: { speed: number }): ReactNode {
  const [busy, setBusy] = useState(false), playing = useRef<AudioContext | null>(null)
  useEffect(() => () => { void playing.current?.close() }, [])
  const play = async (): Promise<void> => {
    setBusy(true)
    try {
      const { sound } = await client.ask('talk.sample', { speed }), raw = atob(sound), numbers = new Int16Array(raw.length >> 1), bytes_ = new Uint8Array(numbers.buffer)
      for (let i = 0; i < bytes_.length; i++) bytes_[i] = raw.charCodeAt(i)
      void playing.current?.close()
      const context = playing.current = new AudioContext(), buffer = context.createBuffer(1, Math.max(1, numbers.length), TALK_RATE.out), into = buffer.getChannelData(0), source = context.createBufferSource()
      numbers.forEach((n, i) => { into[i] = n / 32_768 })
      source.buffer = buffer; source.connect(context.destination); source.start()
    } catch (e) { notify(wrong(e)) } finally { setBusy(false) }
  }
  return <Button small disabled={busy} onClick={() => void play()}>Listen</Button>
}
