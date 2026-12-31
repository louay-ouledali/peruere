import { KeyField } from '../work/QuickKey.tsx'
import { DICTATE } from './anywhere.ts'
import { useEffect, useState, type ReactNode } from 'react'
import { VOICE_LANGUAGES, type Level, type VoiceModel, type VoiceSettings as Values } from '@app/shared'
import { client } from '../lib/client.ts'
import { bytes } from '../lib/format.ts'
import { attempt } from '../lib/store.ts'
import { useWindows } from '../lib/system.ts'
import { Button, Choice, Row, Sure, Switch } from '../ui/basics.tsx'
import { Ring } from '../ui/Ring.tsx'
import { refreshVoice, useVoice } from './state.ts'
import './voice.css'

const save = (change: Partial<Values>): void => void attempt(() => client.ask('voice.set', change))
const LANGUAGES = Object.entries(VOICE_LANGUAGES)

/** Everything about speaking. Someone who only wants results sees one model and the language. */
export function VoiceSettings({ level }: { level: Level }): ReactNode {
  const status = useVoice((s) => s.status)
  const [words, setWords] = useState<string | null>(null)
  useEffect(() => { void refreshVoice() }, [])
  const windows = useWindows()
  if (!status) return null
  const { models, settings } = status
  // The one that listens stands first, then those that are here.
  const rank = (m: (typeof models)[number]): number => (m.id === settings.model ? 0 : m.state === 'ready' ? 1 : 2), shown = [...models].sort((a, b) => rank(a) - rank(b))
  return (
    <>
      <div className="voice-cards">{shown.map((m) => <VoiceModelRow key={m.id} model={m} chosen={m.id === settings.model} source={level === 'advanced'} card />)}</div>
      {window.bridge.dictate && <Row title="Dictate in any program" text={windows ? 'Press the keys, speak, and press them again. The words are written where the cursor is. Esc throws them away.' : 'Press the keys, speak, and press them again. The words are copied, and Ctrl V puts them where the cursor is. Esc throws them away.'}><KeyField label="Keys for dictating in any program" place={DICTATE.place} usual={DICTATE.usual} set={window.bridge.dictate.key} /></Row>}
      <Row title="Sounds"><Switch label="Sounds" on={settings.sounds !== false} onChange={(on) => void attempt(() => client.ask('voice.sounds', { on }))} /></Row>
      <Row title="Language" text="English is the default. Choose Auto to detect the language.">
        <select className="voice-select" aria-label="Language" value={settings.language} onChange={(e) => save({ language: e.target.value })}><option value="auto">Auto</option>{settings.language !== 'auto' && !Object.hasOwn(VOICE_LANGUAGES, settings.language) && <option value={settings.language}>{settings.language}</option>}{LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select>
      </Row>
      {level !== 'vibe' && <Microphone value={settings.microphone} />}
      {level !== 'vibe' && <Row title="Names and rare words" text="The model writes these correctly more often. Put commas between them."><input className="voice-words" aria-label="Names and rare words" maxLength={1_000} value={words ?? settings.words} placeholder="None yet" onChange={(e) => setWords(e.target.value)} onBlur={() => { if (words !== null && words !== settings.words) save({ words }); setWords(null) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /></Row>}
      {level === 'advanced' && <Row title="Where it runs" text="The processor leaves the graphics card to your main model. The card is faster, when there is room."><Choice name="voice-where" value={settings.where} onChange={(where) => save({ where })} options={[{ value: 'processor', label: 'Processor' }, { value: 'card', label: 'Graphics card' }]} /></Row>}
    </>
  )
}

function Microphone({ value }: { value: string | null }): ReactNode {
  const [all, setAll] = useState<MediaDeviceInfo[]>([])
  useEffect(() => {
    const media = navigator.mediaDevices
    // The system lists its usual one a second time under these names.
    const look = (): void => void media.enumerateDevices().then((d) => setAll(d.filter((x) => x.kind === 'audioinput' && x.deviceId && x.deviceId !== 'default' && x.deviceId !== 'communications')), () => {})
    look()
    media.addEventListener('devicechange', look)
    return () => media.removeEventListener('devicechange', look)
  }, [])
  return (
    <Row title="Microphone" text={value && all.length > 0 && !all.some((d) => d.deviceId === value) ? 'The one you chose is not connected, so the usual one of your computer is used.' : undefined}>
      <select className="voice-select" aria-label="Microphone" value={value && all.some((d) => d.deviceId === value) ? value : ''} onChange={(e) => save({ microphone: e.target.value || null })}>
        <option value="">The usual one of your computer</option>
        {all.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Microphone ${i + 1}`}</option>)}
      </select>
    </Row>
  )
}

const STATE: Partial<Record<VoiceModel['state'], string>> = { waiting: 'Waiting for its turn', checking: 'Checking the files', paused: 'Paused' }
/** One speech model with what can be done with it now. */
export function VoiceModelRow({ model: m, chosen, plain = false, source = false, bare = false, name, card }: { model: VoiceModel; chosen: boolean; plain?: boolean; source?: boolean; /** Another button starts the download. */ bare?: boolean; name?: string; /** On a plate of its own, with what it is good at. */ card?: boolean }): ReactNode {
  const call = (method: 'voice.download' | 'voice.pause' | 'voice.remove'): void => void attempt(() => client.ask(method, { model: m.id }))
  const moving = m.state === 'running' || m.state === 'waiting' || m.state === 'checking'
  return (
    <div className={`download ${card && chosen && m.state === 'ready' ? 'on' : ''}`}>
      {(moving || m.state === 'paused') && <Ring size={32} label={`${m.name}, loading`} state={moving ? 'runs' : 'waits'} part={m.arrived / m.bytes} />}
      <div>
        <h3>{name ?? m.name}</h3>
        {m.state === 'failed' ? <p className="failed">{m.error ?? 'The download stopped.'}</p>
          : <p>{moving || m.state === 'paused' ? `${STATE[m.state] ? `${STATE[m.state]}, ` : ''}${bytes(m.arrived)} of ${bytes(m.bytes)}` : `${m.summary} ${bytes(m.bytes)}.`}</p>}
        {card && m.memoryBytes !== undefined && <p>About {bytes(m.memoryBytes)} free memory on the processor</p>}
        {source && <p><a href={m.source} target="_blank" rel="noreferrer">Where it comes from</a>, <a href={m.license.url} target="_blank" rel="noreferrer">{m.license.name}</a></p>}
      </div>
      <div className="row-side">
        {m.state === 'missing' && !bare && <Button small look={plain ? 'main' : 'plain'} onClick={() => call('voice.download')}>Download</Button>}
        {moving && <Button small onClick={() => call('voice.pause')}>Pause</Button>}
        {(m.state === 'paused' || m.state === 'failed') && <Button small onClick={() => call('voice.download')}>{m.state === 'paused' ? 'Go on' : 'Try again'}</Button>}
        {(moving || m.state === 'paused' || m.state === 'failed') && <Button small look="quiet" onClick={() => call('voice.remove')}>Cancel</Button>}
        {m.state === 'ready' && !plain && (chosen ? <span className="soft">In use</span> : <Button small onClick={() => save({ model: m.id })}>Use this one</Button>)}
        {m.state === 'ready' && !plain && <Sure quiet label="Remove" yes="Delete it" onYes={() => call('voice.remove')} />}
      </div>
    </div>
  )
}
