import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Download, VoiceAsk, VoiceOffer, VoicePack, VoiceSearch, VoiceShopStatus } from '@app/shared'
import { client } from '../lib/client.ts'
import { bytes, wrong } from '../lib/format.ts'
import { attempt, into, up, useApp } from '../lib/store.ts'
import { licenceOf, newBytes, removable, shortWho, who } from '../lib/voices.ts'
import { AddOwn } from '../ui/AddOwn.tsx'
import { Button, Choice, Page, Sure } from '../ui/basics.tsx'
import { Plate, Shelf } from '../ui/Plate.tsx'
import { Facts } from '../ui/Specs.tsx'
import { Wave } from '../ui/Wave.tsx'
import { samples } from '../talk/sound.ts'

const SAID = 'Hello, it is lovely to meet you.'
const FEW = 3

/** A voice that speaks a sentence, and how loud it is while it does. */
function useHear(): { playing: string | null; level: number; hear: (id: string) => void } {
  const [playing, setPlaying] = useState<string | null>(null), [level, setLevel] = useState(0), sound = useRef<AudioContext | null>(null)
  useEffect(() => () => { void sound.current?.close(); sound.current = null }, [])
  const hear = (id: string): void => {
    if (playing) return
    setPlaying(id)
    void attempt(async () => {
      const r = await client.ask('talk.voices.try', { id })
      const ctx = (sound.current ??= new AudioContext()), numbers = samples(r.sound), buffer = ctx.createBuffer(1, Math.max(1, numbers.length), r.sampleRate), node = ctx.createBufferSource(), ear = ctx.createAnalyser()
      buffer.copyToChannel(numbers, 0)
      node.buffer = buffer
      ear.fftSize = 256
      node.connect(ear).connect(ctx.destination)
      const wave = new Uint8Array(ear.fftSize), still = matchMedia('(prefers-reduced-motion: reduce)').matches
      let frame = 0
      const move = (): void => { ear.getByteTimeDomainData(wave); setLevel(Math.min(1, Math.sqrt(wave.reduce((n, x) => n + ((x - 128) / 128) ** 2, 0) / wave.length) * 4)); frame = requestAnimationFrame(move) }
      await new Promise<void>((done) => { node.onended = () => done(); node.start(); if (!still) move() })
      cancelAnimationFrame(frame)
    }).finally(() => { setPlaying(null); setLevel(0) })
  }
  return { playing, level, hear }
}

/** The catalogue's own notes name its makers and its insides. One plain sentence stands for all that could not be fetched. */
const plain = (notices: string[]): string[] => (notices.some((n) => /could not be (read|verified)/.test(n)) ? ['More voices could not be fetched from the internet.'] : [])

/** The voices, as cards like the models: the ones here, to hear and choose, and the ones to get, by the way they speak. */
export function VoiceShop(): ReactNode {
  const [status, setStatus] = useState<VoiceShopStatus | null>(null), [found, setFound] = useState<VoiceSearch | null>(null), [problem, setProblem] = useState(''), [again, setAgain] = useState(0)
  const [asked, setAsked] = useState<(VoiceAsk & { path: string }) | null>(null), [typed, setTyped] = useState(''), [words, setWords] = useState(''), [all, setAll] = useState<string[]>([]), at = useApp((s) => s.deep), { playing, level, hear } = useHear()
  const [shownWords, setShownWords] = useState('')
  const [detail, setDetail] = useState<VoiceOffer | null>(null), [detailProblem, setDetailProblem] = useState('')
  const shown = useRef<VoiceSearch | null>(null)
  const externalId = at || undefined
  useEffect(() => {
    setDetail(null); setDetailProblem('')
    if (!externalId) return
    let here = true
    client.ask('talk.voices.open', { id: externalId }).then((o) => { if (here) setDetail(o) }, (e: unknown) => { if (here) setDetailProblem(wrong(e)) })
    return () => { here = false }
  }, [externalId])
  useEffect(() => {
    const off = client.on('voice.shop', setStatus)
    void attempt(async () => setStatus(await client.ask('talk.voices.list')))
    return off
  }, [])
  useEffect(() => {
    let here = true
    setProblem('')
    client.ask('talk.voices.search', { text: words }).then((r) => {
      if (!here) return
      if (r.incomplete && shown.current) setFound({ ...shown.current, notices: r.notices, incomplete: true })
      else { shown.current = r; setFound(r); setShownWords(words) }
    }, (e: unknown) => { if (here) setProblem(wrong(e)) })
    return () => { here = false }
  }, [again, words])
  const add = async (path: string, said: Partial<VoiceAsk> = {}): Promise<void> => {
    const r = await client.ask('talk.voices.add', { path, ...said })
    if ('ask' in r) return setAsked({ ...r.ask, path })
    setAsked(null); setStatus(r.status)
  }
  if (!status) return <Page><p className="soft" role="status">Looking for voices.</p></Page>
  const tell = (run: () => Promise<VoiceShopStatus>): void => void attempt(async () => setStatus(await run()))
  const offers = found?.offers ?? [], here = new Set(status.installed.map((p) => p.id)), newer = offers.filter((o): o is Extract<VoiceOffer, { state: 'needs-newer' }> => o.state === 'needs-newer')
  const ready = offers.filter((o) => o.state === 'runs-now').map((o) => o.pack)
  // What is on its way but not in the catalogue right now still shows, so it can be held.
  const away = [...status.downloads.map((d) => d.pack).filter((p) => !here.has(p.id) && !ready.some((r) => r.id === p.id)), ...ready.filter((p) => !here.has(p.id))]
  const job = (id: string): Download | undefined => status.downloads.find((d) => d.pack.id === id)?.job
  const get = async (id: string): Promise<void> => setStatus(await client.ask('talk.voices.get', { id }))
  const mark = (p: VoicePack): string | undefined => (p.recommendation ? (p.accent?.startsWith('British') ? 'Best rated British voice' : 'The one we suggest') : undefined)
  const card = (p: VoicePack): ReactNode => {
    const installed = here.has(p.id)
    return <Plate key={p.id} name={p.name} under={shortWho(p)} mark={p.own ? 'Yours' : mark(p)} face={<Wave id={p.id} level={playing === p.id ? level : undefined} />}
      onFace={installed ? () => hear(p.id) : undefined} faceSays={`Hear ${p.name}`} text={playing === p.id ? `“${SAID}”` : ''} size={installed ? '' : bytes(newBytes(p, status.installed))}
      download={job(p.id)} installed={installed} hold={async (runs) => setStatus(await client.ask(runs ? 'talk.voices.stop' : 'talk.voices.get', { id: p.id }))}
      end={p.id === status.chosen ? <span className="used-now">In use</span> : <Button small onClick={() => tell(() => client.ask('talk.voices.choose', { id: p.id }))}>Choose</Button>}
      onOpen={() => into(p.id)} onGet={() => get(p.id)} />
  }
  const one = detail && detail.pack.id === at ? detail.pack : at ? [...status.installed, ...away, ...newer.map((o) => o.pack)].find((p) => p.id === at) : undefined
  if (one) {
    const installed = here.has(one.id), cannot = detail?.state === 'needs-newer' && detail.pack.id === one.id ? detail : newer.find((o) => o.pack.id === one.id)
    return (
      <Page title={one.name} sign={<Wave id={one.id} level={playing === one.id ? level : undefined} />} lead={cannot ? cannot.missing : mark(one)}>
        {detailProblem && <p className="failed" role="status">{detailProblem}</p>}
        <Facts all={[
          { name: 'Speaks', is: who(one) },
          !installed && one.files.length > 0 && { name: 'Download', is: bytes(newBytes(one, status.installed)) },
          !!one.license.name && { name: 'Licence', is: <a href={one.license.url} target="_blank" rel="noreferrer">{one.license.name}</a>, note: licenceOf(one) },
          !!one.source && { name: 'From', is: <a href={one.source} target="_blank" rel="noreferrer">Where it comes from</a> },
        ]} />
        <div className="model-actions">
          {installed ? <>
            <Button look="main" disabled={!!playing} onClick={() => hear(one.id)}>Hear it</Button>
            {one.id === status.chosen ? <span className="used-now">In use</span> : <Button onClick={() => tell(() => client.ask('talk.voices.choose', { id: one.id }))}>Choose</Button>}
            {removable(one, status.chosen) && <Sure label="Delete" yes="Delete it" say={one.own ? 'Your own file stays.' : 'You can get it again.'} onYes={() => { tell(() => client.ask('talk.voices.delete', { id: one.id })); up() }} />}
          </> : !cannot && <Button look="main" onClick={() => void attempt(async () => { await get(one.id); up() })}>Get {one.name}</Button>}
        </div>
        {playing === one.id && <p className="said-now" role="status">“{SAID}”</p>}
        {!installed && !cannot && (() => {
          const like = away.filter((p) => p.id !== one.id && p.accent === one.accent)
          return like.length > 0 && <Shelf title={`Other ${one.accent?.split(' ')[0] ?? ''} voices`}>{like.map(card)}</Shelf>
        })()}
      </Page>
    )
  }
  const want = shownWords.toLowerCase().split(/\s+/).filter(Boolean)
  const fits = (p: VoicePack): boolean => { const text = `${p.name} ${p.accent ?? p.language} ${p.gender ?? ''}`.toLowerCase().split(/[\s,]+/); return want.every((w) => text.some((t) => t.startsWith(w))) }
  const accents = [...new Set(away.map((p) => p.accent?.split(' ')[0] ?? p.language))].sort((a, b) => Number(b === 'British') - Number(a === 'British') || a.localeCompare(b))
  const row = (id: string, title: string, packs: VoicePack[]): ReactNode => {
    const fit = packs.filter(fits).sort((a, b) => Number(!!b.recommendation) - Number(!!a.recommendation)), open = !!want.length || all.includes(id), shown = open ? fit : fit.slice(0, FEW)
    return fit.length > 0 && <Shelf key={id} title={title} side={!want.length && fit.length > FEW ? <Button small onClick={() => setAll(open ? all.filter((x) => x !== id) : [...all, id])}>{open ? 'Show fewer' : `Show all ${fit.length}`}</Button> : undefined}>{shown.map(card)}</Shelf>
  }
  return (
    <Page>
      <form className="shop-search" role="search" onSubmit={(e) => { e.preventDefault(); setWords(typed.trim()) }}>
        <input type="search" className="field" aria-label="Search voices" placeholder="Search voices" maxLength={100} value={typed} onChange={(e) => { setTyped(e.target.value); if (!e.target.value) setWords('') }} />
        <Button type="submit" disabled={!typed.trim()}>Search</Button>
      </form>
      {status.problem && <p className="failed">{status.problem}</p>}
      {row('here', 'On this computer', status.installed)}
      {accents.map((a) => row(a, a, away.filter((p) => (p.accent?.split(' ')[0] ?? p.language) === a)))}
      {newer.some((o) => fits(o.pack)) && <Shelf title="Not possible yet">{newer.filter((o) => fits(o.pack)).map((o) => <Plate key={o.pack.id} name={o.pack.name} under={shortWho(o.pack)} mark="Needs a newer engine" face={<Wave id={o.pack.id} />} locked onOpen={() => into(o.pack.id)} onGet={async () => {}} />)}</Shelf>}
      {!!want.length && !!found && !problem && !found.incomplete && ![...status.installed, ...away, ...newer.map((o) => o.pack)].some(fits) && <p className="shop-state soft">No voice has this in its name.</p>}
      {!found && <p className="shop-state soft" role="status">Looking for more voices.</p>}
      {(problem || !!plain(found?.notices ?? []).length) && <div className="shop-state soft" role={problem ? 'alert' : undefined}>{problem && <p>{problem}</p>}{plain(found?.notices ?? []).map((n) => <p key={n}>{n}</p>)}<Button small onClick={() => { setAgain(again + 1) }}>{problem ? 'Try again' : 'Look again'}</Button></div>}
      <AddOwn text="A Kokoro voice file (.bin), or a folder with voice-pack.json. Never a recording of a person." pick={[{ label: 'Choose a file', what: 'voice' }, { label: 'Choose a folder', what: 'folder' }]} take={(path) => { setAsked(null); return add(path) }}>
        {asked && <AskVoice key={asked.path} asked={asked} add={(said) => void attempt(() => add(asked.path, said))} />}
      </AddOwn>
    </Page>
  )
}

/** What the file of a voice doesn't say about itself. */
function AskVoice({ asked, add }: { asked: VoiceAsk; add: (said: VoiceAsk) => void }): ReactNode {
  const [name, setName] = useState(asked.name), [language, setLanguage] = useState(asked.language ?? 'en-US'), [gender, setGender] = useState(asked.gender ?? 'woman')
  return (
    <form className="ask-voice" onSubmit={(e) => { e.preventDefault(); if (name.trim()) add({ name: name.trim(), language, gender }) }}>
      <input className="field" aria-label="Its name" placeholder="Its name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      <Choice name="voice-language" value={language} onChange={setLanguage} options={[{ value: 'en-US', label: 'American' }, { value: 'en-GB', label: 'British' }]} />
      <Choice name="voice-gender" value={gender} onChange={setGender} options={[{ value: 'woman', label: 'Woman' }, { value: 'man', label: 'Man' }]} />
      <Button type="submit" look="main" disabled={!name.trim()}>Add it</Button>
    </form>
  )
}
