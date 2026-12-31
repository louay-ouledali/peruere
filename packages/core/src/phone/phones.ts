import { z } from 'zod'
import { BRAND, type AppEvent, type Message, type PhoneStatus, type PocketApi, type Push, type Risk, type Session, type Topic, type WaitingMessage, type ScheduleCard } from '@app/shared'
import { openSafe, type Safe } from '../connector/keys.ts'
import type { Service } from '../service.ts'
import { NeedsOwner, TALKING, type Talk } from '../server/talk.ts'
import { message } from '../util/text.ts'
import { named, without } from '../sessions/unkept.ts'
import { unseen } from '../bots/seen-tool.ts'
import { FOR_APP, needsOwner } from './allowed.ts'
import { Book } from './book.ts'
import { makeCertificate, makeKey, stillGood } from './certificate.ts'
import { openDoor, type OpenDoor } from './door.ts'
import { foldersIn } from './folders.ts'
import { homes, type Home } from './home.ts'
import { Pairing } from './pairing.ts'
import { holds, Numbers, pinOf, REQUEST, SIGNED } from './proof.ts'
import { short } from './short.ts'
import { forOlder, NEW_WORDS } from './words.ts'

type Commanding = { begins?: { kind: string } | null; also?: { kind: string }[] | null }
/** A schedule that runs a command of the user, by any of the things that wake it. */
const commands = (s: Commanding | undefined): boolean => !!s && [s.begins, ...s.also ?? []].some((b) => b?.kind === 'check')
export interface PhonesOptions {
  homes?: () => Home[]
  port?: number
  now?: () => number
  /** How often it looks whether the network is still the same. */
  watchMs?: number
}
/** Kept once chosen, because paired phones know this address and port. */
const PORT = 47_615
const MOST_WAITING = 50

/** What a phone hears without asking. The status of the door is never among it, because it holds the code. */
const NEWS = new Set<Topic>(['rehearse', 'listen', 'steered', 'asked', 'news', 'quiet', 'event', 'answer.delta', 'tool.output', 'sessions', 'context', 'waiting', 'offers', 'engine', 'meter', 'download', 'connections', 'control', 'voice', 'terminals', 'run', 'team', 'schedules', 'night', 'schedule.news', 'collections', 'day', 'follow', 'follow.news', 'bots', 'settings', 'web', 'web.found', 'services', 'shop.front', 'shop.cards', 'profiles', 'better', 'engines.races', 'talk', 'memory', 'learned', 'work', 'project.changed', 'prompts', 'notes', 'notes.help', 'app.go'])
const proof = z.strictObject({ number: z.string().max(100), text: z.string().max(400_000), by: SIGNED })

type Pocket = { [M in keyof PocketApi]: (input: PocketApi[M]['in']) => PocketApi[M]['out'] | Promise<PocketApi[M]['out']> }

/** Phones in the home network: the door, who may come in, and the messages that wait for their turn. */
export class Phones {
  #service: Service
  #o: PhonesOptions
  #book: Book
  #pairing: Pairing
  #folder: string
  #safe: Promise<Safe> | null = null
  #door: OpenDoor | null = null
  #why: string | null = null
  #watch: NodeJS.Timeout | null = null
  /** Opening and closing one after the other. */
  #turn: Promise<unknown> = Promise.resolve()
  #sending = new Set<string>()
  /** The talk each phone began last. */
  #talks = new Map<string, string>()
  /** Whether this talk is held on a phone. */
  talks(id: string): boolean { return [...this.#talks.values()].includes(id) }
  #tick: NodeJS.Timeout | null = null
  #closed = false

  constructor(service: Service, folder: string, options: PhonesOptions = {}) {
    this.#service = service
    this.#folder = folder
    this.#o = options
    this.#book = new Book(service.log.db, options.now)
    this.#pairing = new Pairing(() => this.#changed(), options.now)
    service.log.onAppend((e) => this.#onEvent(e))
    service.onPush((topic, data) => { if (topic === 'schedule.news') this.#keep(data as Push['schedule.news']) })
  }
  /** After a start: opens the door if the user left it open, and sends what waits. */
  async begin(): Promise<void> {
    if (this.#book.door?.on) { await this.#settle(); this.#look() }
    for (const s of new Set(this.#book.waiting().map((m) => m.sessionId))) void this.#next(s)
  }

  /** A reminder waits for every phone that isn't connected at this moment. */
  #keep(news: Push['schedule.news']): void {
    if (!news.says || this.#closed) return
    for (const p of this.#book.phones()) if (!this.#door?.here(p.id)) this.#book.remind(p.id, news)
  }

  status(): PhoneStatus {
    const d = this.#book.door, on = !!d?.on, open = !!this.#door
    return {
      on, open, why: on && !open ? this.#why : null, link: open ? `https://${d!.address}:${d!.port}/` : null,
      addresses: this.#homes().map(({ address, name }) => ({ address, name })), pin: d?.certificate ? pinOf(d.certificate) : null,
      pairing: this.#pairing.code, asking: this.#pairing.asking, phones: this.#book.phones().map((p) => ({ ...p, here: !!this.#door?.here(p.id) })),
    }
  }
  #homes(): Home[] { return (this.#o.homes ?? homes)() }
  #changed(): void {
    if (this.#closed) return
    this.#service.push('phones', this.status())
    if (this.#tick) clearTimeout(this.#tick)
    // A code or a question that ran out disappears from the screen too.
    this.#tick = this.#pairing.code || this.#pairing.asking ? setTimeout(() => this.#changed(), 5_000) : null
    this.#tick?.unref()
  }

  async open(address: string): Promise<PhoneStatus> {
    const home = this.#homes().find((h) => h.address === address)
    if (!home) throw new Error('This computer doesn\'t have this address any more. Choose another one.')
    this.#safe ??= openSafe(this.#folder)
    const old = this.#book.door
    if (!old || old.address !== address || !stillGood(old.certificate, address, this.#o.now?.())) {
      // The app on a phone knows this computer by its key, so the key stays when the address or the certificate changes.
      const safe = await this.#safe
      let key = makeKey()
      if (old) try { key = safe.show(old.key) } catch { /* Made on another computer. */ }
      this.#book.door = { address, port: old?.port ?? this.#o.port ?? PORT, key: safe.hide(key), certificate: makeCertificate(address, BRAND.name, key, this.#o.now?.()), on: true }
      await this.#shut()
    } else this.#book.door = { ...old, on: true }
    await this.#settle()
    this.#look()
    if (!this.#door) { const why = this.#why; await this.close(); throw new Error(why ?? 'It could not be opened.') }
    this.#changed()
    return this.status()
  }
  async close(): Promise<PhoneStatus> {
    const d = this.#book.door
    if (d) this.#book.door = { ...d, on: false }
    if (this.#watch) clearInterval(this.#watch)
    this.#watch = null
    this.#pairing.cancel()
    await this.#shut()
    this.#changed()
    return this.status()
  }
  pair(): PhoneStatus { if (!this.#door) throw new Error('Turn on access for phones first.'); this.#pairing.begin(); return this.status() }
  cancel(): PhoneStatus { this.#pairing.cancel(); return this.status() }
  admit(phone: string, yes: boolean): PhoneStatus { this.#pairing.decide(phone, yes); return this.status() }
  remove(phone: string): PhoneStatus { for (const id of this.#book.remove(phone)) this.#service.files.drop(id); this.#door?.cut(phone); this.#changed(); this.#news(); return this.status() }
  /** The app closes. What the user turned on stays turned on. */
  async end(): Promise<void> {
    this.#closed = true
    if (this.#watch) clearInterval(this.#watch)
    if (this.#tick) clearTimeout(this.#tick)
    await this.#shut()
  }

  #look(): void { this.#watch ??= setInterval(() => { void this.#settle() }, this.#o.watchMs ?? 20_000).unref() }
  #shut(): Promise<void> { return this.#inTurn(async () => { const d = this.#door; this.#door = null; await d?.close() }) }
  #inTurn(run: () => Promise<void>): Promise<void> { const p = this.#turn.then(run); this.#turn = p.catch(() => {}); return p }
  /** The door is open exactly while the computer has the address the user chose. In another network it stays shut. */
  #settle(): Promise<void> {
    return this.#inTurn(async () => {
      const d = this.#book.door, was = this.#door, why = this.#why
      if (this.#closed || !d?.on) return
      const home = this.#homes().find((h) => h.address === d.address)
      if (!home) { this.#door = null; this.#why = `This computer is not at ${d.address} right now, so phones can't reach it. In a new network, turn it off and on again.`; await was?.close() }
      else if (!was) await this.#unlock(home, d.port).catch((e: unknown) => { this.#why = message(e) })
      if (was !== this.#door || why !== this.#why) this.#changed()
    })
  }
  async #unlock(home: Home, port: number): Promise<void> {
    const d = this.#book.door!
    const key = (await (this.#safe ??= openSafe(this.#folder))).show(d.key)
    const start = (at: number): Promise<OpenDoor> => openDoor({
      home, port: at, key, certificate: d.certificate,
      knock: (code, name, keys) => this.#pairing.knock(code, name, keys),
      collect: (token) => { const got = this.#pairing.collect(token); if (typeof got === 'string') return got; const phone = this.#book.add(got.name, got.keys); this.#changed(); return { phone } },
      known: (p) => { const k = this.#book.keys(p); return k && { phone: k.known, key: k.keys.phone } }, line: (p) => this.#line(p.id), onHere: (p) => { if (!this.#closed && this.#book.has(p)) { this.#book.saw(p); this.#changed() } },
    })
    const first = !this.#book.phones().length
    this.#door = await start(port).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'EADDRINUSE') throw e
      // Paired phones know this port, so only without any the app takes another one.
      if (!first) throw new Error(`Another program uses port ${port}, which your phones know. Close it, or turn this off and on again.`)
      return start(0)
    })
    this.#why = null
    if (this.#door.port !== d.port) this.#book.door = { ...d, port: this.#door.port }
  }

  /** Everything the window can do. What changes the rules needs the owner's signature under exactly this request. */
  #line(phone: string): Talk {
    const pocket = this.#pocket(phone), { handlers } = this.#service, numbers = new Numbers(this.#o.now), terminals = new Set<string>()
    let folders = false, wrong = 0, older = true
    const pin = pinOf(this.#book.door!.certificate)
    return {
      schemas: FOR_APP, allowed: () => this.#book.has(phone),
      proven: (method, given) => {
        const p = proof.safeParse(given), key = this.#book.keys(phone)?.keys.owner
        if (!p.success || !key || !numbers.use(p.data.number) || !holds(key, REQUEST(pin, p.data.number, method, p.data.text), p.data.by)) {
          if (++wrong >= 5) this.#door?.cut(phone)
          throw new Error('This was not signed by the owner of the phone, or too late. Try again.')
        }
        return JSON.parse(p.data.text) as unknown
      },
      permit: (method, input, proven) => {
        const terminal = /^terminals\.(write|resize|read|close)$/.test(method)
        // One yes opens a terminal, takes up one that runs already, or opens the list of folders. What follows on the same line belongs to it.
        if (proven || !needsOwner(method, input, () => this.#risk(input as { sessionId: string; callId: string })) || (terminal && terminals.has((input as { id: string }).id)) || (method === 'pocket.folders' && folders)) return
        throw new NeedsOwner()
      },
      run: async (method, input) => {
        // A chat that isn't kept is only at the computer. For a phone it isn't there, because the app on it keeps what it sees.
        if (named(input).some((x) => this.#service.log.isUnkept(x))) throw new Error('This chat no longer exists.')
        // A command that runs by itself is allowed at the computer only.
        if (method === 'schedules.add' || method === 'schedules.change') {
          const given = input as { id?: string; on?: boolean } & Commanding, there = method === 'schedules.change' && this.#service.schedules.list().some((s) => s.id === given.id && commands(s))
          if (commands(given) || (there && !(given.on === false && Object.keys(given).length === 2))) throw new Error('A bot that runs a command can only be set up and changed at the computer.')
        }
        // The same for the card that asks for one.
        if (method === 'tools.answer') {
          const { sessionId, callId, decision, schedule } = input as { sessionId: string; callId: string; decision: string; schedule?: Commanding }
          const asked = decision === 'no' ? undefined : this.#service.sessions.messages(sessionId).flatMap((m) => m.steps?.flatMap((s) => s.calls) ?? []).find((c) => c.id === callId && c.tool === 'set_schedule')
          if (decision !== 'no' && (commands(schedule) || commands((asked?.input as ScheduleCard | undefined)?.schedule))) throw new Error('A bot that runs a command can only be set up and changed at the computer.')
        }
        if (method === 'sessions.create' && (input as { unkept?: boolean }).unkept) throw new Error('A chat that isn\'t kept can only be started at the computer.')
        if (method === 'pocket.knows') { const { words } = input as { words: string[] }; older = NEW_WORDS.some((w) => !words.includes(w)); return null }
        if (method === 'pocket.number') return { number: numbers.make() }
        if (method === 'pocket.folders') { folders = true; return foldersIn((input as { at: string | null }).at) }
        // A phone hears and steers only its own talk, not the one at the computer or on another phone.
        if (TALKING.test(method) && method !== 'talk.start' && this.#talks.get(phone) !== (input as { id: string }).id) throw new Error('This talk belongs to another device.')
        if (this.#service.testingCard && (method === 'better.stop' || method === 'engine.stop')) throw new Error('Stop the card test at the computer.')
        if (method === 'talk.start' && this.#service.talk.status().now) throw new Error('A talk is going on already. End it first.')
        // Nobody opens the microphone of the computer from afar.
        if (method === 'talk.set' && (input as { byName?: boolean }).byName) throw new Error('Turn this on at the computer.')
        if (method === 'talk.start') this.#talks.set(phone, (input as { id: string }).id)
        const out = await (method.startsWith('pocket.') ? (pocket[method as keyof Pocket] as (v: unknown) => unknown)(input) : (handlers[method as keyof typeof handlers] as (v: unknown) => unknown)(input))
        if (method === 'sessions.list') { const list = (out as Session[]).filter((s) => !s.unkept); return older ? forOlder(list) : list }
        if (method === 'sessions.messages') { const list = unseen(short(out as Message[])); return older ? forOlder(list) : list }
        if (method === 'terminals.open') terminals.add((out as { id: string }).id)
        if (method === 'terminals.read') terminals.add((input as { id: string }).id)
        return method === 'terminals.open' || !method.startsWith('phones.') || method === 'phones.waiting' ? (older ? forOlder(out) : out) : null
      },
      listen: (send) => {
        for (const news of this.#book.reminders(phone)) send('schedule.news', news)
        return this.#service.onPush((topic, data) => {
          const left = without(topic, data, (x) => this.#service.log.isUnkept(x))
          if (!left) return
          if (topic === 'terminal.output' ? terminals.has((data as { id: string }).id) : topic.startsWith('talk.') ? this.#talks.get(phone) === (data as { id: string }).id : NEWS.has(topic) && (topic !== 'schedule.news' || !!(data as Push['schedule.news']).says)) send(topic, older ? forOlder(unseen(left.data)) : unseen(left.data))
        }, true)
      },
    }
  }
  /** How risky the call is that waits for this answer. One that isn't found counts as risky. */
  #risk({ sessionId, callId }: { sessionId: string; callId: string }): Risk {
    const asking = this.#service.sessions.messages(sessionId).flatMap((m) => m.steps ?? []).flatMap((s) => s.calls).filter((c) => c.id === callId && c.state === 'asking')
    return asking.length && asking.every((c) => c.risk !== 'risky') ? 'change' : 'risky'
  }
  #pocket(phone: string): Pocket {
    return {
      'pocket.waiting': () => this.waiting(),
      'pocket.send': (m) => {
        this.#service.sessions.get(m.sessionId)
        if (this.#book.waiting().length >= MOST_WAITING) throw new Error('Too many messages wait already. Remove some first.')
        if (this.#book.knows(m.id)) return
        const { files, chat } = this.#service, sent = m.files?.length ? files.claim(m.sessionId, m.files, chat.goneFiles(m.sessionId)) : []
        if (this.#book.take(phone, m, sent)) {
          files.mark(sent.map((f) => f.id), 'waits')
          this.#news(); void this.#next(m.sessionId)
        }
      },
      'pocket.offers': () => this.#service.files.offers(),
      'pocket.took': ({ id: f }) => this.#service.files.offer(f, false),
      'pocket.go': ({ id: m }) => this.go(m),
      'pocket.drop': ({ id: m }) => this.drop(m),
      'pocket.new': ({ from }) => this.#new(from),
      'pocket.knows': () => { throw new Error('Unknown request.') },
      'pocket.number': () => { throw new Error('Unknown request.') },
      'pocket.folders': () => { throw new Error('Unknown request.') },
      // The answer goes out before the line is cut.
      'pocket.leave': () => { setTimeout(() => this.remove(phone), 50) },
    }
  }
  /** The newest session of each kind and folder. Its folder and level are what a phone may use again. */
  #places(): Session[] {
    const seen = new Set<string>()
    return this.#service.sessions.list().filter((s) => { const k = JSON.stringify([s.kind, s.folder]); if (s.kind === 'chat' || seen.has(k)) return false; seen.add(k); return true })
  }
  async #new(from: string | null): Promise<{ id: string }> {
    const { handlers, sessions } = this.#service
    if (from === null) return { id: (await handlers['sessions.create']({ kind: 'chat' })).id }
    const was = sessions.get(from), place = this.#places().find((s) => s.kind === was.kind && s.folder === was.folder)
    if (!place) throw new Error('Start this one on the computer.')
    const made = await handlers['sessions.create']({ kind: place.kind, ...(place.folder ? { folder: place.folder } : {}) })
    sessions.update(made.id, { permission: place.permission })
    return { id: made.id }
  }
  go(m: string): void { const w = this.#find(m); this.#book.back(m, null); this.#news(); void this.#next(w.sessionId) }
  drop(m: string): void {
    const w = this.#find(m), { files, chat } = this.#service, before = w.files?.length ? chat.goneFiles(w.sessionId) : null
    // A file of a message the user went back from belongs to that one too.
    for (const f of w.files ?? []) if (before!.has(f.id)) files.mark([f.id], 'sent'); else files.drop(f.id)
    this.#book.gone(m); this.#news()
  }
  waiting(): WaitingMessage[] { return this.#book.waiting() }
  #find(m: string): WaitingMessage { const w = this.#book.waiting().find((x) => x.id === m); if (!w) throw new Error('This message is no longer waiting.'); return w }
  #news(): void { if (!this.#closed) this.#service.push('waiting', this.waiting()) }

  /** The oldest message of a session goes when the session is free. After a stop or an error nothing goes by itself: the user stopped it for a reason. */
  #onEvent(e: AppEvent): void {
    if (e.type === 'session.deleted') this.#book.forget(e.sessionId)
    else if (e.type === 'answer.stopped' || (e.type === 'notes.ended' && e.how === 'stopped')) this.#book.hold(e.sessionId, 'The chat was stopped.')
    else if (e.type === 'answer.failed') this.#book.hold(e.sessionId, 'The answer before it failed.')
    else if (e.type !== 'answer.done' && e.type !== 'notes.ended') return
    this.#news()
    if (e.type === 'answer.done' || e.type === 'notes.ended') void this.#next(e.sessionId)
  }
  async #next(session: string): Promise<void> {
    if (this.#sending.has(session)) return
    this.#sending.add(session)
    let gone = false
    try {
      for (let i = 0; this.#service.chat.working(session); i++) {
        // An answer is written down a moment before its session is free. A session that works on brings its own event.
        if (i >= 50) return
        await new Promise((r) => setTimeout(r, 20))
      }
      const m = this.#book.waiting().find((x) => x.sessionId === session && !x.held)
      if (this.#closed || !m) return
      this.#book.going(m.id)
      try { await this.#service.say(session, m.text, 'phone', m.files?.map((f) => f.id), undefined, m.to); this.#book.gone(m.id); gone = true } catch (e) { if (this.#closed) return; this.#book.back(m.id, this.#service.chat.working(session) ? null : message(e)) }
      this.#news()
    } finally { this.#sending.delete(session) }
    // An answer the app gives itself is there before the message counts as sent, so its end found the way still closed.
    if (gone && !this.#closed && !this.#service.chat.working(session)) void this.#next(session)
  }
}
