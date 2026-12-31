import type { Fetch } from '../web/gate.ts'
import { USER_AGENT } from '../web/net.ts'
import { letterOf } from '../web/page.ts'
import { counted, GLANCE, nextOf } from './glance.ts'
import { answerTo, examples, LOOKED, MAIL_MOST, prepared, subjectOf, writerOf } from './answers.ts'
import { between, dayOf, freeEnd, freeTime, HOUR, list, MANY, next, object, peopleIn, some, spelled, timeOf, timeWords, TOO_MANY, when, word, type Obj } from './common.ts'
import { Gone, SaidNo, type Brought, type Item, type Key, type Line } from './line.ts'
export { peopleIn, when }

/**
 * Google Mail, Calendar and Drive over their plain interfaces, read in the public descriptions of 14 to 16 December 2026 (gmail v1, calendar v3, drive v3).
 * Google also has servers for the protocol of the library. They cost money above a limit from April 2027 on, and these here don't need an account to pay with.
 */
const MAIL = 'https://gmail.googleapis.com/gmail/v1/users/me/', DAYS = 'https://www.googleapis.com/calendar/v3/calendars/primary/events', FILES = 'https://www.googleapis.com/drive/v3/files', UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id'
const NAMES: Record<string, string> = { 'google-mail': 'Gmail API', 'google-calendar': 'Google Calendar API', 'google-files': 'Google Drive API' }
type Input = Readonly<Record<string, string>>
/** What a service calls its things. Anything else is never put into an address. */
const ID = /^[\w-]{1,1100}$/

// Mail
const b64 = (s: string | Buffer): string => Buffer.from(s).toString('base64'), line = (s: string): string => s.replace(/[\r\n]+/g, ' ').trim()
/** Words in the head of a mail that aren't plain letters are written the way of RFC 2047, in pieces of at most 75 signs. */
const headed = (s: string): string => { const t = line(s); if (/^[\x20-\x7e]*$/.test(t) && t.length < 900) return t; const out: string[] = []; let part = ''; for (const c of t) { if (Buffer.byteLength(part + c) > 42) { out.push(part); part = '' } part += c } if (part) out.push(part); return out.map((p) => `=?UTF-8?B?${b64(p)}?=`).join('\r\n ') }
export function letter(o: { to?: string[]; subject: string; text: string; head?: Record<string, string | undefined> }): string {
  const head = { ...(o.to?.length ? { To: o.to.join(', ') } : {}), Subject: headed(o.subject), ...some(o.head ?? {}), 'MIME-Version': '1.0', 'Content-Type': 'text/plain; charset=UTF-8', 'Content-Transfer-Encoding': 'base64' }
  return Buffer.from(`${Object.entries(head).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n${b64(o.text.replace(/\r?\n/g, '\r\n')).replace(/.{76}/g, '$&\r\n')}`).toString('base64url')
}
const headOf = (m: Obj, name: string): string | undefined => word(list(object(m['payload'])['headers']).find((h) => String(h['name']).toLowerCase() === name)?.['value'], 2_000)
function bodyOf(part: Obj, deep = 0): { plain: string[]; page: string[]; files: string[] } {
  const out = { plain: [] as string[], page: [] as string[], files: [] as string[] }, name = word(part['filename']), type = String(part['mimeType'] ?? ''), data = object(part['body'])['data']
  if (name) out.files.push(name); else if (typeof data === 'string') { const t = Buffer.from(data, 'base64url').toString('utf8'); if (type === 'text/plain') out.plain.push(t); else if (type === 'text/html') out.page.push(t) }
  if (deep < 8) for (const p of list(part['parts'])) { const x = bodyOf(p, deep + 1); out.plain.push(...x.plain); out.page.push(...x.page); out.files.push(...x.files) }
  return out
}

// Time
const zone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone
const point = (w: { at: Date; day: boolean }): Obj => (w.day ? { date: dayOf(w.at), dateTime: null, timeZone: null } : { dateTime: w.at.toISOString(), timeZone: zone(), date: null })
/** Only what the service wants to see when something new is made. */
const fresh = (o: Obj): Obj => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null))
const span = (e: Obj): { from: Date; to: Date; day: boolean } | null => { const s = object(e['start']), t = object(e['end']), day = typeof s['date'] === 'string', from = day ? when(s['date'] as string).at : new Date(String(s['dateTime'])), to = day ? when(String(t['date'] ?? s['date'])).at : new Date(String(t['dateTime'])); return Number.isNaN(from.getTime()) ? null : { from, to: Number.isNaN(to.getTime()) ? from : to, day } }

export class Google implements Line {
  #id: string
  #key: Key
  #fetch: Fetch
  #now: () => number
  dates?: Line['dates']
  constructor(id: string, key: Key, fetch: Fetch, now: () => number = Date.now) {
    this.#id = id; this.#key = key; this.#fetch = fetch; this.#now = now
    if (id !== 'google-calendar') return
    // What the user declined is not part of their day.
    this.dates = async (from, to, signal) => (await this.#events(new Date(from), new Date(to), signal, undefined, 250)).filter((e) => !list(e['attendees']).some((a) => a['self'] === true && a['responseStatus'] === 'declined')).flatMap((e) => {
      const s = span(e), where = word(e['location'])
      return s ? [{ title: word(e['summary']) ?? 'No title', at: s.from.toISOString(), until: s.to.toISOString(), from: '', ...(s.day ? { allDay: true as const } : {}), ...(where ? { where } : {}) }] : []
    })
  }
  async connect(): Promise<void> { /* each question stands alone */ }
  async close(): Promise<void> { /* nothing stays open */ }

  async glance(signal: AbortSignal): Promise<string | null> {
    const now = this.#now()
    if (this.#id === 'google-mail') {
      const all = await this.#ask(`${MAIL}messages?${new URLSearchParams({ q: 'is:unread in:inbox', maxResults: String(GLANCE.most + 1) })}`, signal)
      return counted(list(all['messages']).length, (n) => `${n} unread`, GLANCE.most)
    }
    if (this.#id !== 'google-calendar') return null
    const events = await this.#events(new Date(now), new Date(now + GLANCE.ahead * 24 * HOUR), signal, undefined, 10)
    return nextOf(events.flatMap((e) => { const s = span(e); return s ? [{ title: word(e['summary']) ?? '', at: s.from.toISOString(), from: '', ...(s.day ? { allDay: true as const } : {}) }] : [] }), now)
  }
  async call(action: string, i: Input, signal: AbortSignal): Promise<Brought> {
    if (i['item'] !== undefined && !ID.test(i['item'])) throw new SaidNo('This is not there.')
    const at = i['item'] ?? '', all = this.#id === 'google-mail' ? this.#mail : this.#id === 'google-calendar' ? this.#calendar : this.#files
    return all.call(this, action, i, at, signal)
  }

  async #mail(action: string, i: Input, at: string, signal: AbortSignal): Promise<Brought> {
    const HEADS = '&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date', one = (id: string, how: string): Promise<Obj> => this.#ask(`${MAIL}messages/${id}?format=${how}`, signal)
    switch (action) {
      case 'search_mail': {
        const ids = list((await this.#ask(`${MAIL}messages?${new URLSearchParams({ q: i['text']!, maxResults: '12' })}`, signal))['messages']).flatMap((m) => { const id = word(m['id']); return id && ID.test(id) ? [id] : [] })
        return { items: (await Promise.all(ids.map((id) => one(id, `metadata${HEADS}`)))).map((m) => this.#mailed(m, spelled(word(m['snippet'], 400) ?? ''))) }
      }
      case 'read_mail': {
        const m = await one(at, 'full'), { plain, page, files } = bodyOf(object(m['payload'])), text = plain.join('\n').trim() || page.map(letterOf).join('\n')
        return { items: [this.#mailed(m, [headOf(m, 'to') && `To ${headOf(m, 'to')}`, files.length ? `Attached: ${files.join(', ')}` : '', text.slice(0, MANY)].filter(Boolean).join('\n'))] }
      }
      case 'write_draft': await this.#ask(`${MAIL}drafts`, signal, { message: { raw: letter({ ...(i['to'] ? { to: peopleIn(i['to']) } : {}), subject: i['title'] ?? '', text: i['text']! }) } }); return {}
      case 'send_mail': await this.#ask(`${MAIL}messages/send`, signal, { raw: letter({ to: peopleIn(i['to']!), subject: i['title']!, text: i['text']! }) }); return {}
      case 'reply': await this.#ask(`${MAIL}messages/send`, signal, await this.#answer(at, i['text']!, signal)); return {}
      case 'draft_reply': await this.#ask(`${MAIL}drafts`, signal, { message: await this.#answer(at, i['text']!, signal) }); return {}
      // Not in the table: only the app asks who an answer goes to.
      case 'writer_of': {
        const m = await one(at, `metadata${HEADS}&metadataHeaders=Reply-To`)
        let by: string | undefined
        try { by = writerOf({ from: headOf(m, 'from') ?? '', replyTo: [headOf(m, 'reply-to') ?? ''] }) } catch (e) { if (!(e instanceof SaidNo)) throw e }
        return { items: [{ id: at, title: subjectOf(headOf(m, 'subject') ?? ''), ...some({ by }) }] }
      }
      case 'prepare_reply': {
        const m = await one(at, 'full'), sentByUser = Array.isArray(m['labelIds']) && m['labelIds'].includes('SENT')
        const to = answerTo({ from: headOf(m, 'from') ?? '', replyTo: [headOf(m, 'reply-to') ?? ''], unsubscribe: headOf(m, 'list-unsubscribe'), auto: headOf(m, 'auto-submitted'), own: sentByUser })
        const textOf = (x: Obj): string => { const { plain, page } = bodyOf(object(x['payload'])); return plain.join('\n').trim() || page.map(letterOf).join('\n') }
        const wrote = async (q: string): Promise<string[]> => {
          const ids = list((await this.#ask(`${MAIL}messages?${new URLSearchParams({ q, maxResults: String(LOOKED) })}`, signal))['messages']).flatMap((x) => { const id = word(x['id']); return id && ID.test(id) ? [id] : [] })
          return examples((await Promise.all(ids.map((id) => one(id, 'full')))).map(textOf))
        }
        const same = await wrote(`in:sent to:${to}`), sent = same.length ? same : await wrote('in:sent')
        const { files } = bodyOf(object(m['payload'])), text = [headOf(m, 'to') && `To ${headOf(m, 'to')}`, files.length ? `Attached: ${files.join(', ')}` : '', textOf(m).slice(0, MAIL_MOST)].filter(Boolean).join('\n')
        return prepared({ service: this.#id, id: at, to, subject: headOf(m, 'subject') ?? '', mail: this.#mailed(m, text), sent })
      }
      case 'trash_mail': await this.#ask(`${MAIL}messages/${at}/trash`, signal, {}); return {}
    }
    throw new SaidNo('Google Mail can\'t do that.')
  }
  /** An answer in the same conversation. Where it goes and what it is about come from the mail, never from the model. */
  async #answer(at: string, text: string, signal: AbortSignal): Promise<{ threadId?: string; raw: string }> {
    const m = await this.#ask(`${MAIL}messages/${at}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Reply-To&metadataHeaders=Message-ID&metadataHeaders=References`, signal)
    const subject = headOf(m, 'subject') ?? '', mark = headOf(m, 'message-id'), before = headOf(m, 'references'), only = (t: string | undefined): string | undefined => (t && /^[\x21-\x7e ]+$/.test(t) ? t : undefined)
    const to = [writerOf({ from: headOf(m, 'from') ?? '', replyTo: [headOf(m, 'reply-to') ?? ''] })]
    return { ...some({ threadId: word(m['threadId']) }), raw: letter({ to, subject: /^re:/i.test(subject) ? subject : `Re: ${subject}`, text, head: { 'In-Reply-To': only(mark), References: only([before, mark].filter(Boolean).join(' ')) } }) }
  }
  #mailed(m: Obj, text: string): Item {
    const id = word(m['id'])!, at = Number(m['internalDate']), date = at > 0 ? new Date(at) : null
    return { id, title: headOf(m, 'subject')?.slice(0, 200) ?? 'No subject', address: `https://mail.google.com/mail/u/0/#all/${id}`, ...some({ by: headOf(m, 'from')?.slice(0, 200), date: date ? `${dayOf(date)} ${timeOf(date)}` : undefined, text }) }
  }

  async #events(from: Date, to: Date, signal: AbortSignal, q?: string, most = 40): Promise<Obj[]> { return (await this.#span(from, to, signal, q, most)).events }
  /** Google may give fewer at once than were asked for, even none, and then names the next page. `more`: there are others that were not brought. */
  async #span(from: Date, to: Date, signal: AbortSignal, q: string | undefined, most: number): Promise<{ events: Obj[]; more: boolean }> {
    const events: Obj[] = []
    let page: string | undefined
    for (let pages = 0; pages < 10; pages++) {
      const got = await this.#ask(`${DAYS}?${new URLSearchParams({ timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: String(most), ...(q ? { q } : {}), ...(page ? { pageToken: page } : {}) })}`, signal), token = got['nextPageToken']
      events.push(...list(got['items']).filter((e) => e['status'] !== 'cancelled'))
      page = typeof token === 'string' && token ? token : undefined
      if (!page || events.length >= most) break
    }
    return { events: events.slice(0, most), more: !!page || events.length > most }
  }
  async #calendar(action: string, i: Input, at: string, signal: AbortSignal): Promise<Brought> {
    switch (action) {
      case 'list_events': { const { from, to } = between(i, 7, this.#now()); return { items: (await this.#events(from, to, signal)).map((e) => this.#dated(e)) } }
      case 'search_events': { const now = this.#now(); return { items: (await this.#events(new Date(now - 180 * 24 * HOUR), new Date(now + 365 * 24 * HOUR), signal, i['text'], 20)).map((e) => this.#dated(e)) } }
      case 'find_free_time': {
        const { from, to } = between(i, 1, this.#now()), end = freeEnd(from, to)
        // Whole days, such as a birthday, and what the user marked as free take no time away.
        const { events, more } = await this.#span(from, end, signal, undefined, 250)
        if (more) throw new SaidNo(TOO_MANY)
        const taken = events.filter((e) => e['transparency'] !== 'transparent' && !list(e['attendees']).some((a) => a['self'] === true && a['responseStatus'] === 'declined')).flatMap((e) => { const s = span(e); return s && !s.day ? [s] : [] })
        return { text: freeTime(taken, from, end) }
      }
      case 'create_event': {
        const start = when(i['start']!), end = i['end'] ? when(i['end']) : null, to = end ? (end.day ? next(end.at) : end.at) : start.day ? next(start.at) : new Date(start.at.getTime() + HOUR), people = i['to'] ? peopleIn(i['to']) : []
        if (to <= start.at) throw new SaidNo('The end is before the start.')
        if (end && end.day !== start.day) throw new SaidNo('Give both start and end a time, or both only a day.')
        await this.#ask(`${DAYS}?sendUpdates=${people.length ? 'all' : 'none'}`, signal, { summary: i['title'], ...some({ description: i['text'] }), start: fresh(point(start)), end: fresh(point({ at: to, day: start.day })), ...(people.length ? { attendees: people.map((email) => ({ email })) } : {}) })
        return {}
      }
      case 'change_event': {
        if (!i['start'] && !i['end'] && !i['title']) throw new SaidNo('change_event needs a new start, end or title.')
        const change: Obj = i['title'] ? { summary: i['title'] } : {}
        if (i['start'] || i['end']) {
          const now = span(await this.#ask(`${DAYS}/${at}`, signal)), start = i['start'] ? when(i['start']) : now && { at: now.from, day: now.day }, said = i['end'] ? when(i['end']) : null
          if (!start || !now) throw new SaidNo('This appointment has no time that can be moved.')
          // Moved without a new end it stays as long as it was.
          const to = said ? (said.day ? next(said.at) : said.at) : start.day ? (now.day ? new Date(start.at.getFullYear(), start.at.getMonth(), start.at.getDate() + Math.max(1, Math.round((now.to.getTime() - now.from.getTime()) / (24 * HOUR)))) : next(start.at)) : new Date(start.at.getTime() + (now.day ? HOUR : now.to.getTime() - now.from.getTime()))
          if (to <= start.at) throw new SaidNo('The end is before the start.')
          if (said && said.day !== start.day) throw new SaidNo('Give both start and end a time, or both only a day.')
          change['start'] = point(start); change['end'] = point({ at: to, day: start.day })
        }
        await this.#ask(`${DAYS}/${at}?sendUpdates=none`, signal, change, 'PATCH')
        return {}
      }
      case 'delete_event': await this.#ask(`${DAYS}/${at}?sendUpdates=none`, signal, undefined, 'DELETE'); return {}
    }
    throw new SaidNo('Google Calendar can\'t do that.')
  }
  #dated(e: Obj): Item {
    const s = span(e), people = list(e['attendees']).flatMap((a) => word(a['email']) ?? []).slice(0, 20)
    const time = s ? timeWords(s) : undefined, about = word(e['description'], 4_000)
    return { id: word(e['id'], 1_100) ?? '', title: word(e['summary']) ?? 'No title', ...some({ date: time, address: word(e['htmlLink'], 2_000), text: [word(e['location']) && `Where: ${word(e['location'])}`, people.length ? `With: ${people.join(', ')}` : '', about && letterOf(about)].filter(Boolean).join('\n') }) }
  }

  async #files(action: string, i: Input, at: string, signal: AbortSignal): Promise<Brought> {
    const FIELDS = 'id,name,mimeType,modifiedTime,webViewLink,size,owners(displayName)', look = async (o: Record<string, string>): Promise<Brought> => ({ items: list((await this.#ask(`${FILES}?${new URLSearchParams({ pageSize: '15', fields: `files(${FIELDS})`, ...o })}`, signal))['files']).filter((f) => ID.test(String(f['id']))).map((f) => this.#filed(f)) })
    switch (action) {
      case 'search_files': { const t = i['text']!.replace(/[\\']/g, '\\$&'); return look({ q: `(name contains '${t}' or fullText contains '${t}') and trashed = false` }) }
      case 'list_recent': return look({ q: 'trashed = false and mimeType != \'application/vnd.google-apps.folder\'', orderBy: 'modifiedTime desc' })
      case 'read_file': {
        const f = await this.#ask(`${FILES}/${at}?fields=${encodeURIComponent(FIELDS)}`, signal), type = String(f['mimeType'] ?? ''), own = /^application\/vnd\.google-apps\.(document|spreadsheet|presentation)$/.exec(type)?.[1]
        if (!own && !/^text\/|^application\/(json|xml|yaml|x-yaml|javascript|sql|rtf)$/.test(type)) throw new SaidNo(`“${word(f['name'])}” is a file of the kind ${type || 'unknown'}. Only documents, tables, slides and text files can be read here. Tell the user where it is: ${word(f['webViewLink'], 2_000) ?? 'in Google Drive'}`)
        const text = await this.#raw(own ? `${FILES}/${at}/export?mimeType=${own === 'spreadsheet' ? 'text/csv' : 'text/plain'}` : `${FILES}/${at}?alt=media`, signal)
        return { items: [{ ...this.#filed(f), text: text.replace(/^\ufeff/, '').slice(0, MANY) }] }
      }
      case 'create_file': {
        // With an ending in its name it stays such a file. Else it becomes a document that can be opened and changed there.
        const name = line(i['title']!), kind = ({ txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', html: 'text/html', json: 'application/json' } as Record<string, string>)[/\.(\w{2,4})$/.exec(name)?.[1]?.toLowerCase() ?? ''], mark = `part-${crypto.randomUUID()}`
        const body = Buffer.from(`--${mark}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, mimeType: kind ?? 'application/vnd.google-apps.document' })}\r\n--${mark}\r\nContent-Type: ${kind ?? 'text/markdown'}; charset=UTF-8\r\n\r\n${i['text']}\r\n--${mark}--\r\n`)
        await this.#ask(UPLOAD, signal, body, 'POST', { 'content-type': `multipart/related; boundary=${mark}` })
        return {}
      }
      case 'share_file': for (const emailAddress of peopleIn(i['to']!)) await this.#ask(`${FILES}/${at}/permissions?fields=id`, signal, { type: 'user', role: 'reader', emailAddress }); return {}
      case 'trash_file': await this.#ask(`${FILES}/${at}?fields=id`, signal, { trashed: true }, 'PATCH'); return {}
    }
    throw new SaidNo('Google Drive can\'t do that.')
  }
  #filed(f: Obj): Item {
    const kind = /google-apps\.(\w+)/.exec(String(f['mimeType']))?.[1]
    return { id: String(f['id']), title: word(f['name']) ?? 'A file', ...some({ by: word(list(f['owners'])[0]?.['displayName']), date: word(f['modifiedTime'])?.slice(0, 10), address: word(f['webViewLink'], 2_000), text: kind ? `Google ${kind}` : word(f['mimeType']) }) }
  }

  async #ask(url: string, signal: AbortSignal, body?: unknown, method?: 'POST' | 'PATCH' | 'DELETE', headers?: Record<string, string>): Promise<Obj> { const t = await this.#raw(url, signal, body, method, headers); try { return object(JSON.parse(t || '{}')) } catch { throw new Error('Google gave an answer that can\'t be read.') } }
  /** The key stands in the head, so it is in no address that somebody writes down. */
  async #raw(url: string, signal: AbortSignal, body?: unknown, method?: 'POST' | 'PATCH' | 'DELETE', headers?: Record<string, string>): Promise<string> {
    const r = await this.#fetch(url, { ...(method ? { method } : {}), headers: { 'user-agent': USER_AGENT, accept: 'application/json', authorization: `Bearer ${await this.#key()}`, ...headers }, ...(body !== undefined ? { body } : {}), signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]) })
    if (r.status >= 200 && r.status < 300) return r.text
    let said: Obj
    try { said = object(object(JSON.parse(r.text))['error']) } catch { said = {} }
    const why = JSON.stringify(said)
    if (r.status === 401) throw new Gone('The sign-in at Google has ended.')
    if (/accessNotConfigured|SERVICE_DISABLED/.test(why)) throw new Gone(`“${NAMES[this.#id]}” is not turned on in your project at Google.`)
    if (/insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT/.test(why)) throw new Gone('You didn\'t allow this at Google. Sign in again and leave the box checked.')
    if (r.status === 429 || /rateLimitExceeded|quotaExceeded|dailyLimitExceeded/i.test(why)) throw new SaidNo('Google was asked too often. Wait a minute, then try it once more.')
    if (r.status === 404 || r.status === 410) throw new SaidNo('This is not there any more.')
    if (r.status === 400 || r.status === 403) throw new SaidNo(`Google said no: ${word(said['message']) ?? r.status}`)
    throw new Error(`Google answered with an error (${r.status}).`)
  }
}
