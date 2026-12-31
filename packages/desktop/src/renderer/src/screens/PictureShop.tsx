import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { NEWER_PROGRAM, type Download, type DrawModel, type DrawOfferFile, type DrawState, type Lora, type LoraOffer } from '@app/shared'
import { client } from '../lib/client.ts'
import { drawWithModel, loadDraw, readyModel, setForm, tellDraw, turn, useDraw } from '../lib/draw.ts'
import { pictureOf } from '../lib/files.ts'
import { bytes, wrong } from '../lib/format.ts'
import { shownFor, smaller } from '../lib/examples.ts'
import { attempt, go, into, newChat, up, useApp } from '../lib/store.ts'
import { AddOwn } from '../ui/AddOwn.tsx'
import { Button, Page, Sure } from '../ui/basics.tsx'
import { Maker } from '../ui/Maker.tsx'
import { Plate, Shelf } from '../ui/Plate.tsx'
import { Slide } from '../ui/Slide.tsx'
import { Facts } from '../ui/Specs.tsx'
import './loras.css'

/** Everything for pictures: the models that draw, each with a page of its own, where the LoRAs for it are. */
export function PictureShop(): ReactNode {
  const { state, form } = useDraw(), at = useApp((s) => s.deep), [typed, setTyped] = useState(''), [words, setWords] = useState('')
  const [online, setOnline] = useState<DrawModel[]>([]), [cursor, setCursor] = useState<string | null>(null)
  const [problem, setProblem] = useState(''), [busy, setBusy] = useState(false), searchId = useRef(0)
  const [detail, setDetail] = useState<DrawModel | null>(null)
  const detailId = at?.split(/#|\//)[0]
  useEffect(() => {
    if (!detailId) return
    let here = true
    client.ask('draw.models.open', { id: detailId }).then((model) => { if (here) setDetail(model) }, () => {})
    return () => { here = false }
  }, [detailId])
  const canBrowse = Boolean(state?.program)
  const search = (text: string, next?: string): (() => void) => {
    const run = ++searchId.current
    setBusy(true); setProblem('')
    client.ask('draw.models.page', { text, next }).then((page) => {
      if (searchId.current !== run) return
      setOnline((before) => next ? [...before, ...page.offers.filter((m) => !before.some((old) => old.id === m.id))] : page.offers)
      setCursor(page.next); setProblem(page.notice ?? '')
    }, (e: unknown) => { if (searchId.current === run) setProblem(wrong(e)) }).finally(() => { if (searchId.current === run) setBusy(false) })
    return () => { if (searchId.current === run) searchId.current++ }
  }
  useEffect(() => { if (!state) void loadDraw() }, [])
  useEffect(() => { if (canBrowse) return search(words) }, [words, canBrowse])
  if (!state) return <Page><p className="soft" role="status">Looking for the models that draw.</p></Page>
  const using = readyModel(state, form.modelId)?.id
  const [id = '', part, lora] = at ? at.split(/#|\//) : []
  const one = state.models.find((m) => m.id === id) ?? online.find((m) => m.id === id) ?? (detail?.id === id ? detail : null)
  if (one) return lora ? <LoraPage key={at} model={one} id={decodeURIComponent(lora)} state={state} /> : <ModelDraws key={one.id} model={one} state={state} using={using} loras={part === 'loras'} />
  const want = words.toLowerCase().split(/\s+/).filter(Boolean)
  const remoteIds = new Set(online.map((m) => m.id))
  const local = state.models.filter((m) => !remoteIds.has(m.id) && want.every((w) => `${m.name} ${m.good?.join(' ') ?? ''} ${m.about} ${m.maker?.name ?? ''}`.toLowerCase().includes(w)))
  const all = [...online.map((m) => state.models.find((s) => s.id === m.id) ?? m), ...local]
  // What is here or on its way stands first, and the one in use before all.
  const mine = all.filter((m) => m.state !== 'missing' || m.own).sort((a, b) => Number(b.id === using) - Number(a.id === using)), rest = all.filter((m) => !mine.includes(m))
  const ready = rest.filter((m) => !m.unavailable && m.recipe), later = rest.filter((m) => !m.unavailable && !m.recipe), no = rest.filter((m) => m.unavailable)
  return (
    <Page>
      <Search label="Search the models that draw" value={typed} onChange={(v) => { setTyped(v); if (!v) setWords('') }} onSubmit={() => setWords(typed.trim())} />
      {problem && <p className="shop-state failed" role="status">{problem} <Button small onClick={() => search(words)}>Look again</Button></p>}
      {!state.program ? <p className="shop-state soft">There is no program that draws pictures on this computer.</p> : <>
        {([['On this computer', mine], ['Ready to download', ready], ['Open one to see if it fits', later], ['Not for this computer', no]] as const).map(([title, some]) => some.length > 0 &&
          <Shelf key={title} title={title}>{some.map((m) => <DrawCard key={m.id} m={m} state={state} using={using} />)}</Shelf>)}
        {busy && !ready.length && <p className="shop-state soft" role="status">Looking for more models.</p>}
        {!busy && !problem && !all.length && <p className="shop-state soft">No matching picture models are available.</p>}
        {cursor && !problem && <Further key={cursor} label="More models" busy={busy} go={() => search(words, cursor)} />}
      </>}
      <AddOwn text="A .safetensors or .gguf file that draws. It stays where it is." pick={[{ label: 'Choose a file', what: 'weights' }]} take={async (path) => { const m = await client.ask('draw.model', { path }); useDraw.setState({ state: await client.ask('draw.get') }); into(m.id) }} />
    </Page>
  )
}

/** The next page comes when the end of this one is reached. It stays a button, for a keyboard and for when that didn't work. */
function Further({ label, busy, go }: { label: string; busy: boolean; go: () => void }): ReactNode {
  const box = useRef<HTMLDivElement>(null), run = useRef(go)
  run.current = go
  useEffect(() => {
    if (busy) return
    const eye = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { eye.disconnect(); run.current() } }, { rootMargin: '200px' })
    eye.observe(box.current!)
    return () => eye.disconnect()
  }, [])
  return <div ref={box} className="further"><Button disabled={busy} onClick={go}>{label}</Button></div>
}

const Search = ({ label, value, onChange, onSubmit }: { label: string; value: string; onChange: (v: string) => void; onSubmit: () => void }): ReactNode => (
  <form className="shop-search" role="search" onSubmit={(e) => { e.preventDefault(); onSubmit() }}>
    <input type="search" className="field" aria-label={label} placeholder={label} maxLength={100} value={value} onChange={(e) => onChange(e.target.value)} />
    <Button type="submit" disabled={!value.trim()}>Search</Button>
  </form>
)

/** What has to be fetched: the model, and the program that draws as long as it isn't here. */
const toFetch = (m: DrawModel, state: DrawState): number => m.bytes + (state.program && state.program.state !== 'here' ? state.program.bytes : 0)
/** The download of the one that is coming, in the shape a card understands. */
function coming(m: DrawModel, state: DrawState): Download | undefined {
  const c = state.coming
  if (m.state !== 'coming') return undefined
  return { id: m.id, label: m.name, kind: 'model', state: c?.state ?? 'waiting', bytes: c?.bytes ?? 0, totalBytes: c?.of ?? toFetch(m, state), bytesPerSecond: c?.speed ?? 0, ...(c?.error ? { error: c.error } : {}) }
}
const fetchModel = async (id: string, fileId?: string): Promise<void> => { useDraw.setState({ state: await client.ask('draw.fetch', { modelId: id, fileId }) }) }
const holdModel = async (runs: boolean, id: string): Promise<void> => { useDraw.setState({ state: runs ? await client.ask('draw.pause', { on: true }) : await client.ask('draw.fetch', { modelId: id }) }) }

/** The pictures of a model: the newest the user drew with it, else those it comes with. */
function usePictures(m: DrawModel, state: DrawState): string[] {
  const mine = state.drawn.find((d) => d.wish.modelId === m.id)?.file, [src, setSrc] = useState<string | null>(null)
  useEffect(() => { let here = true; setSrc(null); if (mine) pictureOf(mine).then((s) => { if (here) setSrc(s) }, () => {}); return () => { here = false } }, [mine?.id])
  const others = [...shownFor(m), ...(m.pictures ?? [])]
  return src ? [src, ...others] : others
}

/** Where a maker shows no picture: light in the colour of the app, set by the name, so every card has its own. */
function Blank({ name }: { name: string }): ReactNode {
  let n = 7
  for (const c of name) n = (n * 31 + c.charCodeAt(0)) >>> 0
  const of = (from: number, to: number, by: number): number => from + ((n >>> by) % 1000) / 1000 * (to - from)
  return <span className="card-blank" style={{ '--x': `${of(12, 88, 0)}%`, '--y': `${of(20, 95, 5)}%`, '--x2': `${of(5, 95, 10)}%`, '--y2': `${of(0, 70, 15)}%`, '--turn': `${of(0, 360, 3)}deg` } as CSSProperties}>{name[0]}</span>
}

/** The large picture on top of a card. Several change slowly while the mouse is on it. */
function Top({ all, name, onOpen }: { all: string[]; name: string; onOpen: () => void }): ReactNode {
  const [at, setAt] = useState(0), timer = useRef<number>(undefined)
  const rest = (): void => { window.clearInterval(timer.current); setAt(0) }
  const run = (): void => { if (all.length > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches) timer.current = window.setInterval(() => setAt((n) => (n + 1) % all.length), 1_600) }
  useEffect(() => rest, [])
  // The name below opens the same page, so the keyboard passes the picture by.
  return <button type="button" className="card-top" tabIndex={-1} aria-hidden="true" onClick={onOpen} onPointerEnter={run} onPointerLeave={rest}>{all.length ? <img src={all[at % all.length]} alt="" /> : <Blank name={name} />}</button>
}

const sign = (m: DrawModel, size: number): ReactNode => <Maker name={m.maker?.logo ?? m.name} maker={m.maker?.name} size={size} />

function FileChoice({ files, value, onChange, label, defaultFile }: { defaultFile?: boolean; files?: DrawOfferFile[]; value?: string; onChange: (id: string | undefined) => void; label: string }): ReactNode {
  if (!files || files.length < 2) return null
  return <label>{label} <select className="field" value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
    <option value="">{defaultFile ? `Recommended: ${files[0]!.name}` : 'Choose a file'}</option>
    {files.map((f) => <option key={f.id} value={f.id}>{f.name}{f.bytes ? ` (${bytes(f.bytes)})` : ''}{f.fits === 'no' ? ', does not fit' : ''}</option>)}
  </select></label>
}

const toProgram = (): void => go('computer', 'pictures-program')

function DrawCard({ m, state, using }: { m: DrawModel; state: DrawState; using: string | undefined }): ReactNode {
  const pictures = usePictures(m, state), open = (): void => into(m.id), here = m.state === 'here'
  return <Plate name={m.name} under={m.maker?.name ?? (m.own ? 'Your own file' : '')} face={sign(m, 30)} top={pictures.length || !m.repo || m.gated ? <Top all={pictures} name={m.name} onOpen={open} /> : <OfferTop model id={m.id} name={m.name} onOpen={open} />} tags={m.good} locked={!!m.unavailable}
    size={here || !m.bytes ? '' : bytes(toFetch(m, state))} download={coming(m, state)} installed={here || m.unavailable === NEWER_PROGRAM} hold={(runs) => holdModel(runs, m.id)}
    end={m.unavailable === NEWER_PROGRAM ? <Button small onClick={toProgram}>Update program</Button> : m.id === using ? <span className="used-now">In use</span> : <Button small onClick={() => drawWithModel(m)}>Choose</Button>} onOpen={open} onGet={async () => { if (state.models.some((s) => s.id === m.id) && !m.own) await fetchModel(m.id); else open() }} />
}

/** What each file of a model is for, in plain words. */
const ROLES: Record<string, string> = { model: 'The model', diffusion_model: 'The model', llm: 'Reads your words', clip_l: 'Reads your words', clip_g: 'Reads your words', t5xxl: 'Reads your words', vae: 'Turns it into colours' }
const FITS = { yes: 'It fits', slow: 'It fits, but it is slow', no: 'Too big for it' } as const
const ASKED = { tags: 'Ask it in single words with commas, like this: red fox, deep snow, side view.', sentences: 'Ask it in whole sentences, like this: A red fox in deep snow, seen from the side.' } as const

/** The page of one model that draws: about it, and the LoRAs that fit it. */
function ModelDraws({ model, state, using, loras }: { model: DrawModel; state: DrawState; using: string | undefined; loras: boolean }): ReactNode {
  const [detail, setDetail] = useState<DrawModel | null>(null), [problem, setProblem] = useState('')
  const [fileId, chooseFile] = useState<string>(), [loading, setLoading] = useState(false)
  const stored = state.models.some((m) => m.id === model.id), m = stored ? model : detail ?? model
  const pictures = usePictures(m, state), [large, setLarge] = useState<number | null>(null), c = state.coming, n = m.needs, here = m.state === 'here'
  useEffect(() => {
    if (stored || m.gated) return
    let active = true
    setProblem(''); setLoading(true)
    client.ask('draw.models.open', { id: model.id, fileId }).then((next) => {
      if (active) setDetail(next)
    }, (e: unknown) => { if (active) setProblem(wrong(e)) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [model.id, stored, fileId])
  const how = n ? (n.measured ? 'Measured on this computer' : 'Worked out') : ''
  return (
    <Page title={m.name} sign={sign(m, 44)} lead={m.id === using ? 'Your pictures are drawn with it.' : undefined}>
      <div className="page-tabs" role="tablist" aria-label={m.name}>
        <button type="button" role="tab" aria-selected={!loras} onClick={() => into(m.id)}>About</button>
        <button type="button" role="tab" disabled={!m.lora} aria-selected={loras} onClick={() => into(`${m.id}#loras`)}>LoRAs</button>
      </div>
      {loras ? <LorasFor model={m} state={state} /> : <>
        {pictures.length > 0 && <div className="drawn-row">{pictures.map((src, i) => <button key={src} type="button" aria-pressed={large === i} aria-label={large === i ? 'Make it small' : `Look at picture ${i + 1}`} className={large === i ? 'large' : ''} onClick={() => setLarge(large === i ? null : i)}><img src={src} alt="" /></button>)}</div>}
        {!!m.good?.length && <div className="able">{m.good.map((g) => <span key={g}>{g}</span>)}</div>}
        {m.about && <p>{m.about}</p>}
        {problem && <p className="failed" role="status">{problem}</p>}
        {m.unavailable && <p className="soft">{m.unavailable}</p>}
        {m.unavailable === NEWER_PROGRAM && <Button small look="main" onClick={toProgram}>The picture program</Button>}
        {!stored && <FileChoice defaultFile files={m.files} value={fileId} onChange={chooseFile} label="Model file" />}
        {m.own && m.parts?.filter((p) => !p.here && p.role !== 'model' && p.role !== 'diffusion_model').map((p) =>
          <Button key={p.role} onClick={() => void attempt(async () => {
            const path = await window.bridge.pick('picture-part')
            if (!path) return
            const next = await client.ask('draw.model.part', { id: m.id, role: p.role, path })
            useDraw.setState((current) => ({ state: current.state && { ...current.state, models: current.state.models.map((item) => item.id === next.id ? next : item) } }))
          })}>Choose {p.role === 'llm' ? 'text encoder' : p.role === 'vae' ? 'VAE' : p.role.replaceAll('_', ' ')}</Button>)}
        {!!m.parts?.length && <Facts all={m.parts.map((part) => ({ name: ROLES[part.role] ?? part.role.replaceAll('_', ' '), is: part.name || 'Needed', note: part.bytes ? bytes(part.bytes) : undefined }))} />}
        {!pictures.length && m.repo && !m.gated && <div className="drawn-row one"><OfferTop model id={m.id} name={m.name} onOpen={() => {}} /></div>}
        <h2 className="part">What it needs on this computer</h2>
        {!!n && <p className="soft">{n.measured ? 'Measured on this computer.' : 'Worked out from its size, not measured here.'}</p>}
        <Facts all={[
          m.bytes > 0 && { name: 'Room on the disk', is: bytes(n?.disk ?? toFetch(m, state)), ...(how ? { note: how } : {}) },
          n?.card != null && { name: 'Memory of the graphics card', is: bytes(n.card), note: how },
          n?.ram != null && { name: 'Working memory', is: bytes(n.ram), note: how },
          n?.seconds != null && { name: 'One picture', is: `${Math.round(n.seconds)} seconds`, note: how },
          !!n?.fits && { name: 'On this computer', is: FITS[n.fits], note: how },
          !!m.license && { name: 'Licence', is: <a href={m.license.url} target="_blank" rel="noreferrer">{m.license.name}</a>, },
          !!m.maker && { name: 'Made by', is: m.maker.name },
        ]} />
        {!!m.asks && <p>{ASKED[m.asks]}</p>}
        {!!m.license && /RAIL/i.test(m.license.name) && <p className="soft">Its licence lets you use it for free, with rules about what you may make with it.</p>}
        <div className="model-actions">
          {here ? <>
            {m.own && state.program && state.program.state !== 'here'
              ? <Button look="main" disabled={state.program.state === 'coming'} onClick={() => void attempt(() => fetchModel(m.id))}>Get the picture program</Button>
              : m.id === using ? <span className="used-now">In use</span> : <Button look="main" onClick={() => drawWithModel(m)}>Choose</Button>}
            <Sure label="Delete" yes="Delete it" say={m.own ? 'Your own file stays.' : 'You can get it again.'} onYes={() => { tellDraw(() => client.ask('draw.model.remove', { id: m.id })); up() }} />
          </> : m.state === 'coming' ? <>
            <span role="status">{c?.state === 'failed' ? c.error ?? 'It didn’t come.' : c ? `${Math.floor((c.bytes / Math.max(1, c.of)) * 100)}% is here` : 'Coming'}</span>
            {c && <Button onClick={() => void holdModel(c.state === 'running', m.id)}>{c.state === 'running' ? 'Hold' : 'Go on'}</Button>}
          </> : m.gated && m.page ? <a href={m.page} target="_blank" rel="noreferrer">Open Hugging Face</a>
          : m.own && m.parts?.some((p) => !p.here && p.canFetch) ? <Button look="main" onClick={() => void attempt(() => fetchModel(m.id))}>Get missing parts</Button>
          : !m.unavailable && <Button look="main" disabled={loading || (!stored && (!detail || !!problem)) || !!c && c.state !== 'failed'} onClick={() => void attempt(() => fetchModel(m.id, fileId))}>Get it{m.bytes ? `, ${bytes(toFetch(m, state))}` : ''}</Button>}
        </div>
      </>}
    </Page>
  )
}

/** The answer of the shop for one kind and one word, kept while somebody reads a page of a LoRA and comes back. */
const seen = new Map<string, LoraOffer[]>()
function useOffers(modelId: string, text: string) {
  const key = `${modelId} ${text}`, [found, setFound] = useState<LoraOffer[] | null>(seen.get(key) ?? null), [problem, setProblem] = useState('')
  const [next, setNext] = useState<string | null>(null), [loading, setLoading] = useState(false), current = useRef(0)
  const read = (cursor?: string): (() => void) => {
    const run = ++current.current
    setProblem(''); setLoading(true)
    client.ask('draw.loras.page', { modelId, text, next: cursor }).then((page) => {
      if (current.current !== run) return
      const offers = cursor ? [...(found ?? []), ...page.offers] : page.offers
      seen.set(key, offers); setFound(offers); setNext(page.next); setProblem(page.notice ?? '')
    }, (e: unknown) => { if (current.current === run) setProblem(wrong(e)) }).finally(() => { if (current.current === run) setLoading(false) })
    return () => { if (current.current === run) current.current++ }
  }
  useEffect(() => read(), [key])
  return { found, problem, next, loading, read }
}
const fitting = (all: Lora[], m: DrawModel): Lora[] => all.filter((l) => !l.recipe || l.recipe === m.recipe)

function LorasFor({ model: m, state }: { model: DrawModel; state: DrawState }): ReactNode {
  const [typed, setTyped] = useState(''), [text, setText] = useState(''), { found, problem, next, loading, read } = useOffers(m.id, text)
  const want = text.toLowerCase(), mine = fitting(state.loras, m).filter((l) => !want || `${l.name} ${l.words.join(' ')}`.toLowerCase().includes(want))
  const open = (id: string): void => into(`${m.id}#loras/${encodeURIComponent(id)}`)
  const fresh = found?.filter((o) => !state.loras.some((l) => l.from?.id === o.id))
  return (
    <>
      <Search label="Search for a style or a thing" value={typed} onChange={(v) => { setTyped(v); if (!v) setText('') }} onSubmit={() => setText(typed.trim())} />
      {mine.length > 0 && <Shelf title="On this computer">{mine.map((l) => <Plate key={l.id} name={l.name} face={null} top={<OfferTop id={l.from?.id} name={l.name} onOpen={() => open(l.id)} />} under={l.words.join(', ')} installed end={<Button small disabled={!!l.unavailable} onClick={() => drawWith(m, l)}>Draw with it</Button>} onOpen={() => open(l.id)} onGet={async () => {}} />)}</Shelf>}
      {problem && <p className="shop-state failed" role="status">{problem} <Button small onClick={() => read()}>Look again</Button></p>}
      {loading && !fresh?.length && <p className="shop-state soft" role="status">Looking for LoRAs.</p>}
      {!loading && !problem && fresh?.length === 0 && <p className="shop-state soft">No matching LoRAs are available.</p>}
      {!!fresh?.length && <Shelf title="To get">{fresh.map((o) => <Offered key={o.id} o={o} state={state} onOpen={() => open(o.id)} />)}</Shelf>}
      {next && !problem && <Further key={next} label="More LoRAs" busy={loading} go={() => read(next)} />}
      <p className="soft fine">What you search for goes to Hugging Face.</p>
      <AddOwn text="A LoRA as a .safetensors file." pick={[{ label: 'Choose a file', what: 'lora' }]} take={async (path) => {
        const l = await client.ask('draw.lora', { path })
        await loadDraw()
        if (l.kind && l.kind !== m.kind) throw new Error('This LoRA is made for another kind of model. It is with that model’s LoRAs now.')
      }} />
    </>
  )
}
const drawWith = (m: DrawModel, l: Lora): void => { drawWithModel(m); setForm({ loras: { ...useDraw.getState().form.loras, [l.id]: useDraw.getState().form.loras[l.id] ?? 0.8 } }); newChat(); turn('new') }

function Offered({ o, state, onOpen }: { o: LoraOffer; state: DrawState; onOpen: () => void }): ReactNode {
  const now = state.fetching.includes(o.id) ? state.coming : null
  const download: Download | undefined = state.fetching.includes(o.id) ? { id: o.id, label: o.name, kind: 'model', state: now?.state ?? 'waiting', bytes: now?.bytes ?? 0, totalBytes: now?.of ?? o.bytes, bytesPerSecond: now?.speed ?? 0, ...(now?.error ? { error: now.error } : {}) } : undefined
  const get = async (): Promise<void> => { useDraw.setState({ state: await client.ask('draw.loras.get', { id: o.id }) }) }
  return <Plate name={o.name} face={null} under={o.words.length ? o.words.join(', ') : `By ${o.by}`} top={<OfferTop id={o.picture ? o.id : undefined} name={o.name} onOpen={onOpen} />} size={o.bytes ? bytes(o.bytes) : ''} locked={!!o.gated} download={download}
    hold={async (runs) => { useDraw.setState({ state: runs ? await client.ask('draw.pause', { on: true }) : await client.ask('draw.loras.get', { id: o.id }) }) }} onOpen={onOpen} onGet={async () => { if (download) await get(); else onOpen() }} />
}

/** The picture of a LoRA, only fetched once it is on the screen. */
function OfferTop({ id, name, onOpen, model }: { model?: boolean; id: string | undefined; name: string; onOpen: () => void }): ReactNode {
  const box = useRef<HTMLButtonElement>(null), [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    if (!id) return
    let here = true
    setSrc(null)
    const eye = new IntersectionObserver(([e]) => { if (!e?.isIntersecting) return; eye.disconnect(); client.ask(model ? 'draw.models.look' : 'draw.loras.look', { id }).then((s) => s && smaller(s)).then((s) => { if (here) setSrc(s) }, () => {}) })
    eye.observe(box.current!)
    return () => { here = false; eye.disconnect() }
  }, [id, model])
  return <button ref={box} type="button" className="card-top" tabIndex={-1} aria-hidden="true" onClick={onOpen}>{src ? <img src={src} alt="" /> : <Blank name={name} />}</button>
}

/** The page of one LoRA: its picture, the words that wake it, and how strongly it is used. */
function LoraPage({ model: m, id, state }: { model: DrawModel; id: string; state: DrawState }): ReactNode {
  const mine = state.loras.find((l) => l.id === id || l.from?.id === id), listed = [...seen.values()].flat().find((o) => o.id === (mine?.from?.id ?? id))
  const [detail, setDetail] = useState<LoraOffer | null>(null), [fileId, choose] = useState<string>()
  const [problem, setProblem] = useState(''), [loading, setLoading] = useState(false)
  const offer = detail ?? listed
  useEffect(() => {
    if (mine) return
    let active = true
    setProblem(''); setLoading(true)
    client.ask('draw.loras.open', { id, fileId }).then((o) => { if (active) setDetail(o) }, (e: unknown) => {
      if (active) setProblem(wrong(e))
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [id, fileId, mine?.id])
  const form = useDraw((s) => s.form), name = mine?.name ?? offer?.name, words = mine?.words ?? offer?.words ?? [], from = mine?.from ? { url: mine.from.url, name: mine.from.license } : offer?.license
  if (!name) return <Page title="LoRA"><p className="soft">{problem || 'Looking for the LoRA.'}</p></Page>
  const strength = mine ? form.loras[mine.id] : undefined
  return (
    <Page title={name} lead={offer ? `By ${offer.by}, for ${m.name}.` : `For ${m.name}.`}>
      <div className="drawn-row one"><OfferTop id={offer?.picture || mine?.from ? (offer?.id ?? mine?.from?.id) : undefined} name={name} onOpen={() => {}} /></div>
      {problem && <p className="failed" role="status">{problem}</p>}
      {mine?.unavailable && <p className="soft">{mine.unavailable}</p>}
      {!mine && offer?.problem && <p className="soft">{offer.problem}</p>}
      {offer?.about && <p>{offer.about}</p>}
      {!mine && <FileChoice files={offer?.files} value={fileId} onChange={choose} label="LoRA file" />}
      <Facts all={[
        words.length > 0 && { name: 'Words that wake it', is: words.join(', ') },
        !!(mine?.bytes ?? offer?.bytes) && { name: 'Size', is: bytes(mine?.bytes ?? offer!.bytes) },
        !!from && { name: 'Licence', is: <a href={from.url} target="_blank" rel="noreferrer">{from.name}</a> },
      ]} />
      {mine && <Slide name="How strong it is used" say={strength === undefined ? 'Not used now' : `${Math.round(strength * 100)} of 100`} tip="How much it changes the picture" min={0} max={1.5} step={0.05} value={strength ?? 0} onChange={(v) => { const { [mine.id]: _, ...rest } = useDraw.getState().form.loras; setForm({ loras: v ? { ...rest, [mine.id]: v } : rest }) }} />}
      <div className="model-actions">
        {mine ? <>
          <Button look="main" disabled={!!mine.unavailable} onClick={() => drawWith(m, mine)}>Draw with it</Button>
          <Sure label="Delete" yes="Delete it" say={mine.from ? 'You can get it again.' : 'Your own file stays.'} onYes={() => { tellDraw(() => client.ask('draw.lora.remove', { id: mine.id })); up() }} />
        </> : offer?.gated ? <a href={offer.license.url} target="_blank" rel="noreferrer">Open Hugging Face</a>
          : offer?.model ? <Button look="main" onClick={() => into(offer.model!)}>Get it as a model</Button>
          : state.fetching.includes(fileId ? `${id}@${fileId}` : id) ? <span role="status">Coming</span>
          : <Button look="main" disabled={loading || !detail?.terms || !!problem || !detail?.bytes || detail?.fits === 'no'} onClick={() => tellDraw(() => client.ask('draw.loras.get', { id, fileId }))}>Get it</Button>}
      </div>
    </Page>
  )
}
