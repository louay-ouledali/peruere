import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { ChatFile, DrawModel, Drawn as DrawnOne, DrawState, Lora } from '@app/shared'
import { DRAW_LIMITS, DRAW_USUAL } from '@app/shared'
import { client } from '../lib/client.ts'
import { drawWithModel, FRESH, forChat, formOf, readyModel, setForm, tellDraw, useDraw, type Shape } from '../lib/draw.ts'
import { pictureOf, putBack } from '../lib/files.ts'
import { bytes, wrong } from '../lib/format.ts'
import { pulled, put } from '../lib/shelf.ts'
import { openSide } from '../lib/side.ts'
import { attempt, beginSession, go, notify, useApp } from '../lib/store.ts'
import { Button, Sure } from './basics.tsx'
import { saveAs } from './Files.tsx'
import { Icon } from './Icons.tsx'
import { Picks } from './Picks.tsx'
import { Pop } from './Pop.tsx'
import { Slide } from './Slide.tsx'
import './pictures.css'

/** The row of the message box while it is turned to pictures: the way back to writing, then who draws, the shape, the LoRAs and the few things one sets now and then. */
export function PictureBar({ words, onWords, onBack }: { words: string; onWords: (words: string) => void; onBack: () => void }): ReactNode {
  const { state, form } = useDraw(), model = readyModel(state, form.modelId), [all, setAll] = useState(false)
  if (!state) return null
  const here = state.models.filter((m) => m.state === 'here'), away = state.models.filter((m) => m.state === 'missing' && !m.own), fits = model ? state.loras.filter((l) => !l.unavailable && (!l.recipe || l.recipe === model.recipe)) : [], on = fits.filter((l) => form.loras[l.id] !== undefined)
  const own = (): void => void attempt(async () => { const path = await window.bridge.pick('weights'); if (path) { const m = await client.ask('draw.model', { path }); if (m.unavailable || state.program?.state !== 'here') go('loras', m.id); else drawWithModel(m) } })
  return <>
    <button type="button" className="pop-button picture-back" aria-label="Back to writing" title="Back to writing" onClick={onBack}><Icon name="picture" /><b>Picture</b><Icon name="close" /></button>
    {model && <>
      <Pop className="who" name="Who draws" wide={232} sign={null} says={{ show: <b>{model.name}</b>, read: `${model.name} draws. Choose another one` }}>
        {(close) => <><Picks name="Who draws" kind="pick" all={here.map((m) => ({ id: m.id, name: m.name, say: m.about, on: m.id === model.id, act: () => { drawWithModel(m); close() } }))} />
          <Picks name="More" kind="do" all={[...away.map((m) => ({ id: m.id, name: m.name, icon: 'download' as const, note: bytes(m.bytes), say: `${m.about} It is fetched when you press this.`, act: () => { tellDraw(() => client.ask('draw.fetch', { modelId: m.id })); close() } })), { id: 'own', name: 'A file of yours', icon: 'folder', say: 'A .safetensors or .gguf picture model file.', act: () => { close(); own() } }]} /></>}
      </Pop>
      <Pop className="shape" name="Shape" wide={148} sign={<Frame of={form.shape} />} says={{ show: null, read: `Shape: ${form.shape}. Change it` }}>
        {(close) => <Picks name="Shape" kind="pick" all={SHAPES.map((x) => ({ id: x.value, name: x.label, sign: <Frame of={x.value} />, say: '', on: form.shape === x.value, act: () => { setForm({ shape: x.value }); close() } }))} />}
      </Pop>
      <Pop className="loras" name="LoRAs" wide={244} sign={<Icon name="layers" />} says={{ show: <span>{on.length === 1 ? on[0]!.name : on.length ? `${on.length} LoRAs` : 'LoRAs'}</span>, read: 'LoRAs: small files that add a style, a person or a thing' }}>
        {(close) => <Loras fits={fits} on={on} model={model} words={words} onWords={onWords} onLeave={close} />}
      </Pop>
      <Pop className="modes" name="Settings of the picture" wide={232} sign={<Icon name="tune" />} says={{ show: null, read: 'Settings of the picture' }}>
        {(close) => <Details state={state} model={model} onAll={() => { close(); setAll(true) }} />}
      </Pop></>}
    <Drawn all={state.drawn} open={all} onClose={() => setAll(false)} onWords={onWords} />
  </>
}
/** The shape itself, drawn. */
const Frame = ({ of: s }: { of: Shape }): ReactNode => { const [w, h] = s === 'square' ? [14, 14] : s === 'wide' ? [18, 12] : [12, 18]; return <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x={12 - w / 2} y={12 - h / 2} width={w} height={h} rx="2.4" /></svg> }
/** Above the words, while there is nothing to draw with: what has to be fetched. Afterwards only what went wrong. */
export function PictureFirst(): ReactNode {
  const { state, form } = useDraw()
  if (!state) return null
  if (!readyModel(state, form.modelId)) return <Get state={state} />
  return !state.now && state.problem ? <p className="draw-problem" role="alert">{state.problem}</p> : null
}

/** Before the first one: what has to be fetched, and how much that is. */
function Get({ state }: { state: DrawState }): ReactNode {
  if (!state.program) return <p className="draw-problem">There is no program for pictures for this kind of computer yet.</p>
  return (
    <div className="draw-get">
      <p>First a model that draws has to come onto this computer. What you write and what it makes stay here.</p>
      {state.coming ? <Coming of={state.coming} /> : state.models.filter((m) => !m.own).map((m) => <Offer key={m.id} m={m} extra={state.program!.state === 'here' ? 0 : state.program!.bytes} />)}
    </div>
  )
}
function Offer({ m, extra }: { m: DrawModel; extra: number }): ReactNode {
  return <div className="draw-offer"><div><b>{m.name}</b><p>{m.about} {m.license && <a href={m.license.url} target="_blank" rel="noreferrer">{m.license.name}</a>}</p></div><Button small onClick={() => tellDraw(() => client.ask('draw.fetch', { modelId: m.id }))}>Get it, {bytes(m.bytes + extra)}</Button></div>
}
function Coming({ of: c }: { of: NonNullable<DrawState['coming']> }): ReactNode {
  return (
    <div className="draw-coming" role="status"><p>{c.state === 'failed' ? c.error ?? 'The download stopped.' : c.state === 'paused' ? 'Paused' : 'Downloading'}<span>{bytes(c.bytes)} of {bytes(c.of)}</span></p><Bar at={c.bytes / c.of} />
      <div className="ask-row"><Button small look="quiet" onClick={() => tellDraw(() => client.ask('draw.cancel'))}>Cancel</Button><Button small onClick={() => tellDraw(() => client.ask('draw.pause', { on: c.state === 'running' }))}>{c.state === 'running' ? 'Pause' : 'Go on'}</Button></div></div>
  )
}
const Bar = ({ at }: { at: number }): ReactNode => <div className="draw-bar"><i style={{ width: `${Math.round(Math.min(1, at) * 100)}%` }} /></div>

const SHAPES: { value: Shape; label: string }[] = [{ value: 'square', label: 'Square' }, { value: 'wide', label: 'Wide' }, { value: 'tall', label: 'Tall' }]
/** Each one is on or off. One that is on shows how strong it is, and the words that wake it. */
function Loras({ fits, on, model, words, onWords, onLeave }: { fits: Lora[]; on: Lora[]; model: DrawModel; words: string; onWords: (words: string) => void; onLeave: () => void }): ReactNode {
  const { form } = useDraw()
  const set = (id: string, n: number | null): void => { const { [id]: _, ...rest } = form.loras; setForm({ loras: n === null ? rest : { ...rest, [id]: n } }) }
  const add = (): void => void attempt(async () => { const path = await window.bridge.pick('lora'); if (!path) return; const l = await client.ask('draw.lora', { path }); if (l.unavailable) notify(l.unavailable); else if (l.recipe && l.recipe !== model.recipe) notify('It was made for another kind of model. It shows when such a model is chosen.'); else set(l.id, 0.8) })
  return <>
    {fits.length > 0 && <Picks name="LoRAs" kind="switch" all={fits.map((l) => ({ id: l.id, name: l.name, say: l.words.length ? `Its words: ${l.words.join(', ')}.` : '', on: on.includes(l), act: () => { if (on.includes(l)) set(l.id, null); else { set(l.id, 0.8); const w = l.words[0]; if (w && !words.toLowerCase().includes(w.toLowerCase())) onWords([words.trim(), w].filter(Boolean).join(', ')) } } }))} />}
    {on.length > 0 && <div className="pop-slide">{on.map((l) => <Slide key={l.id} name={on.length > 1 ? l.name : 'How strong'} value={form.loras[l.id]!} min={0} max={1.5} step={0.05} say={form.loras[l.id]!.toFixed(2)} onChange={(n) => set(l.id, n)} />)}</div>}
    <Picks name="More" kind="do" all={[{ id: 'shop', name: fits.length ? 'Find more' : 'Find LoRAs', icon: 'search', say: 'The shop, with free ones from the internet.', act: () => { onLeave(); go('loras', `${model.id}#loras`) } }, { id: 'file', name: 'Add a file', icon: 'folder', say: 'A .safetensors or .gguf file from this computer.', act: () => { onLeave(); add() } }]} />
  </>
}
/** First what one changes often. The rest is one press away, in the same small place. */
function Details({ state, model, onAll }: { state: DrawState; model: DrawModel; onAll: () => void }): ReactNode {
  const { form } = useDraw(), [fine, setFine] = useState(false)
  const defaults = model.defaults ?? DRAW_USUAL, steps = form.steps ?? defaults.steps, guidance = form.guidance ?? defaults.guidance
  const finer = model.finer?.fits === 'no' ? undefined : model.finer
  const finerCost = finer ? [
    finer.seconds === null ? 'Extra time unknown' : `About ${Math.max(1, Math.round(finer.seconds * steps / defaults.steps))} s extra`,
    finer.card === null ? finer.ram === null ? 'memory unknown' : `about ${bytes(finer.ram)} RAM` : `about ${bytes(finer.card)} VRAM at square size`,
    finer.fits === 'slow' ? 'may run partly in RAM' : '',
  ].filter(Boolean).join(', ') : ''
  if (fine) return <><div className="pop-slide">
    <Slide name="Steps" value={steps} min={DRAW_LIMITS.steps[0]} max={DRAW_LIMITS.steps[1]} step={1} say={String(steps)} tip="The model's default is used until you change it." onChange={(steps) => setForm({ steps })} />
    <input className="field" maxLength={2_000} value={form.not} aria-label="What shouldn’t be in it" placeholder="Not in it: blurry, text" onChange={(e) => setForm({ not: e.target.value })} />
    <input className="field" inputMode="numeric" maxLength={10} value={form.seed} aria-label="Number of the picture" placeholder="Number: by chance" title="The same number and the same words give the same picture" onChange={(e) => setForm({ seed: e.target.value.replace(/\D/g, '') })} />
  </div><Picks name="More" kind="do" all={[{ id: 'back', name: 'Back', icon: 'left', say: '', act: () => setFine(false) }, { id: 'reset', name: 'As it was at first', icon: 'again', say: 'Everything but the model and the picture it begins with.', act: () => setForm({ ...FRESH, modelId: form.modelId, from: form.from }) }]} /></>
  return <><div className="pop-slide">
    <Slide name="How many" value={form.count} min={1} max={4} step={1} say={String(form.count)} onChange={(count) => setForm({ count })} />
    {form.from ? <Slide name="May change" value={form.from.change} min={0.1} max={1} step={0.05} say={`${Math.round(form.from.change * 100)} %`} tip="How much of the first picture may change." onChange={(n) => setForm({ from: { ...form.from!, change: n } })} />
      : <Slide name="Guidance" value={guidance} min={1} max={20} step={0.5} say={String(guidance)} onChange={(guidance) => setForm({ guidance })} />}
  </div>{(model.faces || finer) && <Picks name="Refinement" kind="switch" all={[
    ...(model.faces ? [{ id: 'faces', name: 'Refine face', say: 'A new pass over the main face, at 1024 × 1024, blends back into the picture.', on: form.faces, act: () => setForm({ faces: !form.faces }) }] : []),
    ...(finer ? [{ id: 'finer', name: 'Finer', say: `Larger picture with a second pass. ${finerCost}.`, on: form.finer, act: () => setForm({ finer: !form.finer }) }] : []),
  ]} />}
  <Picks name="More" kind="do" all={[{ id: 'fine', name: 'Fine settings', icon: 'tune', say: 'Steps, what shouldn’t be in it, and the number of the picture.', act: () => setFine(true) }, ...(state.drawn.length ? [{ id: 'all', name: 'All you made', icon: 'picture' as const, say: '', act: onAll }] : [])]} /></>
}

/** The picture the next one begins from, in the message box, until it is left out. */
export function BeginsFrom(): ReactNode {
  const from = useDraw((s) => s.form.from)
  if (!from) return null
  return <p className="picture-on"><Thumb f={from.file} /><span>Begins from this picture</span><button type="button" className="icon-button small" aria-label="Leave it out" title="Leave it out" onClick={() => setForm({ from: null })}><Icon name="close" /></button></p>
}
function Thumb({ f, whole }: { f: ChatFile; whole?: boolean }): ReactNode {
  const [src, setSrc] = useState<string | null>(null), [no, setNo] = useState<string | null>(null)
  useEffect(() => { let on = true; pictureOf(f, whole).then((s) => { if (on) setSrc(s) }, (e: unknown) => { if (on) setNo(wrong(e)) }); return () => { on = false } }, [f.id, whole])
  return src ? <img src={src} alt={f.name.replace(/\.png$/, '')} draggable={false} /> : <span className="soft">{no}</span>
}
/** All pictures that were made, over the chat. */
function Drawn({ all, open, onClose, onWords }: { all: DrawnOne[]; open: boolean; onClose: () => void; onWords: (words: string) => void }): ReactNode {
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (open) { if (!box.current?.open) box.current?.showModal() } else box.current?.close() }, [open])
  return <dialog ref={box} className="draw-settings" aria-label="All you made" onClose={(e) => { if (e.target === box.current) onClose() }}>
    {open && <><header><h3>All you made</h3><button type="button" className="link" onClick={onClose}>Close</button></header><section className="draw">{all.length ? <Gallery all={all} onLeave={onClose} onWords={onWords} /> : <p className="soft">Nothing is left.</p>}</section></>}
  </dialog>
}
function Gallery({ all, onLeave, onWords }: { all: DrawnOne[]; onLeave: () => void; onWords: (words: string) => void }): ReactNode {
  const [on, setOn] = useState<string | null>(null), box = useRef<HTMLDialogElement>(null), d = all.find((x) => x.id === on), [many, setMany] = useState(24)
  useEffect(() => { if (d) { if (!box.current?.open) box.current?.showModal() } else box.current?.close() }, [d])
  const close = (): void => setOn(null)
  // The chat that is open gets a file of its own. Without one, a new chat begins.
  const into = (then: (chat: string, f: ChatFile) => void): void => void attempt(async () => { const s = useApp.getState(), chat = s.open ?? (await beginSession())?.id; if (!chat) return; const [f] = await forChat([d!.file], chat); then(chat, f!); close(); onLeave() })
  return (
    <div className="draw-all"><div>{all.slice(0, many).map((x) => <button key={x.id} type="button" title={x.wish.text} aria-label={`Show ${x.wish.text}`} {...pulled({ kind: 'pictures', files: [x.file] })} onClick={() => setOn(x.id)}><Thumb f={x.file} /></button>)}</div>{all.length > many && <button type="button" className="link" onClick={() => setMany(many + 48)}>Show more</button>}
      <dialog ref={box} className="draw-large" aria-label="The picture" onClose={close} onClick={(e) => { if (e.target === box.current) close() }}>{d && <div><Thumb f={d.file} whole />
        <aside><p>{d.wish.text}</p><dl><dt>Model</dt><dd>{d.model}</dd><dt>Size</dt><dd>{d.size?.width ?? d.wish.width} by {d.size?.height ?? d.wish.height}{d.wish.finer ? ' with Finer' : ''}</dd><dt>Steps</dt><dd>{d.wish.steps}</dd><dt>Number</dt><dd>{d.wish.seed}</dd>{d.wish.loras.length > 0 && <><dt>LoRAs</dt><dd>{d.wish.loras.map((l) => `${l.id} ${l.strength}`).join(', ')}</dd></>}<dt>Took</dt><dd>{d.seconds} s{d.faceSeconds === undefined ? '' : `, including ${d.faceSeconds} s for the face pass`}</dd></dl>
          <Button autoFocus onClick={() => into((chat, f) => { putBack(chat, [f]); notify('It is in your message.') })}>Put it into the message</Button>
          <Button onClick={() => into((chat, f) => { put(chat, { kind: 'pictures', files: [f] }, 'side'); openSide(null) })}>Keep it beside the chat</Button>
          <nav><Button small look="quiet" onClick={() => { setForm({ from: { file: d.file, change: 0.6 } }); close(); onLeave() }}>Begin the next one with it</Button>
            <Button small look="quiet" onClick={() => { setForm(formOf(d.wish)); onWords(d.wish.text); close(); onLeave() }}>Use its settings</Button>
            <Button small look="quiet" onClick={() => void attempt(async () => { if (await saveAs(d.file)) notify('Saved.') })}>Save a copy</Button>
            <Sure quiet label="Delete" yes="Delete it" say="It can’t be brought back." onYes={() => { tellDraw(() => client.ask('draw.remove', { id: d.id })); close() }} /></nav>
        </aside></div>}</dialog></div>
  )
}
