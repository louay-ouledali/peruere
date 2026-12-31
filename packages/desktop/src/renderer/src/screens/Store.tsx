import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import type { BringWay, Download, Fit, FoundModel, ModelSpec, OtherProgram, ShopCard, ShopFilters, ShopFront, ShopWork, TaskKind } from '@app/shared'
import { client } from '../lib/client.ts'
import { bytes, pages, size, words, wrong } from '../lib/format.ts'
import { atDesk } from '../lib/side.ts'
import { attempt, go, into, notify, refreshModels, saveSettings, useApp, useParts } from '../lib/store.ts'
import { asked, wantedOf } from '../lib/shopwords.ts'
import { Button, Choice, Page, Row, Switch } from '../ui/basics.tsx'
import { Trials } from '../ui/Trials.tsx'
import { Icon } from '../ui/Icons.tsx'
import { Maker, MakerSign } from '../ui/Maker.tsx'
import { Able, Facts, InOut } from '../ui/Specs.tsx'
import { MemoryMap } from '../ui/MemoryMap.tsx'
import { Ring } from '../ui/Ring.tsx'
import { Ways } from '../ui/Shown.tsx'
import { AddOwn } from '../ui/AddOwn.tsx'
import { Plate, Shelf } from '../ui/Plate.tsx'
import { EngineRow } from './Models.tsx'
import { ModelPage } from './Shop.tsx'

/** The makers most people know. A click shows only their models. */
const MAKERS = ['Qwen', 'Google', 'Meta', 'Mistral AI', 'DeepSeek', 'OpenAI', 'Microsoft', 'NVIDIA', 'IBM', 'Cohere', 'Z.ai', 'Moonshot AI', 'MiniMax', 'Tencent', 'Hugging Face', 'Ai2']
const RUNS = { card: 'On the graphics card', split: 'Card and RAM together', processor: 'On the processor', none: 'Too big for this computer', unknown: '' } as const
interface Looking { text: string; filters: ShopFilters; cards: ShopCard[] | null; next: string | null; busy: boolean; problem: string | null }
const NOTHING: Looking = { text: '', filters: {}, cards: null, next: null, busy: false, problem: null }
/** What was looked for stays while somebody reads the page of a model and comes back. */
const useLooking = create<Looking>(() => NOTHING)
/** Which download belongs to which card. The name of a download says it only the other way round. */
const useFetched = create<Record<string, string>>(() => { try { return JSON.parse(localStorage.getItem('store-fetched') ?? '{}') as Record<string, string> } catch { return {} } })
useFetched.subscribe((all) => localStorage.setItem('store-fetched', JSON.stringify(all)))

let turn = 0
/** Nothing is sent while someone types, only when they ask for it. */
async function look(change: Partial<Pick<Looking, 'text' | 'filters'>>, more = false): Promise<void> {
  const mine = ++turn, was = useLooking.getState(), at = { ...was, ...change }, { text, filters } = at
  if (!text && !Object.keys(filters).length) return useLooking.setState(NOTHING)
  useLooking.setState({ ...at, busy: true, problem: null, ...(more ? {} : { next: null }) })
  try {
    const r = await client.ask('shop.find', { text, filters, ...(more && was.next ? { next: was.next } : {}) })
    if (mine === turn) useLooking.setState({ cards: more ? [...(was.cards ?? []), ...r.cards.filter((c) => !was.cards?.some((x) => x.key === c.key))] : r.cards, next: r.next, busy: false, problem: r.notice ?? null })
  } catch (e) { if (mine === turn) useLooking.setState({ busy: false, problem: wrong(e) }) }
}

export function Store(): ReactNode {
  const at = useApp((s) => s.deep) ?? ''
  if (at === 'bring') return <Bring />
  if (at.startsWith('own:')) return <Checked id={at.slice(4)} />
  return at ? <ModelPage key={at} repo={decodeURIComponent(at)} /> : <Front />
}

function Front(): ReactNode {
  const { catalog, models, settings, engines } = useParts('catalog', 'models', 'settings', 'engines'), { text, filters, cards, next, busy, problem } = useLooking()
  const [front, setFront] = useState<ShopFront | null>(null), [typed, setTyped] = useState(text), [more, setMore] = useState(Object.keys(filters).length > 0), [all, setAll] = useState(false)
  const fits = useFits(catalog), [best, setBest] = useState<string[]>([]), patience = settings?.patience
  useEffect(() => { const off = client.on('shop.front', setFront); void attempt(async () => setFront(await client.ask('shop.front', {}))); return off }, [])
  useEffect(() => { if (patience) void attempt(async () => setBest((await client.ask('tuning.suggest', { patience })).map((s) => s.specId))) }, [patience, catalog])
  const searching = !!text || Object.keys(filters).length > 0
  // Words that name a kind of model ask for that kind. The choices made before stay, a kind chosen by words does not.
  const seek = (): void => { const a = asked(typed), { work: _, ...rest } = filters; void look({ text: a.text, filters: { ...rest, ...a.filters } }) }
  // What runs well here comes first. A new user should not have to look for it.
  const right = front?.rows.filter((r) => r.id === 'fits') ?? [], newest = front?.rows.filter((r) => r.id === 'new') ?? [], others = front?.rows.filter((r) => r.id !== 'new' && r.id !== 'fits') ?? []
  const row = (r: ShopFront['rows'][number]): ReactNode => r.cards.length > 0 && <Shelf key={r.id} title={r.title}>{r.cards.slice(0, 6).map((c) => <Card key={c.key} card={c} />)}</Shelf>
  const place = (id: string): number => { const i = best.indexOf(id); return i < 0 ? best.length : i }
  const checked = catalog.filter((m) => !models.some((x) => x.specId === m.id) && !right.some((r) => r.cards.slice(0, 6).some((c) => c.name === m.name)) && (all || !fits[m.id] || fits[m.id]!.placement !== 'none')).sort((a, b) => place(a.id) - place(b.id)), shown = all ? checked : checked.slice(0, 3)
  const set = (change: ShopFilters): void => void look({ filters: Object.fromEntries(Object.entries({ ...filters, ...change }).filter(([, v]) => v !== undefined && v !== false && v !== '')) as ShopFilters })
  return (
    <Page>
      <form className="shop-search" role="search" onSubmit={(e) => { e.preventDefault(); seek() }}>
        <input type="search" className="field" aria-label="Search all models" placeholder="Search Hugging Face" maxLength={200} spellCheck={false} value={typed} onChange={(e) => { setTyped(e.target.value); if (!e.target.value && searching) void look({ text: '', filters: {} }) }} />
        <Button type="submit" disabled={!typed.trim()}>Search</Button>
      </form>
      <div className="store-makers" role="group" aria-label="Makers">{MAKERS.map((m) => <button key={m} type="button" aria-pressed={filters.maker === m} title={`Models from ${m}`} onClick={() => set({ maker: filters.maker === m ? undefined : m })}><Maker name={m} maker={m} size={30} /><span>{m}</span></button>)}</div>
      {searching && <div className="store-head"><Button small aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Fewer choices' : 'More choices'}</Button></div>}
      {searching && more && <>
        <Row title="Runs well here" text="Only those that write at a good pace on this computer."><Switch label="Runs well here" on={!!filters.well} onChange={(well) => set({ well })} /></Row>
        <Row title="Free for everything" text="The licence allows work and business too."><Switch label="Free for everything" on={!!filters.free} onChange={(free) => set({ free })} /></Row>
        <Row title="Changed copies" text="Models somebody took from others and trained further or mixed."><Switch label="Changed copies" on={!!filters.changed} onChange={(changed) => set({ changed })} /></Row>
        <Row title="At most"><select className="field" aria-label="At most" value={filters.most ?? ''} onChange={(e) => set({ most: Number(e.target.value) || undefined })}><option value="">Any size</option>{[4, 8, 16, 32].map((g) => <option key={g} value={g * 2 ** 30}>{g} GB</option>)}</select></Row>
        <Row title="Which first"><Choice name="order" value={filters.order ?? 'right'} onChange={(order) => set({ order: order === 'right' ? undefined : order })} options={[{ value: 'right', label: 'Best match' }, { value: 'new', label: 'New' }, { value: 'used', label: 'Popular' }, { value: 'small', label: 'Small' }]} /></Row>
      </>}
      {searching ? <section aria-busy={busy}>
        {problem && <div className="shop-state"><p>{problem}</p><Button small onClick={() => void look({})}>Try again</Button></div>}
        {cards && <Cards all={cards} />}
        {busy && <Coming words="Searching. Only your words go to Hugging Face, nothing about you." />}
        {!problem && !busy && cards?.length === 0 && <p className="shop-state soft">No matching models are available. Try fewer words, or only the name of the model.</p>}
        {next && !busy && <Button small look="quiet" onClick={() => void look({}, true)}>Show more</Button>}
      </section> : <>
        {!!front?.newer.length && <Shelf title="Newer than yours">{front.newer.map((n) => <Card key={n.modelId} card={{ ...n.card, why: n.what === 'file' ? `A better file of ${n.name}` : `Follows ${n.name}` }} />)}</Shelf>}
        {right.map(row)}
        {newest.map(row)}
        {shown.length > 0 && <Shelf title="Checked for this app" side={checked.length > shown.length || all ? <Button small look="quiet" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${checked.length}`}</Button> : undefined}>{shown.map((m) => <Own key={m.id} m={m} fit={fits[m.id]} first={best[0] === m.id} />)}</Shelf>}
        {others.map(row)}
        {front?.looking && !front.rows.some((r) => r.cards.length) && <Coming words="Looking what is new" />}
        {front?.problem && <p className="shop-state soft">{front.problem}</p>}
        <Trials />
      </>}
      {atDesk() && <>
        <div className="store-gap" />
        <Ways all={[
          { icon: 'layers', title: 'From other programs', text: 'Ollama, LM Studio, Jan and others. Their models can be used here too.', go: () => into('bring') },
          { icon: 'cloud', title: 'Models elsewhere', text: 'At a company, or on a server of your own. What you write goes there.', go: () => go('connections') },
        ]} />
        <AddOwn text="A GGUF file, or a folder that holds some. The files stay where they are." pick={[{ label: 'Choose a file', what: 'model' }, { label: 'Choose a folder', what: 'folder' }]} take={async (path) => { await client.ask('models.add', { path }); await refreshModels() }} />
        {settings && <Row title="Where models are kept" text={settings.modelsFolder}><Button small onClick={() => void attempt(async () => { const f = await window.bridge.pick('folder'); if (f) await saveSettings({ modelsFolder: f }) })}>Change</Button></Row>}
      </>}
      {!engines.installed.length && <EngineRow />}
    </Page>
  )
}
function useFits(catalog: ModelSpec[]): Record<string, Fit> {
  const settings = useApp((s) => s.settings), [fits, setFits] = useState<Record<string, Fit>>({})
  useEffect(() => { void attempt(async () => setFits(Object.fromEntries((await Promise.all(catalog.map((m) => client.ask('tuning.fit', { modelId: m.id })))).map((f) => [f.modelId, f])))) }, [catalog, settings])
  return fits
}
/** Cards that are on their way: they move from the first moment on, in the shape of what comes. */
const Coming = ({ words }: { words: string }): ReactNode => <div className="shop-coming" role="status"><p className="soft">{words}</p><div className="shop-cards" aria-hidden="true">{[0, 1, 2, 3, 4, 5].map((i) => <i key={i} style={{ animationDelay: `${i * 0.12}s` }} />)}</div></div>
const Cards = ({ all }: { all: ShopCard[] }): ReactNode => <div className="shop-cards">{all.map((c) => <Card key={c.key} card={c} />)}</div>

const weight = (m: ModelSpec): number => m.files.reduce((n, f) => n + f.bytes, 0)
/** One of the app's own list. */
function Own({ m, fit, first }: { m: ModelSpec; fit: Fit | undefined; first: boolean }): ReactNode {
  return <Plate name={m.name} maker={m.maker} mark={first ? 'Best for this computer' : undefined} good={m.strengths} text={m.summary} size={bytes(weight(m))} pace={fit ? (fit.placement === 'none' ? RUNS.none : words(fit.speed.write)) : ''} download={useApp((s) => s.downloads[m.id])} installed={false} onOpen={() => into(`own:${m.id}`)} onGet={() => client.ask('downloads.start', { modelId: m.id })} />
}
/** One found on Hugging Face. */
function Card({ card: c }: { card: ShopCard }): ReactNode {
  const id = useFetched((s) => s[c.key]), download = useApp((s) => (id ? s.downloads[id] : undefined)), n = c.numbers, here = useApp((s) => !!id && s.models.some((m) => m.id === id))
  const open = (): void => into(`${encodeURIComponent(c.repo)}`)
  const get = async (): Promise<void> => {
    const p = await client.ask('shop.page', { repo: c.repo }), o = p.options.find((x) => x.id === p.best)
    if (!o) { notify('No size of it runs well here. Its page says more.'); return open() }
    useFetched.setState({ [c.key]: o.downloadId }); await client.ask('downloads.start', { shop: wantedOf(p, o) })
  }
  const pace = n ? (n.runs === 'none' ? RUNS.none : n.write ? `${n.from === 'measured' ? '' : 'about '}${words(n.write)}` : RUNS[n.runs]) : ''
  const k = c.compatibility
  const newer = k?.state === 'newer' ? k : null
  return <Plate name={c.name} maker={c.maker} good={c.good} newer={newer?.bytes} mark={newer ? 'Needs a newer engine' : undefined} text={c.clash ?? (newer ? 'A new kind of model. Your engine cannot run it yet.' : k?.state === 'maybe' ? 'It is tried with a short chat before your chats offer it.' : c.why ?? '')} size={n ? bytes(n.bytes) : ''} pace={pace} download={download} installed={c.installed || here} locked={c.gated || c.starts === false || n?.runs === 'none'} onOpen={open} onGet={get} />
}

/** The page of a model from the app's own list. */
function Checked({ id }: { id: string }): ReactNode {
  const { catalog, hardware } = useParts('catalog', 'hardware'), one = useMemo(() => catalog.filter((x) => x.id === id), [catalog, id]), fit = useFits(one)[id], m = one[0]
  if (!m) return <Page title="The store"><p className="soft">This model is not in the list any more.</p></Page>
  return (
    <Page title={m.name} sign={<Maker name={m.name} maker={m.maker} size={44} />} lead={m.summary}>
      <Able of={m.strengths} />
      <InOut pictures={m.pictures} />
      <Facts all={[
        { name: 'Maker', is: <><MakerSign maker={m.maker} />{m.maker}</> },
        { name: 'Download', is: bytes(weight(m)), note: m.quant },
        fit && { name: 'Speed here', is: fit.placement === 'none' ? RUNS.none : words(fit.speed.write), note: fit.summary },
        fit && { name: 'Runs', is: RUNS[fit.placement] },
        { name: 'Size of the model', is: `${m.paramsB} billion values`, note: 'More values know more and need more memory of this computer' },
        { name: 'Remembers', is: pages(m.contextMax), note: `${size(m.contextMax)} tokens at most` },
        { name: 'Licence', is: <a href={m.license.url} target="_blank" rel="noreferrer">{m.license.name}</a>, note: m.license.commercialUse ? 'Free for commercial use too' : 'Not for commercial use' },
        { name: 'From', is: <a href={m.source.url} target="_blank" rel="noreferrer">Hugging Face</a> },
      ]} />
      {fit && hardware && fit.placement !== 'none' && <MemoryMap fit={fit} hardware={hardware} />}
      <div className="shop-cards one"><Own m={m} fit={fit} first={false} /></div>
    </Page>
  )
}

const PROGRAMS: { id: OtherProgram; name: string }[] = [{ id: 'ollama', name: 'Ollama' }, { id: 'lmstudio', name: 'LM Studio' }, { id: 'jan', name: 'Jan' }, { id: 'gpt4all', name: 'GPT4All' }, { id: 'huggingface', name: 'Hugging Face' }, { id: 'llamacpp', name: 'llama.cpp' }]
/** Models that other programs fetched. The app looks only where somebody clicks, and only in the known place of that program. */
function Bring(): ReactNode {
  const [found, setFound] = useState<Partial<Record<OtherProgram, FoundModel[] | 'looking'>>>({}), [busy, setBusy] = useState<string | null>(null)
  const seek = (p: OtherProgram): void => { setFound((f) => ({ ...f, [p]: 'looking' })); void attempt(async () => { const all = await client.ask('bring.look', { program: p }); setFound((f) => ({ ...f, [p]: all })); return true }).then((ok) => { if (!ok) setFound(({ [p]: _, ...f }) => f) }) }
  const take = (p: OtherProgram, id: string, way: BringWay): void => { setBusy(id); void attempt(async () => { await client.ask('bring.take', { id, way }); await refreshModels(); const all = await client.ask('bring.look', { program: p }); setFound((f) => ({ ...f, [p]: all })) }).finally(() => setBusy(null)) }
  return (
    <Page title="From other programs" lead="The app looks only after your click, and only in the place where that program keeps its models.">
      <div className="ways small adds">{PROGRAMS.map((p) => { const all = found[p.id], some = Array.isArray(all) && all.length > 0; return (
        <div key={p.id} className={`add ${some ? 'open' : ''}`}>
          <button type="button" className="way" disabled={all === 'looking'} title={all ? 'Look again' : 'Look for models there'} onClick={() => seek(p.id)}>{all === 'looking' ? <Ring size={28} label={`Looking in ${p.name}`} /> : <Maker name={p.name} maker={p.name} size={28} />}<span><b>{p.name}</b><small aria-live="polite">{all === 'looking' ? 'Looking' : !all ? '' : some ? `${all.length} ${all.length === 1 ? 'model' : 'models'} found` : 'Nothing was found.'}</small></span></button>
          {some && <ul className="brought">{all.map((m) => (
          <li key={m.id}><div><b>{m.name}</b><span>{[bytes(m.bytes), m.quant, m.problem ?? m.warning].filter(Boolean).join(', ')}</span></div>
            {m.here ? <span className="soft">Is here</span> : !m.problem && <div className="row-side"><Button small disabled={!!busy} title={m.canLink ? 'It takes no extra room, and it stays when the other program deletes its own' : 'It stays where it is. When the other program deletes it, it is gone here too'} onClick={() => take(p.id, m.id, m.canLink ? 'link' : 'there')}>{busy === m.id ? 'One moment' : 'Use it'}</Button><Button small look="quiet" disabled={!!busy} title="A file of its own, which takes the room a second time" onClick={() => take(p.id, m.id, 'copy')}>Copy it</Button></div>}</li>))}</ul>}
        </div>) })}</div>
    </Page>
  )
}
