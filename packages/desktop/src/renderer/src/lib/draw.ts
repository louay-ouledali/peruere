import { create } from 'zustand'
import { DRAW_SIZES, DRAW_USUAL, type ChatFile, type DrawKind, type DrawModel, type DrawShape, type DrawState, type DrawWish } from '@app/shared'
import { client } from './client.ts'
import { upload } from './files.ts'
import { attempt, beginSession, notify } from './store.ts'
import { useWords, writeWords } from './words.ts'

export type Shape = DrawShape
/** What the user has set up for the next picture. */
export interface Form { text: string; not: string; modelId: string | null; shape: Shape; steps: number | null; guidance: number | null; finer: boolean; faces: boolean; seed: string; count: number; loras: Record<string, number>; from: { file: ChatFile; change: number } | null }
export const FRESH: Form = { text: '', not: '', modelId: null, shape: 'square', steps: null, guidance: null, finer: false, faces: false, seed: '', count: 1, loras: {}, from: null }
const kept = (): Form => { try { const v = JSON.parse(localStorage.getItem('draw') ?? '{}') as Partial<Form>; return { ...FRESH, ...v, loras: { ...v.loras } } } catch { return FRESH } }
/** `turned`: the draft whose message box is turned to pictures, a chat or 'new'. */
export const useDraw = create<{ state: DrawState | null; form: Form; turned: string | null }>(() => ({ state: null, form: kept(), turned: null }))
export const turn = (draft: string | null): void => useDraw.setState({ turned: draft })
/** A picture dropped, added or pasted into a box that is turned to pictures is what the next one begins from. */
export async function beginFrom(open: string | null, files: File[]): Promise<void> {
  const picture = files.find((f) => /^image\/(png|jpeg)$/.test(f.type))
  if (!picture) return notify('It can only begin with a PNG or JPEG picture.')
  const chat = open ?? (await beginSession())?.id
  if (!chat) return
  // The words written so far go along into the chat that begins with this.
  if (!open) { writeWords(chat, useWords.getState()['new'] ?? ''); writeWords('new', ''); turn(chat) }
  await attempt(async () => {
    const file = await upload(chat, picture, () => {}, new AbortController().signal)
    await client.ask('files.hold', { id: file.id, on: true })
    setForm({ from: { file, change: 0.6 } })
  })
}
export const setForm = (change: Partial<Form>): void => { useDraw.setState((s) => ({ form: { ...s.form, ...change } })); localStorage.setItem('draw', JSON.stringify(useDraw.getState().form)) }
export const drawWithModel = (model: DrawModel): void => setForm({ modelId: model.id, steps: null, guidance: null, finer: false, faces: false })
client.on('draw', (state) => useDraw.setState({ state }))
export const loadDraw = (): Promise<unknown> => attempt(async () => useDraw.setState({ state: await client.ask('draw.get') }))
export const tellDraw = (run: () => Promise<DrawState>): void => void attempt(async () => useDraw.setState({ state: await run() }))

export const sizeOf = (kind: DrawKind, shape: Shape): [number, number] => DRAW_SIZES[kind][shape]
/** The form as a wish. LoRAs of another kind stay in the form and are left out. */
function wishOf(f: Form, model: DrawModel, loras: DrawState['loras']): DrawWish {
  const [width, height] = model.sizes?.[f.shape] ?? sizeOf(model.kind, f.shape), seed = /^\d{1,10}$/.test(f.seed.trim()) ? Number(f.seed) : NaN
  const { steps, guidance } = model.defaults ?? DRAW_USUAL
  return {
    text: f.text.trim(), ...(f.not.trim() ? { not: f.not.trim() } : {}), modelId: model.id, width, height, steps: f.steps ?? steps, guidance: f.guidance ?? guidance, ...(seed < 2 ** 31 ? { seed } : {}),
    ...(f.finer && model.finer ? { finer: true } : {}),
    ...(f.faces && model.faces ? { faces: true } : {}),
    loras: Object.entries(f.loras).filter(([id]) => model.lora !== false && loras.some((l) => l.id === id && !l.unavailable && (!l.recipe || l.recipe === model.recipe))).map(([id, strength]) => ({ id, strength })), ...(f.from ? { from: { fileId: f.from.file.id, change: f.from.change } } : {}),
  }
}
/** The model the next picture is drawn with. None while the program or a model is missing. */
export const readyModel = (state: DrawState | null, id: string | null): DrawState['models'][number] | undefined => {
  const here = state?.program?.state === 'here' ? state.models.filter((m) => m.state === 'here' && !m.unavailable) : []
  return here.find((m) => m.id === id) ?? here.find((m) => m.id === state?.drawn[0]?.wish.modelId)
    ?? here.find((m) => m.recommended === '12gb' && m.needs?.fits === 'yes') ?? here[0]
}
/** What was described in the message box goes to the chat, with all that is set in the form. false: it could not. */
export async function sayPicture(sessionId: string, text: string): Promise<boolean> {
  const { state, form } = useDraw.getState(), model = readyModel(state, form.modelId)
  if (!state || !model) return false
  return !!(await attempt(async () => { await client.ask('draw.say', { sessionId, wish: wishOf({ ...form, text }, model, state.loras), count: form.count }); return true }))
}
/** Everything a picture was made with, back in the form. */
export const formOf = (w: DrawWish & { seed: number }): Partial<Form> => ({ text: w.text, not: w.not ?? '', modelId: w.modelId, shape: w.width === w.height ? 'square' : w.width > w.height ? 'wide' : 'tall', steps: w.steps, guidance: w.guidance, finer: !!w.finer, faces: !!w.faces, seed: String(w.seed), count: 1, loras: Object.fromEntries(w.loras.map((l) => [l.id, l.strength])) })
/** A picture that was made belongs to no chat. Before it goes into one, the chat gets its own. */
export async function forChat(files: ChatFile[], sessionId: string): Promise<ChatFile[]> {
  const mine = new Set(useDraw.getState().state?.drawn.map((d) => d.file.id))
  return Promise.all(files.map((f) => (mine.has(f.id) ? client.ask('draw.give', { fileId: f.id, sessionId }) : f)))
}
