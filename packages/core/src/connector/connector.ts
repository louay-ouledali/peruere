import type { DatabaseSync } from 'node:sqlite'
import { ANSWER_TOKENS, CONTEXT_STEPS, isConnected, EFFORTS, OVER_BUDGET, thinkTokens, type Balance, type Connected, type ConnectedModel, type Connection, type ConnectionKind, type Cost, type Effort, type GroupWay, type LockCell, type LockGrid, type OllamaOffer, type Patience, type Price, type Where } from '@app/shared'
import { PICTURE_TOKENS, type Answer, type Extras, type Turn } from '../engine/engine.ts'
import { levelFor } from '../engine/args.ts'
import type { Runnable } from '../tuning/place.ts'
import { message, windowSize } from '../util/text.ts'
import { claude } from './claude.ts'
import { joinCompany } from './company.ts'
import { completions } from './completions.ts'
import { Groups, isGroup, UNKNOWN_WINDOW } from './group.ts'
import { openSafe, type Safe } from './keys.ts'
import { Limits, type Rooms } from './limits.ts'
import { account, drop, fetchModel, offers, ollama, pictureResidency, unload } from './ollama.ts'
import { add, costOf, listPrice, type Usage } from './prices.ts'
import { addressOf, PROVIDERS, providerOf, whereIs } from './providers.ts'
import { responses } from './responses.ts'
import { Spending } from './spending.ts'
import { Keep, limitOf, markSent, Refused, type Access, type Found, type OnDelta, type Wire } from './wire.ts'

const WIRES: Record<ConnectionKind, Wire> = { ollama, 'ollama-cloud': ollama, openrouter: completions, deepseek: completions, mistral: completions, custom: completions, company: completions, openai: responses, anthropic: claude }
/** A short list needs no choosing: all of it goes next to the message box. */
const FEW = 8
/** Ollama asks for no more than one look per minute. */
const BALANCE_MS = 60_000

/** The user's own word about a model. */
interface Own { shown?: boolean; price?: Price | null; contextMax?: number | null }
/** What is written down about a connection. The key is encrypted. */
interface Saved { id: string; kind: ConnectionKind; name: string; address: string; key: string | null; cert?: string; models: Found[]; own: Record<string, Own>; /** Nothing here costs money. */ free?: boolean }
interface Live { state: Connection['state']; error?: string; version?: string; balance: Balance | null; balanceAt: number; loaded?: Connection['loaded']; account?: Connection['account']; getting?: Connection['getting']; looking?: Promise<void> }
/** Which model answers, with which window, and for which session. */
export interface Target { modelId: string; contextTokens: number; sessionId: string; /** The model may be shown pictures. */ pictures?: boolean }
export interface ConnectorOptions { db: DatabaseSync; folder: string; onChange: (all: Connected) => void; budget: () => number | null; /** What this session may spend. */ limit?: (sessionId: string) => number | null; idleMinutes: () => number; /** How long a model of a group may say nothing before another one is asked. */ silence?: number; /** Gives the memory of this computer to one of its models outside the app. */ makeRoom?: (modelId: string) => Promise<void>; /** A test puts its own servers here. */ addresses?: Partial<Record<ConnectionKind, string>> }

/** All models that don't run in the app's own engine: at Ollama, at a company in the cloud, or on a server of the user. */
export class Connector {
  readonly spending: Spending
  readonly limits: Limits
  readonly groups: Groups
  #o: ConnectorOptions
  #safe: Promise<Safe> | null = null
  #all = new Map<string, Saved>()
  #live = new Map<string, Live>()
  #keep = new Keep()
  /** Tokens for each letter, learned from the last real count of each model. */
  #ratio = new Map<string, number>()
  /** Models of Ollama on this computer that this app has put into memory. */
  #loaded = new Map<string, { context: number; keepAlive: number | string }>()
  #residency = 0
  /** What requests that are on their way will cost at least, by session. */
  #flying = new Map<string, number>()
  /** What Ollama is fetching, to stop it. */
  #fetching = new Map<string, AbortController>()

  constructor(options: ConnectorOptions) {
    this.#o = options
    this.spending = new Spending(options.db)
    this.limits = new Limits(options.db)
    this.groups = new Groups({
      db: options.db, limits: this.limits, model: (id) => { const f = this.#find(id); return f && this.#shape(f.saved, f.found) }, nameOf: (id) => this.nameOf(id), company: (id) => this.#all.get(id)?.kind === 'company', count: (id, turns, extras) => this.count(id, turns, extras),
      ask: (t, turns, effort, onDelta, signal, extras) => this.#one(t, turns, effort, onDelta, signal, extras, true), silence: options.silence, makeRoom: async (id) => { await options.makeRoom?.(id) }, onChange: () => this.#changed(),
    })
    options.db.exec('CREATE TABLE IF NOT EXISTS connections (id TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT')
    for (const { value } of options.db.prepare('SELECT value FROM connections ORDER BY rowid').all() as { value: string }[]) {
      const s = JSON.parse(value) as Saved
      if (!PROVIDERS.some((p) => p.kind === s.kind)) continue
      this.#all.set(s.id, s)
      this.#live.set(s.id, { state: 'ok', balance: null, balanceAt: 0 })
    }
  }

  // The list

  list(): Connected {
    const connections = [...this.#all.values()].map((s): Connection => {
      const { looking: _, balanceAt: __, ...live } = this.#live.get(s.id)!
      const all = this.models(s.id)
      return { id: s.id, kind: s.kind, name: s.name, address: s.address, where: whereOf(s), hasKey: !!s.key, free: s.kind === 'company' || (s.free ?? false), models: all.length, shown: all.filter((m) => m.shown).length, month: this.spending.month(s.id), ...live }
    })
    return { connections, models: [...this.groups.models(), ...[...this.#all.keys()].flatMap((id) => this.models(id).filter((m) => m.shown))], groups: this.groups.list() }
  }
  models(id: string): ConnectedModel[] { const s = this.#saved(id); return s.models.map((f) => this.#shape(s, f)) }
  has(modelId: string): boolean { return isGroup(modelId) ? this.groups.has(modelId) : !!this.#find(modelId) }
  model(modelId: string): ConnectedModel { if (isGroup(modelId)) return this.groups.model(modelId); const { saved, found } = this.#use(modelId); return this.#shape(saved, found) }
  /** Uses the memory of this computer, so it has to take turns with the app's own engine. */
  here(modelId: string): boolean { return isGroup(modelId) ? this.groups.here(modelId) : this.model(modelId).where === 'here' }
  efforts(modelId: string): Effort[] { if (isGroup(modelId)) return this.model(modelId).efforts; const { levels } = this.#use(modelId).found; return EFFORTS.filter((e) => e in levels) }
  nameOf(id: string): string { return this.#all.get(id)?.name ?? PROVIDERS.find((p) => id.startsWith(p.kind))?.name ?? id }

  #saved(id: string): Saved { const s = this.#all.get(id); if (!s) throw new Error('This connection no longer exists.'); return s }
  #find(modelId: string): { saved: Saved; found: Found } | null {
    const at = modelId.indexOf('/')
    const saved = isConnected(modelId) && at > 0 ? this.#all.get(modelId.slice(1, at)) : undefined
    const found = saved?.models.find((m) => m.name === modelId.slice(at + 1))
    return saved && found ? { saved, found } : null
  }
  #use(modelId: string): { saved: Saved; found: Found } {
    const f = this.#find(modelId)
    if (!f) throw new Error('This model is no longer connected. Choose another one, or connect it again under Cloud models.')
    return f
  }
  #shape(s: Saved, f: Found): ConnectedModel {
    const own = s.own[f.name] ?? {}
    const where: Where = f.cloud ? 'cloud' : whereOf(s)
    // What runs on the user's own machines costs nothing, unless the user says so.
    const list = where === 'cloud' ? listPrice(s.kind, f.name) : null
    const price = s.kind === 'company' || s.free ? FREE : own.price ?? f.price ?? list
    return {
      id: `@${s.id}/${f.name}`, connectionId: s.id, name: f.name, label: f.label, where, contextMax: own.contextMax ?? f.contextMax, efforts: EFFORTS.filter((e) => e in f.levels), tools: f.tools, sees: f.pictures ?? false,
      price, priceFrom: s.kind === 'company' || own.price || s.free ? 'user' : f.price ? 'provider' : list ? 'list' : null, bytes: where === 'here' ? f.bytes ?? null : null, shown: own.shown ?? (s.kind === 'ollama' || s.models.length <= FEW), ...(where === 'cloud' && s.kind.startsWith('ollama') && this.#broke(s.id) ? { needsCredits: true as const } : {}),
    }
  }
  /** Ollama says that nothing is left: no credits, no plan, and no limits that fill up again. */
  #broke(id: string): boolean { const b = this.#live.get(id)?.balance; return !!b?.left && b.left.amount <= 0 && !b.limits.length }
  #write(s: Saved): void { this.#o.db.prepare('INSERT INTO connections VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value').run(s.id, JSON.stringify(s)) }
  #changed(): void { this.#o.onChange(this.list()) }
  #vault(): Promise<Safe> { return (this.#safe ??= openSafe(this.#o.folder)) }
  async #access(s: Pick<Saved, 'kind' | 'name' | 'address' | 'key' | 'cert'> & { id?: string }): Promise<Access> {
    const hidden = s.key, cert = s.cert
    const key = hidden ? (await this.#vault()).show(hidden) : null
    const pin = cert ? { cert, keep: (next: string) => {
      const current = s.id ? this.#all.get(s.id) : undefined
      if (!current || current.key !== hidden || current.cert !== cert) return
      current.cert = next
      this.#write(current)
    } } : undefined
    return { kind: s.kind, name: s.name, address: s.address, key, pin, here: whereOf(s) === 'here' }
  }

  // Adding, changing, looking again

  /** Is Ollama running on this computer? */
  async look(): Promise<{ running: boolean; version: string | null }> {
    const { name, address } = providerOf('ollama')
    try { return { running: true, version: await ollama.version!({ kind: 'ollama', name, address, key: null, here: true }) } } catch { return { running: false, version: null } }
  }

  async join(line: string): Promise<Connected> {
    const vault = await this.#vault()
    const { address, key, cert } = await joinCompany(line)
    const hidden = vault.hide(key)
    const existing = [...this.#all.values()].find((s) => s.kind === 'company' && s.address === address)
    if (existing) {
      this.#write({ ...existing, cert, key: hidden })
      existing.cert = cert
      existing.key = hidden
      this.limits.forget(existing.id)
      Object.assign(this.#live.get(existing.id)!, { state: 'ok', error: undefined })
      this.#changed()
      if (existing.models.length) return this.list()
      // A look with the old key may still be under way, and it throws away what it finds.
      await this.#live.get(existing.id)?.looking
      return this.#all.has(existing.id) ? this.refresh(existing.id) : this.list()
    }
    let id = 'company'
    for (let n = 2; this.#all.has(id); n++) id = `company-${n}`
    const saved: Saved = { id, kind: 'company', name: this.#newName(providerOf('company').name), address, key: hidden, cert, models: [], own: {}, free: true }
    this.#write(saved)
    this.#all.set(id, saved)
    this.#live.set(id, { state: 'ok', balance: null, balanceAt: 0 })
    return this.refresh(id)
  }

  async add(input: { kind: ConnectionKind; name?: string; address?: string; key?: string; free?: boolean }): Promise<Connected> {
    if (input.kind === 'company') throw new Error('Use the line your company gave you to join.')
    const p = providerOf(input.kind)
    const key = input.key?.trim() || null
    if (p.key === 'needed' && !key) throw new Error(`${p.name} needs a key. You make one on its website.`)
    const address = p.ownAddress && (input.address?.trim() || !p.address) ? addressOf(input.address ?? '') : this.#o.addresses?.[input.kind] ?? p.address
    const vault = await this.#vault()
    // The same place with another key is another account, with a limit of its own.
    if ([...this.#all.values()].some((s) => s.kind === input.kind && (s.address === address || s.address === `${address}/v1`) && (s.key ? vault.show(s.key) : null) === key)) throw new Error('This connection is already there.')
    const draft = { kind: input.kind, name: this.#newName(input.name?.trim() || (input.kind === 'custom' ? new URL(address).host : p.name)), address, key: key ? (await this.#vault()).hide(key) : null }
    const seen = await this.#meet(draft)
    let id: string = input.kind
    for (let n = 2; this.#all.has(id); n++) id = `${input.kind}-${n}`
    const s: Saved = { id, ...draft, address: seen.address, models: seen.models, own: {}, ...(input.free ? { free: true } : {}) }
    this.#all.set(id, s)
    this.#live.set(id, { state: 'ok', balance: null, balanceAt: 0 })
    this.#write(s)
    await this.#extras(s)
    return this.list()
  }

  /** Two with the same name could not be told apart. */
  #newName(name: string): string { const taken = new Set([...this.#all.values()].map((s) => s.name)); let own = name; for (let n = 2; taken.has(own); n++) own = `${name} ${n}`; return own }

  async update({ id, name, address, key, free }: { id: string; name?: string; address?: string; key?: string; free?: boolean }): Promise<Connected> {
    const s = this.#saved(id)
    const next = { ...s, name: name?.trim() || s.name, ...(free === undefined ? {} : { free }) }
    if (s.kind === 'company' && (key !== undefined || (address !== undefined && address !== s.address))) throw new Error('Use a new line from your company to change this connection.')
    if (address !== undefined && providerOf(s.kind).ownAddress) next.address = addressOf(address)
    if (key !== undefined) next.key = key.trim() ? (await this.#vault()).hide(key.trim()) : null
    // A key belongs to the server it was entered for.
    else if (s.key && new URL(next.address).origin !== new URL(s.address).origin) throw new Error('Enter the key again: it was saved for the other address.')
    if (next.address !== s.address || next.key !== s.key) { const seen = await this.#meet(next); next.address = seen.address; next.models = seen.models; this.limits.forget(id) }
    this.#all.set(id, next)
    this.#live.set(id, { ...this.#live.get(id)!, state: 'ok', error: undefined, balanceAt: 0 })
    this.#write(next)
    await this.#extras(next)
    return this.list()
  }

  /** The first look at a server. "Not found" then means the address, never a model. */
  async #meet(s: Pick<Saved, 'kind' | 'name' | 'address' | 'key' | 'cert'> & { id?: string }): Promise<{ address: string; models: Found[] }> {
    try { return await this.#ask(s) } catch (e) {
      if (e instanceof Refused && e.status === 404) throw new Error(`Something answers at this address, but it is not ${s.kind === 'custom' ? 'a server for AI models. The address often ends with /v1' : providerOf(s.kind).name.replace(' on this computer', '')}.`)
      throw e
    }
  }

  remove(id: string): Connected {
    this.#saved(id)
    this.#all.delete(id)
    this.#live.delete(id)
    this.#o.db.prepare('DELETE FROM connections WHERE id = ?').run(id)
    this.limits.forget(id)
    this.groups.without(id)
    this.#changed()
    return this.list()
  }

  async refresh(id: string): Promise<Connected> {
    const s = this.#saved(id), live = this.#live.get(id)!
    live.looking ??= (async () => {
      live.state = 'checking'
      this.#changed()
      const key = s.key
      try {
        const { models } = await this.#ask(s)
        if (this.#all.get(id) !== s || s.key !== key) return
        // What was asked about a model before stays, when the list alone says less.
        s.models = models.map((m) => { const old = s.models.find((o) => o.name === m.name); return m.bare && old && !old.bare ? { ...m, contextMax: old.contextMax, levels: old.levels, tools: old.tools, outputMax: old.outputMax, bare: undefined } : m })
        this.#write(s)
        live.state = 'ok'
        live.error = undefined
        await this.#extras(s)
      } catch (e) { if (this.#all.get(id) === s && s.key === key) { live.state = 'failed'; live.error = message(e); live.loaded = undefined } }
      finally { live.looking = undefined; if (this.#all.has(id)) this.#changed() }
    })()
    await live.looking
    return this.list()
  }
  /** Servers on this computer come and go, so they are looked at when the app starts. */
  refreshHere(): void { for (const s of this.#all.values()) if (whereOf(s) === 'here') void this.refresh(s.id).catch(() => {}) }

  /** Asks for the models, which also shows whether the address and the key are right. */
  async #ask(s: Pick<Saved, 'kind' | 'name' | 'address' | 'key' | 'cert'> & { id?: string }): Promise<{ address: string; models: Found[] }> {
    const at = await this.#access(s), wire = WIRES[s.kind]
    // Ollama's list is open to everyone, so only the balance shows whether the key is right.
    if (s.kind === 'ollama-cloud') await wire.balance!(at).catch((e: unknown) => { if (e instanceof Refused && (e.status === 401 || e.status === 403)) throw e })
    try { return { address: at.address, models: await wire.models(at) } } catch (e) {
      if (s.kind !== 'custom' || !(e instanceof Refused) || (e.status !== 404 && e.status !== 200) || /\/v\d+$/.test(at.address)) throw e
      const next = { ...at, address: `${at.address}/v1` }
      return { address: next.address, models: await wire.models(next).catch(() => { throw e }) }
    }
  }
  /** Balance, version and what is in memory. All of it is nice to have, so a failure here is no failure of the connection. */
  async #extras(s: Saved): Promise<void> {
    const live = this.#live.get(s.id), wire = WIRES[s.kind]
    if (!live) return
    const at = await this.#access(s)
    await Promise.all([
      this.#balance(s, at),
      s.kind === 'ollama' ? wire.version!(at).then((v) => { live.version = v ?? undefined }).catch(() => {}) : null,
      s.kind === 'ollama' ? account(at).then((a) => { live.account = a; if (!a.signedIn) live.balance = null }).catch(() => {}) : null,
      s.kind === 'ollama' ? wire.loaded!(at).then((l) => { live.loaded = l }).catch(() => { live.loaded = undefined }) : null,
    ])
    this.#changed()
  }
  async #balance(s: Saved, at: Access): Promise<void> {
    const live = this.#live.get(s.id), { balance } = WIRES[s.kind]
    if (!live || !balance || !providerOf(s.kind).reports.balance || Date.now() - live.balanceAt < BALANCE_MS) return
    live.balanceAt = Date.now()
    // An Ollama without an account has no balance, and an old one doesn't know the question.
    live.balance = await balance(at).catch(() => live.balance)
  }

  // Getting models with Ollama

  async offers(id: string): Promise<OllamaOffer[]> {
    const s = this.#saved(id)
    if (s.kind === 'company') throw new Error('Only Ollama on a computer can offer models to get.')
    return offers(await this.#access(s), new Set(s.models.map((m) => m.name)))
  }
  async get(id: string, name: string): Promise<Connected> {
    const s = this.#saved(id), live = this.#live.get(id)!, key = `${id} ${name}`
    if (s.kind !== 'ollama') throw new Error('Only Ollama on a computer can get models.')
    if (this.#fetching.has(key)) throw new Error('Ollama is getting it already.')
    const stop = new AbortController(), at = await this.#access(s), mine = { name, bytes: 0, total: 0 } as NonNullable<Connection['getting']>[number]
    this.#fetching.set(key, stop)
    live.getting = [...(live.getting ?? []).filter((g) => g.name !== name), mine]
    let told = 0
    void fetchModel(at, name, (bytes, total) => { mine.bytes = bytes; mine.total = total; if (Date.now() - told > 400) { told = Date.now(); this.#changed() } }, stop.signal).then(
      async () => { live.getting = live.getting?.filter((g) => g !== mine); if (this.#all.has(id)) await this.refresh(id) },
      (e: unknown) => { if (stop.signal.aborted) live.getting = live.getting?.filter((g) => g !== mine); else mine.error = message(e) },
    ).catch(() => {}).finally(() => { this.#fetching.delete(key); if (this.#all.has(id)) this.#changed() })
    return this.list()
  }
  /** Stops it, or puts a failed one out of sight. */
  stopGetting(id: string, name: string): Connected {
    const live = this.#live.get(this.#saved(id).id)!
    this.#fetching.get(`${id} ${name}`)?.abort()
    live.getting = live.getting?.filter((g) => g.name !== name)
    this.#changed()
    return this.list()
  }
  async drop(id: string, name: string): Promise<Connected> {
    const s = this.#saved(id)
    if (s.kind !== 'ollama') throw new Error('Only models in Ollama can be deleted.')
    await drop(await this.#access(s), name)
    return this.refresh(id)
  }

  async choose({ modelId, shown, price, contextMax }: { modelId: string; shown?: boolean; price?: { input: number; cached: number; output: number } | null; contextMax?: number | null }): Promise<ConnectedModel> {
    if (isGroup(modelId)) throw new Error('A group takes its price and its window from its models.')
    const { saved, found } = this.#use(modelId)
    if (shown) await this.#describe(saved, found)
    const own = (saved.own[found.name] ??= {})
    if (shown !== undefined) own.shown = shown
    if (price !== undefined) own.price = price
    if (contextMax !== undefined) own.contextMax = contextMax
    this.#write(saved)
    this.#changed()
    return this.model(modelId)
  }
  async #describe(s: Saved, f: Found): Promise<void> {
    if (!f.bare) return
    const full = await WIRES[s.kind].describe!(await this.#access(s), f)
    if (full.bare) throw new Error('This model can\'t chat. Choose another one.')
    delete f.bare
    Object.assign(f, full)
    this.#write(s)
  }

  // Groups

  async saveGroup(input: { id?: string; name: string; way: GroupWay; waits: boolean; members: string[] }): Promise<Connected> {
    // Some lists leave out what a model can do. It is asked for now, so that no answer has to wait for it.
    for (const id of input.members) { const f = this.#find(id); if (f) await this.#describe(f.saved, f.found) }
    this.groups.save(input)
    this.#changed()
    return this.list()
  }
  removeGroup(id: string): Connected { this.groups.remove(id); this.#changed(); return this.list() }
  wake(id: string, modelId: string): Connected { this.groups.wake(id, modelId); this.#changed(); return this.list() }

  paramsB(modelId: string): number | null {
    if (isGroup(modelId) || this.model(modelId).where !== 'here') return null
    return this.#find(modelId)?.found.paramsB ?? null
  }

  // Windows and efforts

  /** For a model on this computer: its size, so the tuner can say what fits. */
  shapeOf(modelId: string): Runnable | null {
    if (isGroup(modelId)) return null
    const { found } = this.#use(modelId)
    const m = this.model(modelId)
    return m.where === 'here' && found.shape ? { ...found.shape, id: modelId, name: m.label, contextMax: m.contextMax ?? found.shape.contextMax } : null
  }
  /** Nothing has to fit into this computer, so only the model's own limit counts. The cells show what an answer can cost. */
  async locks(modelId: string, patience: Patience, overload: boolean): Promise<LockGrid> {
    await this.prepare(modelId)
    const m = this.model(modelId), max = m.contextMax ?? UNKNOWN_WINDOW
    const contexts: number[] = [...CONTEXT_STEPS, 524_288].filter((c) => c <= max)
    if (max >= 900_000) contexts.push(max)
    if (!contexts.length) contexts.push(max)
    const cells = m.efforts.flatMap((effort) => contexts.map((contextTokens): LockCell => {
      const writes = thinkTokens(effort) + ANSWER_TOKENS
      if (writes > contextTokens * 0.75) return { effort, contextTokens, state: 'no-room', seconds: null, usd: null, reason: `Thinking this long needs more room than a ${windowSize(contextTokens)} window has. Choose a larger window or a quicker step.` }
      return { effort, contextTokens, state: 'open', seconds: null, usd: m.price ? costOf(m.price, { read: contextTokens - writes, cached: 0, kept: 0, written: writes }) : null, reason: '' }
    }))
    return { ...(m.where === 'cloud' || m.price ? { measure: 'cost' as const } : { measure: 'none' as const }), modelId, patience, overload, efforts: m.efforts, contexts, cells, ...(isGroup(modelId) ? { holds: this.groups.holds(modelId, contexts) } : {}) }
  }

  // Asking

  async prepare(modelId: string): Promise<void> { if (isGroup(modelId)) { this.groups.members(modelId); return } const { saved, found } = this.#use(modelId); await this.#describe(saved, found) }

  /** Providers count only afterwards. This guess learns from each answer, and starts on the high side. */
  count(modelId: string, turns: Turn[], extras: Extras = {}): number {
    // The one that needs the most counts, so that it fits whoever answers.
    const ratio = isGroup(modelId) ? Math.max(...this.groups.members(modelId).map((m) => this.#ratio.get(m.id) ?? 1 / 3.2)) : this.#ratio.get(modelId) ?? 1 / 3.2
    return Math.ceil(letters(turns, extras) * ratio) + PICTURE_TOKENS * turns.reduce((n, t) => n + (t.pictures?.length ?? 0), 0)
  }
  sees(modelId: string): boolean { return isGroup(modelId) ? this.model(modelId).sees : this.#use(modelId).found.pictures ?? false }

  async chat(t: Target, turns: Turn[], effort: Effort, onDelta: OnDelta, signal: AbortSignal, extras: Extras = {}): Promise<Answer> {
    return isGroup(t.modelId) ? this.groups.chat(t, turns, effort, onDelta, signal, extras) : this.#one(t, turns, effort, onDelta, signal, extras, false)
  }
  /** Asks one model. When it thinks for more than twice the time the user allows, it is stopped and asked once more with its lowest level: nobody can end the thought of a model elsewhere from outside. */
  async #one(t: Target, turns: Turn[], effort: Effort, onDelta: OnDelta, signal: AbortSignal, extras: Extras, hurry: boolean): Promise<Answer> {
    const m = this.model(t.modelId), { seconds, ...rest } = extras, lowest = m.efforts[0] ?? 'off'
    let said = false, begun = false, clock: NodeJS.Timeout | undefined
    const pass: OnDelta = ({ acting: _, ...d }) => { if (d.text || d.thinking || d.again) said = true; if (Object.keys(d).length) onDelta(d) }
    if (!seconds || levelFor(effort, m.efforts) === lowest) return this.#once(t, turns, effort, pass, signal, rest, hurry)
    const late = new AbortController(), wait = (): void => { clock = setTimeout(() => late.abort(new TooLong()), seconds * 2_000) }
    // A model here first reads for a while, so its time begins with the first thought. The others may not show what they think.
    if (m.where !== 'here') wait()
    try {
      return await this.#once(t, turns, effort, (d) => { if (d.text || d.acting) { begun = true; clearTimeout(clock) } else if (d.before === undefined && !clock && !begun) wait(); pass(d) }, AbortSignal.any([signal, late.signal]), rest, hurry)
    } catch (e) {
      if (!late.signal.aborted || signal.aborted || begun) throw e
      if (said) onDelta({ again: true })
      const first = PAID.get(late.signal.reason as object), a = await this.#once(t, turns, lowest, pass, signal, rest, hurry), cost = add(first?.cost, a.stats.cost)
      return { ...a, stats: { ...a.stats, hurried: true, seconds: a.stats.seconds + (first?.seconds ?? 0), writtenTokens: a.stats.writtenTokens + (first?.written ?? 0), ...(cost === undefined ? {} : { cost }) } }
    } finally { clearTimeout(clock) }
  }
  /** `hurry`: another one can take over, so a busy one isn't waited for. */
  async #once(t: Target, turns: Turn[], effort: Effort, onDelta: OnDelta, signal: AbortSignal, extras: Extras, hurry: boolean): Promise<Answer> {
    const { saved, found } = this.#use(t.modelId)
    const m = this.model(t.modelId), guess = this.count(t.modelId, turns, extras)
    this.#withinBudget(m, guess)
    const session = t.sessionId.split(' ')[0]!, left = this.#withinLimit(m, session, guess), reading = left === null ? 0 : costOf(m.price!, { read: guess, cached: 0, kept: 0, written: 0 })
    // What it may still write for the money that is left.
    const affords = left === null || !m.price!.output ? Infinity : Math.floor(((left - reading) / m.price!.output) * 1e6)
    this.#flying.set(session, (this.#flying.get(session) ?? 0) + reading)
    try { return await this.#chat(t, turns, effort, onDelta, signal, extras, { saved, found, m, guess, session, affords, hurry }) } finally { this.#flying.set(session, (this.#flying.get(session) ?? 0) - reading) }
  }
  async #chat(t: Target, turns: Turn[], effort: Effort, onDelta: OnDelta, signal: AbortSignal, extras: Extras, { saved, found, m, guess, session, affords, hurry }: { saved: Saved; found: Found; m: ConnectedModel; guess: number; session: string; affords: number; hurry: boolean }): Promise<Answer> {
    let rooms: Rooms | null = null
    const at: Access = { ...await this.#access(saved), hurry, rooms: (r) => { rooms = r } }, most = this.limits.most(m.id)
    const level = levelFor(effort, m.efforts)
    const local = m.where === 'here' && saved.kind === 'ollama'
    const idleMinutes = this.#o.idleMinutes()
    if (local) {
      this.#residency++
      this.#loaded.set(t.modelId, { context: t.contextTokens, keepAlive: idleMinutes > 0 ? `${idleMinutes}m` : -1 })
    }
    const started = Date.now()
    let first = 0, wrote = 0
    try {
      const said = await WIRES[saved.kind].chat(at, { model: found, turns, effort: level, extras, window: t.contextTokens, limit: Math.min(affords, limitOf(level, extras.room, found.outputMax, t.contextTokens - guess - 64, (saved.kind === 'custom' || saved.kind === 'company') && found.levels[level] === null), most ? most - Math.ceil(guess * 1.05) : Infinity), keep: this.#keep, sessionId: t.sessionId, idleMinutes }, (d) => {
        if (d.before === undefined) first ||= Date.now()
        wrote += (d.text?.length ?? 0) + (d.thinking?.length ?? 0)
        onDelta(d)
      }, signal)
      const usage = said.usage ?? { read: guess, cached: 0, kept: 0, written: Math.ceil(wrote * RATIO) }
      if (said.usage && usage.read + usage.cached > 500) this.#ratio.set(t.modelId, Math.min(1.5, Math.max(0.1, (usage.read + usage.cached) / letters(turns, extras))))
      const cost = this.#book(saved, m, usage, said.usd, session)
      this.limits.worked(m.id, rooms)
      const seconds = (Date.now() - started) / 1_000, writing = said.writing || (Date.now() - (first || started)) / 1_000
      return {
        text: said.text, thinking: said.thinking, calls: said.calls, cut: said.cut,
        stats: {
          readTokens: usage.read, cachedTokens: usage.cached, writtenTokens: usage.written, readPerSecond: said.reading ? Math.round(usage.read / said.reading) : 0, writePerSecond: writing > 0 ? Math.round((usage.written / writing) * 10) / 10 : 0, seconds,
          ...(m.where === 'here' ? {} : { sentTo: [placeOf(saved, m)] }), ...(cost === undefined ? {} : { cost }),
        },
      }
    } catch (e) {
      // What was written before it stopped is paid too, but no provider says how much that was.
      if (m.where !== 'here') markSent(e, [placeOf(saved, m)])
      if (e instanceof Refused && this.#all.has(saved.id)) this.limits.failed(m.id, e)
      const long = signal.reason instanceof TooLong ? signal.reason : null, passed = (Date.now() - started) / 1_000
      // Some hide what they think and bill it all the same. Then the time says roughly how much it was.
      const written = Math.ceil(long && !wrote ? passed * HIDDEN : wrote * RATIO)
      if (written) { const cost = this.#book(saved, m, { read: guess, cached: 0, kept: 0, written }, null, session); if (long) PAID.set(long, { cost, written, seconds: passed }) }
      throw e
    } finally {
      if (this.#all.has(saved.id)) void this.#after(saved, at, local).catch(() => {})
    }
  }
  #withinBudget(m: ConnectedModel, read: number): void {
    const budget = this.#o.budget()
    if (budget === null || m.where !== 'cloud') return
    const next = m.price ? costOf(m.price, { read, cached: 0, kept: 0, written: 0 }) : 0
    if (m.price && m.price.input === 0 && m.price.output === 0) return
    if (this.spending.month().usd + next >= budget) throw new Refused(`${OVER_BUDGET} of $${budget} for this month is used up, so nothing was sent. Raise it under Cloud models, or choose a model on this computer.`, 0, 'month')
  }
  /** What is left of the limit of a session, or null when nothing has to be counted. */
  #withinLimit(m: ConnectedModel, session: string, read: number): number | null {
    const limit = this.#o.limit?.(session) ?? null
    if (limit === null || (m.where !== 'cloud' && !m.price) || (m.price && m.price.input === 0 && m.price.output === 0)) return null
    if (!m.price) throw new Refused(`Nobody knows what ${m.label} costs, so the limit of this chat can't be kept and nothing was sent. Enter its price under Cloud models, or take the limit away.`, 0, 'session')
    const left = limit - this.spending.session(session).usd - (this.#flying.get(session) ?? 0)
    if (left - costOf(m.price, { read, cached: 0, kept: 0, written: LEAST }) <= 0) throw new Refused(`This chat has reached its limit of $${limit}.`, 0, 'session')
    return left
  }
  /** What these tokens would cost with this model. null when nobody knows, or when it costs nothing. */
  worth(modelId: string, u: { read: number; cached: number; written: number }): number | null { const price = this.has(modelId) ? this.model(modelId).price : null; return price ? costOf(price, { ...u, kept: 0 }) : null }
  /** Writes the call down. undefined: it cost nothing. null: nobody knows the price. */
  #book(s: Saved, m: ConnectedModel, usage: Usage, said: number | null, session: string): Cost | null | undefined {
    if (s.kind === 'company') said = null
    if (m.where !== 'cloud' && !m.price) return undefined
    const cost: Cost | null = said !== null ? { usd: said, from: 'provider' } : m.price ? { usd: costOf(m.price, usage), from: 'estimate' } : null
    this.spending.add(s.id, m.id, m.label, usage, cost, session)
    return cost
  }
  async #after(s: Saved, at: Access, local: boolean): Promise<void> {
    await this.#balance(s, at)
    const live = this.#live.get(s.id)
    if (local && live) live.loaded = await ollama.loaded!(at).catch(() => live.loaded)
    if (live) this.#changed()
  }

  /** Has Ollama put away what this app loaded, before the app's own engine takes the memory. Models the user runs there themselves stay. */
  async release(except?: string): Promise<void> {
    this.#residency++
    for (const id of [...this.#loaded.keys()]) {
      if (id === except) continue
      this.#loaded.delete(id)
      const f = this.#find(id)
      if (!f) continue
      // An Ollama that hangs must not hold up the app.
      await Promise.race([this.#access(f.saved).then((at) => unload(at, f.found.name)).catch(() => {}), new Promise((done) => setTimeout(done, 3_000).unref())])
    }
  }

  /** Only put back Ollama models the app had loaded and Ollama still reported resident. */
  async pictureBreak(): Promise<((signal: AbortSignal, check: (ram: number, card: boolean) => Promise<void>) => Promise<void>) | undefined> {
    const revision = ++this.#residency
    const saved: { id: string; at: Access; context: number; keepAlive: number | string; name: string; ram: number; card: boolean }[] = []
    for (const [id, settings] of this.#loaded) {
      const model = this.#find(id)
      if (!model) { this.#loaded.delete(id); continue }
      const at = await this.#access(model.saved).catch(() => null)
      if (!at) continue
      const loaded = await ollama.loaded!(at).catch(() => null)
      if (revision !== this.#residency) break
      const found = loaded?.find((m) => m.name === model.found.name)
      if (loaded && !found) { this.#loaded.delete(id); continue }
      if (!found) continue
      const context = found.contextTokens ?? settings.context
      try { await pictureResidency(at, found.name, context, 0, AbortSignal.timeout(3_000)) } catch { continue }
      if (revision !== this.#residency) break
      this.#loaded.delete(id)
      saved.push({ id, at, context, name: found.name, keepAlive: settings.keepAlive, ram: Math.max(0, found.bytes - found.onCard), card: found.onCard > 0 })
    }
    if (!saved.length) return
    let used = false
    return async (signal, check) => {
      if (used) return
      used = true
      for (const { id, at, name, context, keepAlive, ram, card } of saved) {
        if (revision !== this.#residency || signal.aborted) return
        const model = this.#find(id)
        if (!model || model.saved.address !== at.address || model.found.name !== name) continue
        await check(ram, card)
        if (revision !== this.#residency || signal.aborted) return
        if (this.#find(id)?.saved !== model.saved) continue
        await pictureResidency(at, name, context, keepAlive, AbortSignal.any([signal, AbortSignal.timeout(30_000)]))
        this.#loaded.set(id, { context, keepAlive })
        const live = this.#live.get(model.saved.id)
        if (live) { live.loaded = await ollama.loaded!(at).catch(() => live.loaded); this.#changed() }
      }
    }
  }
}
const RATIO = 0.28
/** Tokens per second a model in the cloud writes, about. */
const HIDDEN = 50
/** It thought for longer than the user allows. */
class TooLong extends Error { override name = 'TooLong' }
/** What such a thought cost. */
const PAID = new WeakMap<object, { cost: Cost | null | undefined; written: number; seconds: number }>()
const FREE: Price = { input: 0, cached: 0, output: 0 }
/** With money for fewer tokens than this an answer makes no sense. */
const LEAST = 300
/** A company's address leads into the cloud. Only an address of the user's own can be closer. */
const whereOf = (s: Pick<Saved, 'kind' | 'address'>): Where => {
  const where = providerOf(s.kind).ownAddress ? whereIs(s.address) : 'cloud'
  return s.kind === 'company' && where === 'here' ? 'network' : where
}
function letters(turns: Turn[], extras: Extras): number {
  return turns.reduce((n, t) => n + 16 + t.content.length + (t.reasoning_content?.length ?? 0) + (t.tool_calls?.reduce((k, c) => k + c.function.name.length + c.function.arguments.length + 40, 0) ?? 0), extras.tools ? JSON.stringify(extras.tools).length : 0)
}
/** Whom the words went to. A cloud model of the local Ollama runs at Ollama, not here. */
function placeOf(s: Saved, m: ConnectedModel): string { return s.kind === 'ollama' && m.where === 'cloud' ? providerOf('ollama-cloud').name : s.name }
