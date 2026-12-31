import type { Fetch, Reply } from '../web/gate.ts'
import { USER_AGENT } from '../web/net.ts'
import { letterOf } from '../web/page.ts'
import { wait } from '../util/wait.ts'
import { answerTo, examples, LOOKED, MAIL_MOST, OWN, prepared, subjectOf, writerOf } from './answers.ts'
import { between, dayOf, freeEnd, freeTime, HOUR, list, MANY, next, object, peopleIn, some, timeOf, timeWords, TOO_MANY, when, word, type Obj } from './common.ts'
import { counted, GLANCE, nextOf } from './glance.ts'
import { Gone, SaidNo, type Brought, type Item, type Key, type Line } from './line.ts'

/**
 * Outlook mail and calendar over Microsoft Graph v1.0. Read on learn.microsoft.com on 30 December 2026: listing and searching messages ($search in the manner of KQL),
 * sendMail, reply, createReply, move, calendarView, events, immutable ids, throttling (429 with Retry-After), and at the identity platform the code flow with PKCE,
 * redirect addresses (the port of `localhost` is ignored) and app registration.
 */
const ME = 'https://graph.microsoft.com/v1.0/me/'
type Input = Readonly<Record<string, string>>
/** Ids of Graph are long rows of letters that may hold `+`, `/` and `=`. Anything else is never put into an address, and these are written so they stay one part of it. */
const ID = /^[\w+/=-]{1,1100}$/
const part = (id: string): string => encodeURIComponent(id)
/** So long the app waits when Microsoft says it was asked too often. Longer than that it only says so. */
const PATIENCE = 30
const MAIL = 'id,subject,from,receivedDateTime,bodyPreview,webLink', EVENT = 'id,subject,start,end,isAllDay,location,attendees,body,webLink,isCancelled,showAs,responseStatus'
/** A search over many appointments never goes on for ever. */
const MOST_EVENTS = 500

const person = (v: unknown): string | undefined => { const a = object(object(v)['emailAddress']), at = word(a['address']), name = word(a['name'], 100); return at ? (name && name !== at ? `${name} <${at}>` : at) : name }
const to = (all: string[]): Obj[] => all.map((address) => ({ emailAddress: { address } }))
/** Only a page at Microsoft is offered to be opened. */
const page = (v: unknown): string | undefined => { const a = word(v, 2_000); return a && /^https:\/\/outlook\.(?:office|office365|live)\.com\//.test(a) ? a : undefined }
const words = (body: unknown): string => { const b = object(body), t = typeof b['content'] === 'string' ? b['content'] : ''; return String(b['contentType']).toLowerCase() === 'html' ? letterOf(t) : t.trim() }
/** Times come in UTC, as asked for. A whole day is the day whose midnight is nearest, wherever it was made. */
const span = (e: Obj): { from: Date; to: Date; day: boolean } | null => {
  const read = (v: unknown): number => Date.parse(`${String(object(v)['dateTime']).slice(0, 19)}Z`), a = read(e['start']), b = read(e['end']), day = e['isAllDay'] === true
  if (Number.isNaN(a)) return null
  const local = (ms: number): Date => when(new Date(ms + 12 * HOUR).toISOString().slice(0, 10)).at
  const from = day ? local(a) : new Date(a)
  return { from, to: Number.isNaN(b) ? from : day ? local(b) : new Date(b), day }
}
const utc = (d: Date): Obj => ({ dateTime: d.toISOString().slice(0, 19), timeZone: 'UTC' })
/** A whole day is written as its date at midnight, so no time zone moves it. */
const point = (w: { at: Date; day: boolean }): Obj => (w.day ? { dateTime: `${dayOf(w.at)}T00:00:00`, timeZone: 'UTC' } : utc(w.at))
const declined = (e: Obj): boolean => object(e['responseStatus'])['response'] === 'declined'

const address = (v: unknown): string => String(object(object(v)['emailAddress'])['address'] ?? '')
export class Outlook implements Line {
  #id: string
  #key: Key
  #fetch: Fetch
  #now: () => number
  #pause: (ms: number, signal: AbortSignal) => Promise<void>
  dates?: Line['dates']
  constructor(id: string, key: Key, fetch: Fetch, now: () => number = Date.now, pause: (ms: number, signal: AbortSignal) => Promise<void> = wait) {
    this.#id = id; this.#key = key; this.#fetch = fetch; this.#now = now; this.#pause = pause
    if (id !== 'outlook-calendar') return
    this.dates = async (from, until, signal) => (await this.#events(new Date(from), new Date(until), signal, 250)).filter((e) => !declined(e)).flatMap((e) => {
      const s = span(e), where = word(object(e['location'])['displayName'])
      return s ? [{ title: word(e['subject']) ?? 'No title', at: s.from.toISOString(), until: s.to.toISOString(), from: '', ...(s.day ? { allDay: true as const } : {}), ...(where ? { where } : {}) }] : []
    })
  }
  async connect(): Promise<void> { /* each question stands alone */ }
  async close(): Promise<void> { /* nothing stays open */ }

  async glance(signal: AbortSignal): Promise<string | null> {
    const now = this.#now()
    if (this.#id === 'outlook-mail') return counted(Number((await this.#ask(`${ME}mailFolders/inbox?$select=unreadItemCount`, signal))['unreadItemCount']), (n) => `${n} unread`, GLANCE.most)
    const events = await this.#events(new Date(now), new Date(now + GLANCE.ahead * 24 * HOUR), signal, 10)
    return nextOf(events.flatMap((e) => { const s = span(e); return s ? [{ title: word(e['subject']) ?? '', at: s.from.toISOString(), from: '', ...(s.day ? { allDay: true as const } : {}) }] : [] }), now)
  }
  async call(action: string, i: Input, signal: AbortSignal): Promise<Brought> {
    if (i['item'] !== undefined && !ID.test(i['item'])) throw new SaidNo('This is not there.')
    return this.#id === 'outlook-mail' ? this.#mail(action, i, i['item'] ?? '', signal) : this.#calendar(action, i, i['item'] ?? '', signal)
  }

  async #mail(action: string, i: Input, at: string, signal: AbortSignal): Promise<Brought> {
    switch (action) {
      case 'search_mail': {
        // "in:inbox" is how the app itself asks for the newest, and models write it too.
        const said = i['text']!.trim(), inbox = /^in:inbox\b/i.test(said), find = said.replace(/^in:inbox\b/i, '').replace(/["\\]/g, ' ').trim()
        const query = new URLSearchParams({ $top: '12', $select: MAIL, ...(find ? { $search: `"${find}"` } : { $orderby: 'receivedDateTime desc' }) })
        const all = list((await this.#ask(`${ME}${inbox ? 'mailFolders/inbox/' : ''}messages?${query}`, signal))['value'])
        return { items: all.filter((m) => ID.test(String(m['id']))).map((m) => this.#mailed(m, word(m['bodyPreview'], 400) ?? '')) }
      }
      case 'read_mail': {
        const m = await this.#ask(`${ME}messages/${part(at)}?$select=${MAIL},toRecipients,body,hasAttachments`, signal)
        const files = m['hasAttachments'] === true ? list((await this.#ask(`${ME}messages/${part(at)}/attachments?$select=name`, signal))['value']).flatMap((a) => word(a['name']) ?? []) : []
        const sent = list(m['toRecipients']).flatMap((r) => person(r) ?? []).slice(0, 20).join(', ')
        return { items: [this.#mailed(m, [sent && `To ${sent}`, files.length ? `Attached: ${files.join(', ')}` : '', words(m['body']).slice(0, MANY)].filter(Boolean).join('\n'))] }
      }
      case 'write_draft': await this.#ask(`${ME}messages`, signal, { subject: i['title'] ?? '', body: { contentType: 'Text', content: i['text']! }, ...(i['to'] ? { toRecipients: to(peopleIn(i['to'])) } : {}) }); return {}
      case 'send_mail': await this.#ask(`${ME}sendMail`, signal, { message: { subject: i['title']!, body: { contentType: 'Text', content: i['text']! }, toRecipients: to(peopleIn(i['to']!)) } }); return {}
      case 'reply': {
        await this.#writer(at, signal)
        // A body keeps the lines as they are. It takes the place of “comment”: Graph takes only one of the two.
        await this.#ask(`${ME}messages/${part(at)}/reply`, signal, { message: { body: { contentType: 'Text', content: i['text']! } } })
        return {}
      }
      case 'draft_reply': {
        await this.#writer(at, signal)
        // The words go along at once, so no empty draft stays behind when the connection breaks.
        await this.#ask(`${ME}messages/${part(at)}/createReply`, signal, { message: { body: { contentType: 'Text', content: i['text']! } } })
        return {}
      }
      // Not in the table: only the app asks who an answer goes to.
      case 'writer_of': {
        const m = await this.#ask(`${ME}messages/${part(at)}?$select=subject,from,replyTo`, signal)
        let by: string | undefined
        try { by = writerOf({ from: address(m['from']), replyTo: list(m['replyTo']).map(address) }) } catch (e) { if (!(e instanceof SaidNo)) throw e }
        return { items: [{ id: at, title: subjectOf(String(m['subject'] ?? '')), ...some({ by }) }] }
      }
      case 'prepare_reply': {
        const m = await this.#ask(`${ME}messages/${part(at)}?$select=${MAIL},toRecipients,replyTo,body,hasAttachments,internetMessageHeaders`, signal)
        const head = (name: string): string | undefined => word(list(m['internetMessageHeaders']).find((h) => String(h['name']).toLowerCase() === name)?.['value'])
        const to = answerTo({ from: address(m['from']), replyTo: list(m['replyTo']).map(address), unsubscribe: head('list-unsubscribe'), auto: head('auto-submitted') })
        const wrote = async (how: Record<string, string>): Promise<Obj[]> => list((await this.#ask(`${ME}mailFolders/sentitems/messages?${new URLSearchParams({ $top: String(LOOKED), $select: 'from,body', ...how })}`, signal))['value'])
        let all = await wrote({ $search: `"to:${to}"` }), sent = examples(all.map((x) => words(x['body'])))
        if (!sent.length) { all = await wrote({ $orderby: 'sentDateTime desc' }); sent = examples(all.map((x) => words(x['body']))) }
        // Whoever writes from an address that stands on sent mails is the user.
        if (all.some((x) => address(x['from']).toLowerCase() === to.toLowerCase())) throw new SaidNo(OWN)
        const files = m['hasAttachments'] === true ? list((await this.#ask(`${ME}messages/${part(at)}/attachments?$select=name`, signal))['value']).flatMap((a) => word(a['name']) ?? []) : []
        const got = list(m['toRecipients']).flatMap((r) => person(r) ?? []).slice(0, 20).join(', ')
        return prepared({ service: this.#id, id: at, to, subject: String(m['subject'] ?? ''), mail: this.#mailed(m, [got && `To ${got}`, files.length ? `Attached: ${files.join(', ')}` : '', words(m['body']).slice(0, MAIL_MOST)].filter(Boolean).join('\n')), sent })
      }
      case 'trash_mail': await this.#ask(`${ME}messages/${part(at)}/move`, signal, { destinationId: 'deleteditems' }); return {}
    }
    throw new SaidNo('Outlook Mail can\'t do that.')
  }
  /** Whoever wrote the mail. Microsoft sends an answer where the mail asks for it, so it has to ask for the writer. */
  async #writer(at: string, signal: AbortSignal): Promise<string> {
    const m = await this.#ask(`${ME}messages/${part(at)}?$select=from,replyTo`, signal)
    return writerOf({ from: address(m['from']), replyTo: list(m['replyTo']).map(address) })
  }
  #mailed(m: Obj, text: string): Item {
    const at = Date.parse(String(m['receivedDateTime'])), date = Number.isNaN(at) ? null : new Date(at)
    return { id: String(m['id']), title: word(m['subject'], 200) ?? 'No subject', ...some({ address: page(m['webLink']), by: person(m['from'])?.slice(0, 200), date: date ? `${dayOf(date)} ${timeOf(date)}` : undefined, text }) }
  }

  /** The appointments between two moments, one by one where they repeat. Further pages are asked only at Microsoft's own address. */
  async #events(from: Date, until: Date, signal: AbortSignal, most = 40): Promise<Obj[]> { return (await this.#span(from, until, signal, most)).events }
  /** `more`: there are others that were not brought. */
  async #span(from: Date, until: Date, signal: AbortSignal, most: number): Promise<{ events: Obj[]; more: boolean }> {
    let url: string | undefined = `${ME}calendarView?${new URLSearchParams({ startDateTime: from.toISOString(), endDateTime: until.toISOString(), $orderby: 'start/dateTime', $top: String(Math.min(most, 100)), $select: EVENT })}`
    const all: Obj[] = []
    let more = false
    for (let pages = 0; url && all.length < most && pages < 10; pages++) {
      const got: Obj = await this.#ask(url, signal), link = got['@odata.nextLink']
      all.push(...list(got['value']).filter((e) => e['isCancelled'] !== true))
      more = typeof link === 'string'
      url = typeof link === 'string' && link.startsWith(ME) ? link : undefined
    }
    return { events: all.slice(0, most), more: more || all.length > most }
  }
  async #calendar(action: string, i: Input, at: string, signal: AbortSignal): Promise<Brought> {
    switch (action) {
      case 'list_events': { const { from, to: until } = between(i, 7, this.#now()); return { items: (await this.#events(from, until, signal)).map((e) => this.#dated(e)) } }
      case 'search_events': {
        // The view of a time span can't search, so the words are looked for here. What comes is looked at first.
        const now = this.#now(), sought = i['text']!.toLowerCase().split(/\s+/).filter(Boolean)
        const fits = (e: Obj): boolean => { const all = [e['subject'], object(e['location'])['displayName'], words(e['body']), ...list(e['attendees']).map(person)].join(' ').toLowerCase(); return sought.every((w) => all.includes(w)) }
        const found = (await this.#events(new Date(now), new Date(now + 365 * 24 * HOUR), signal, MOST_EVENTS)).filter(fits)
        if (found.length < 20) found.push(...(await this.#events(new Date(now - 180 * 24 * HOUR), new Date(now), signal, MOST_EVENTS)).filter((e) => fits(e) && !found.some((f) => f['id'] === e['id'])))
        return { items: found.slice(0, 20).map((e) => this.#dated(e)) }
      }
      case 'find_free_time': {
        const { from, to: until } = between(i, 1, this.#now()), end = freeEnd(from, until)
        // Whole days, such as a birthday, and what the user marked as free take no time away.
        const { events, more } = await this.#span(from, end, signal, 250)
        if (more) throw new SaidNo(TOO_MANY)
        const taken = events.filter((e) => e['showAs'] !== 'free' && !declined(e)).flatMap((e) => { const s = span(e); return s && !s.day ? [s] : [] })
        return { text: freeTime(taken, from, end) }
      }
      case 'create_event': {
        const start = when(i['start']!), end = i['end'] ? when(i['end']) : null, until = end ? (end.day ? next(end.at) : end.at) : start.day ? next(start.at) : new Date(start.at.getTime() + HOUR), people = i['to'] ? peopleIn(i['to']) : []
        if (until <= start.at) throw new SaidNo('The end is before the start.')
        if (end && end.day !== start.day) throw new SaidNo('Give both start and end a time, or both only a day.')
        await this.#ask(`${ME}events`, signal, { subject: i['title'], ...(i['text'] ? { body: { contentType: 'Text', content: i['text'] } } : {}), start: point(start), end: point({ at: until, day: start.day }), ...(start.day ? { isAllDay: true } : {}), ...(people.length ? { attendees: to(people).map((a) => ({ ...a, type: 'required' })) } : {}) })
        return {}
      }
      case 'change_event': {
        if (!i['start'] && !i['end'] && !i['title']) throw new SaidNo('change_event needs a new start, end or title.')
        const change: Obj = i['title'] ? { subject: i['title'] } : {}
        if (i['start'] || i['end']) {
          const now = span(await this.#ask(`${ME}events/${part(at)}?$select=start,end,isAllDay`, signal)), start = i['start'] ? when(i['start']) : now && { at: now.from, day: now.day }, said = i['end'] ? when(i['end']) : null
          if (!start || !now) throw new SaidNo('This appointment has no time that can be moved.')
          // Moved without a new end it stays as long as it was.
          const until = said ? (said.day ? next(said.at) : said.at) : start.day ? (now.day ? new Date(start.at.getFullYear(), start.at.getMonth(), start.at.getDate() + Math.max(1, Math.round((now.to.getTime() - now.from.getTime()) / (24 * HOUR)))) : next(start.at)) : new Date(start.at.getTime() + (now.day ? HOUR : now.to.getTime() - now.from.getTime()))
          if (until <= start.at) throw new SaidNo('The end is before the start.')
          if (said && said.day !== start.day) throw new SaidNo('Give both start and end a time, or both only a day.')
          change['start'] = point(start); change['end'] = point({ at: until, day: start.day }); change['isAllDay'] = start.day
        }
        await this.#ask(`${ME}events/${part(at)}`, signal, change, 'PATCH')
        return {}
      }
      case 'delete_event': await this.#ask(`${ME}events/${part(at)}`, signal, undefined, 'DELETE'); return {}
    }
    throw new SaidNo('Outlook Calendar can\'t do that.')
  }
  #dated(e: Obj): Item {
    const s = span(e), where = word(object(e['location'])['displayName']), people = list(e['attendees']).flatMap((a) => word(object(a['emailAddress'])['address']) ?? []).slice(0, 20), about = words(e['body']).slice(0, 4_000)
    return { id: word(e['id'], 1_100) ?? '', title: word(e['subject']) ?? 'No title', ...some({ date: s ? timeWords(s) : undefined, address: page(e['webLink']), text: [where && `Where: ${where}`, people.length ? `With: ${people.join(', ')}` : '', about].filter(Boolean).join('\n') }) }
  }

  /** The key stands in the head, so it is in no address that somebody writes down. */
  async #send(url: string, signal: AbortSignal, body?: unknown, method?: 'POST' | 'PATCH' | 'DELETE'): Promise<Reply> {
    const sent = method ?? (body === undefined ? undefined : 'POST')
    return this.#fetch(url, { ...(sent ? { method: sent } : {}), headers: { 'user-agent': USER_AGENT, accept: 'application/json', authorization: `Bearer ${await this.#key()}`, prefer: 'outlook.timezone="UTC", IdType="ImmutableId"', ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body !== undefined ? { body } : {}), signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]) })
  }
  async #ask(url: string, signal: AbortSignal, body?: unknown, method?: 'POST' | 'PATCH' | 'DELETE'): Promise<Obj> {
    let r = await this.#send(url, signal, body, method)
    // Turned away for asking too often, nothing was done, so once more is safe.
    const seconds = Number(r.retryAfter)
    if (r.status === 429 && seconds >= 0 && r.retryAfter !== null && seconds <= PATIENCE) { await this.#pause(seconds * 1_000, signal); r = await this.#send(url, signal, body, method) }
    if (r.status >= 200 && r.status < 300) { try { return object(JSON.parse(r.text || '{}')) } catch { throw new Error('Microsoft gave an answer that can\'t be read.') } }
    let said: Obj
    try { said = object(object(JSON.parse(r.text))['error']) } catch { said = {} }
    if (r.status === 401) throw new Gone('The sign-in at Microsoft has ended.')
    if (r.status === 403) throw new SaidNo('Microsoft did not allow this. With an account from work or school, the company may not allow it. Tell the user.')
    if (r.status === 429) throw new SaidNo('Microsoft was asked too often. Wait a few minutes, then try it once more.')
    if (r.status === 404 || r.status === 410) throw new SaidNo('This is not there any more.')
    if (r.status === 400) throw new SaidNo(`Outlook said no: ${word(said['message']) ?? r.status}`)
    throw new Error(`Microsoft answered with an error (${r.status}).`)
  }
}
