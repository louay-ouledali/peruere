import { randomUUID } from 'node:crypto'
import { PROMPT_LIMITS, READY, type Prompt } from '@app/shared'

type Kept = { id: string; name: string; text: string }
/** The prompts of the user, beside those that come with the app. */
export class Prompts {
  #o: { read: () => unknown; write: (all: Kept[]) => void; onChange: (all: Prompt[]) => void }
  constructor(o: { read: () => unknown; write: (all: Kept[]) => void; onChange: (all: Prompt[]) => void }) { this.#o = o }
  #kept(): Kept[] { return (this.#o.read() as Kept[] | null) ?? [] }
  list(): Prompt[] {
    const kept = this.#kept(), mine = new Map(kept.map((k) => [k.id, k]))
    return [...kept.filter((k) => !READY.some((r) => r.id === k.id)).map((k): Prompt => ({ ...k, from: 'user' })), ...READY.map((r): Prompt => { const k = mine.get(r.id); return k ? { ...r, name: k.name, text: k.text, from: 'changed' } : r })]
  }
  save({ id, name, text }: { id?: string; name: string; text: string }): Prompt {
    const kept = this.#kept(), old = id === undefined ? undefined : this.list().find((p) => p.id === id), called = name.replace(/\s+/g, ' ').trim()
    if (id !== undefined && !old) throw new Error('This prompt is no longer there.')
    if (this.list().some((p) => p.id !== id && p.name.toLowerCase() === called.toLowerCase())) throw new Error('There is a prompt with this name already.')
    const one: Kept = { id: id ?? randomUUID(), name: called, text }, all = kept.some((k) => k.id === one.id) ? kept.map((k) => (k.id === one.id ? one : k)) : [one, ...kept]
    if (all.length > PROMPT_LIMITS.most) throw new Error(`There is room for ${PROMPT_LIMITS.most} prompts. Remove one first.`)
    this.#o.write(all); this.#o.onChange(this.list())
    return this.list().find((p) => p.id === one.id)!
  }
  /** One of the app that was changed gets its own words back. */
  remove(id: string): void {
    const kept = this.#kept()
    if (!kept.some((k) => k.id === id)) throw new Error(READY.some((r) => r.id === id) ? 'This one comes with the app and stays.' : 'This prompt is no longer there.')
    this.#o.write(kept.filter((k) => k.id !== id)); this.#o.onChange(this.list())
  }
}
