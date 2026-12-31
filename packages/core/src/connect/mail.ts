import { randomUUID } from 'node:crypto'
import type { Socket } from 'node:net'
import { connect as tls } from 'node:tls'
import { dayOf, MAIL_PROVIDERS, timeOf } from '@app/shared'
import { answerTo, examples, LOOKED, MAIL_MOST, prepared } from './answers.ts'
import { MANY, type Ends } from './door.ts'
import { counted } from './glance.ts'
import { peopleIn } from './common.ts'
import { letter } from './google.ts'
import { Gone, SaidNo, type Brought, type Item, type Line } from './line.ts'
import { headOf, readMail, words, type Head } from './mime.ts'

/**
 * Mail at any provider, with no package: IMAP4rev1 (RFC 3501) to read and SMTP (RFC 5321) to send, both only with TLS from the first byte.
 * The mailbox is only looked at, so nothing is deleted or marked as read.
 */
const NAME = 'Mail'
/** Receiving and sending. */
const IMAP = 993, SMTP = 465
/** Seconds for one question, mails in one list, the bytes of one mail, and of everything one question may bring. */
const TIME = 30, MOST = 50, LARGEST = 5_000_000, ALL = 8 * 2 ** 20, LONG = 2 ** 20
/** The bytes read of one sent mail, and the usual names of their folder in English, German and French, as IMAP writes them. */
const EACH = 100_000
const SENT = ['sent', 'sent items', 'sent messages', 'sent mail', 'gesendet', 'gesendete objekte', 'gesendete elemente', 'envoy&aok-s', 'messages envoy&aok-s', '&amk-l&aok-ments envoy&aok-s']
export type Dial = (host: string, port: number) => Socket
/** The certificate is checked against the name, as Node does by itself. */
const dialled: Dial = (host, port) => tls({ host, port, servername: host })

/** `imap.example.com`, or two names when sending goes through another: the first receives. */
export function hostsOf(typed: string): [string, string] {
  const all = typed.trim().toLowerCase().split(/[,;\s]+/).filter(Boolean)
  if (!all.length || all.length > 2 || !all.every((h) => /^[a-z0-9](?:[a-z0-9-]{0,62}\.)*[a-z0-9-]{1,62}$/.test(h) && h.length <= 253)) throw new SaidNo('Enter only the name of the mail server, such as imap.example.com. When sending goes through another one, write both with a comma between.')
  return [all[0]!, all[1] ?? all[0]!.replace(/^imap(?=\.)/, 'smtp')]
}

/** One open line to a server, read line by line. */
class Talk {
  #socket: Socket
  #in: AsyncIterator<Buffer>
  #buffer: Buffer = Buffer.alloc(0)
  #read = 0
  #off: () => void
  constructor(socket: Socket, signal: AbortSignal) {
    this.#socket = socket
    const stop = (): void => { socket.destroy(new Error('The mail server did not answer in time.')) }
    if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true })
    this.#off = () => signal.removeEventListener('abort', stop)
    socket.on('error', () => { /* it comes out where something is read */ })
    this.#in = socket[Symbol.asyncIterator]() as AsyncIterator<Buffer>
  }
  async #more(): Promise<void> {
    const { value, done } = await this.#in.next()
    if (done) throw new Error('The mail server closed the line.')
    this.#read += value.length
    if (this.#read > ALL) throw new SaidNo('The mail server sent more than can be taken at once.')
    this.#buffer = Buffer.concat([this.#buffer, value])
  }
  async line(): Promise<Buffer> {
    for (let from = 0; ;) {
      const at = this.#buffer.indexOf('\r\n', from)
      if (at >= 0) { const line = this.#buffer.subarray(0, at); this.#buffer = this.#buffer.subarray(at + 2); return line }
      if (this.#buffer.length > LONG) throw new SaidNo('The mail server sent a line without an end.')
      from = Math.max(0, this.#buffer.length - 1)
      await this.#more()
    }
  }
  async bytes(n: number): Promise<Buffer> {
    while (this.#buffer.length < n) await this.#more()
    const out = this.#buffer.subarray(0, n)
    this.#buffer = this.#buffer.subarray(n)
    return out
  }
  send(data: string | Buffer): void { this.#socket.write(data) }
  close(): void { this.#off(); this.#socket.destroy() }
}

/** One answer of IMAP: its words, and beside them what was sent as a counted block. What a mail says stands only there. */
interface Unit { text: string; blocks: Buffer[] }
async function unit(t: Talk): Promise<Unit> {
  const blocks: Buffer[] = []
  let text = '', line = (await t.line()).toString('utf8')
  for (let m = /\{(\d{1,9})\}$/.exec(line); m; m = /\{(\d{1,9})\}$/.exec(line)) {
    if (Number(m[1]) > LARGEST + 1_000 || blocks.length >= 500) throw new SaidNo('The mail server sent more than can be taken at once.')
    text += `${line.slice(0, m.index)}{}`
    blocks.push(await t.bytes(Number(m[1])))
    line = (await t.line()).toString('utf8')
  }
  return { text: text + line, blocks }
}
const quoted = (s: string): string => `"${s.replace(/[\\"]/g, '\\$&')}"`

class Imap {
  #t: Talk
  #n = 0
  constructor(t: Talk) { this.#t = t }
  /** A part that is bytes is sent as a counted block, after the server asked for it. */
  async ask(...parts: (string | Buffer)[]): Promise<{ ok: boolean; said: string; all: Unit[] }> {
    const tag = `a${++this.#n}`, all: Unit[] = []
    const done = (u: Unit): { ok: boolean; said: string; all: Unit[] } => ({ ok: u.text.startsWith(`${tag} OK`), said: u.text.slice(tag.length + 1), all })
    let line = `${tag} `
    for (const p of parts) {
      if (typeof p === 'string') { line += p; continue }
      this.#t.send(`${line}{${p.length}}\r\n`)
      for (let u = await unit(this.#t); !u.text.startsWith('+'); u = await unit(this.#t)) if (u.text.startsWith(`${tag} `)) return done(u)
      this.#t.send(p)
      line = ''
    }
    this.#t.send(`${line}\r\n`)
    for (;;) {
      const u = await unit(this.#t)
      if (u.text.startsWith(`${tag} `)) return done(u)
      if (all.length > 5_000) throw new SaidNo('The mail server sent more than can be taken at once.')
      all.push(u)
    }
  }
}

const dated = (value: string | undefined): string | undefined => { const d = new Date(value ?? ''); return Number.isNaN(d.getTime()) ? undefined : `${dayOf(d)} ${timeOf(d)}` }
const seen = (t: string | undefined, most: number): string | undefined => t && words(t).replace(/[\p{Cc}\p{Cf}]+/gu, ' ').trim().slice(0, most) || undefined
function itemOf(id: string, head: Head, text?: string): Item {
  const by = seen(head['from'], 200), date = dated(head['date'])
  return { id, title: seen(head['subject'], 200) ?? 'No subject', ...(by ? { by } : {}), ...(date ? { date } : {}), ...(text ? { text } : {}) }
}

export class MailLine implements Line {
  #e: Ends
  #dial: Dial
  constructor(e: Ends) { this.#e = e; this.#dial = e.dial ?? dialled }
  async connect(): Promise<void> { /* a line of its own for each question */ }
  async close(): Promise<void> { /* nothing stays open */ }

  async glance(signal: AbortSignal): Promise<string | null> {
    return counted(Number((await this.call('count_unread', {}, signal)).text), (n) => `${n} unread`)
  }
  async call(action: string, i: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Brought> {
    const [imap, smtp] = hostsOf(await this.#e.address()), within = AbortSignal.any([signal, AbortSignal.timeout(TIME * 1_000)])
    const host = action === 'send_mail' ? smtp : imap
    // Checked before anything goes out.
    const to = action === 'send_mail' ? peopleIn(i['to']!) : [], from = this.#e.user
    if (action === 'send_mail' && !/^[^\s<>"@]+@[^\s<>"@]+$/.test(from)) throw new SaidNo('Sending needs the mail address as the name. The user enters it under Connections.')
    if (action === 'send_mail' && MAIL_PROVIDERS.some((p) => p.imap === imap && !p.smtp)) throw new SaidNo('Sending does not work with this provider yet. Reading does.')
    const talk = new Talk(this.#dial(host, action === 'send_mail' ? SMTP : IMAP), within)
    try {
      if (action === 'send_mail') { await this.#send(talk, from, to, i['title']!, i['text']!); return {} }
      return await this.#look(talk, action, i)
    } catch (e) {
      signal.throwIfAborted()
      if (e instanceof Gone || e instanceof SaidNo) throw e
      if (/CERT|SIGNED|ALTNAME|UNABLE_TO_VERIFY/.test((e as { code?: string }).code ?? '')) throw new SaidNo(`The certificate of ${host} can't be trusted, so nothing was sent there.`)
      throw e
    } finally { talk.close() }
  }

  async #look(talk: Talk, action: string, i: Readonly<Record<string, string>>): Promise<Brought> {
    if (!(await unit(talk)).text.startsWith('* OK')) throw new SaidNo('This is no mail server that can be read. Check its name.')
    const imap = new Imap(talk)
    if (!(await imap.ask(`LOGIN ${quoted(this.#e.user)} ${quoted(await this.#e.key())}`)).ok) throw new Gone('The mail server doesn\'t accept the name or the password. Make a new app password and enter it again.')
    // Looking only: the server itself refuses to change anything after this.
    const box = await imap.ask('EXAMINE INBOX')
    if (!box.ok) throw new SaidNo('The inbox could not be opened.')
    const said = box.all.map((u) => u.text).join('\n'), count = Number(/^\* (\d+) EXISTS/m.exec(said)?.[1] ?? 0), validity = /\[UIDVALIDITY (\d+)\]/.exec(said)?.[1] ?? '0'
    const heads = async (command: string): Promise<Brought> => {
      const got = await imap.ask(`${command} (UID BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])`)
      if (!got.ok) throw new SaidNo('The mails could not be listed.')
      const all = got.all.flatMap((u) => { const uid = /^\* \d+ FETCH .*\bUID (\d+)/.exec(u.text)?.[1]; return uid && u.blocks[0] ? [{ uid: Number(uid), item: itemOf(`${validity}:${uid}`, headOf(u.blocks[0]).head) }] : [] })
      return { items: all.sort((a, b) => b.uid - a.uid).slice(0, MOST).map((x) => x.item) }
    }
    let out: Brought
    // Only the glance asks for this: it is in no table, so a model can't.
    if (action === 'count_unread') {
      const found = await imap.ask('UID SEARCH UNSEEN')
      if (!found.ok) throw new SaidNo('The mails could not be counted.')
      out = { text: String(found.all.reduce((n, u) => n + (/^\* SEARCH\b/.test(u.text) ? u.text.match(/\d+/g)?.length ?? 0 : 0), 0)) }
    } else if (action === 'list_mail') out = count ? await heads(`FETCH ${Math.max(1, count - MOST + 1)}:${count}`) : { items: [] }
    else if (action === 'search_mail') {
      const wanted = i['text']!.replace(/[\r\n]+/g, ' ').slice(0, 200)
      let found = await imap.ask('UID SEARCH CHARSET UTF-8 TEXT ', Buffer.from(wanted))
      // Some servers know no other letters than the plain ones.
      if (!found.ok && /^[\x20-\x7e]*$/.test(wanted)) found = await imap.ask(`UID SEARCH TEXT ${quoted(wanted)}`)
      if (!found.ok) throw new SaidNo('The mail server could not search for this. Try plainer words.')
      const uids = found.all.flatMap((u) => (/^\* SEARCH\b/.test(u.text) ? u.text.match(/\d+/g) ?? [] : [])).map(Number).sort((a, b) => b - a)
      out = uids.length ? await heads(`UID FETCH ${uids.slice(0, MOST).join(',')}`) : { items: [] }
      if (uids.length > MOST) out.text = `${uids.length} mails were found, the newest ${MOST} are here.`
    } else if (action === 'read_mail') {
      const [at, uid] = (i['item'] ?? '').split(':')
      if (at !== validity || !/^\d{1,10}$/.test(uid ?? '')) throw new SaidNo('This mail is not there any more. List the mails again.')
      const got = await imap.ask(`UID FETCH ${uid} (UID BODY.PEEK[]<0.${LARGEST}>)`), bytes = got.all.find((u) => new RegExp(`\\bUID ${uid}\\b`).test(u.text) && u.blocks.length)?.blocks[0]
      if (!got.ok || !bytes) throw new SaidNo('This mail is not there any more. List the mails again.')
      const mail = readMail(bytes), text = [mail.head['to'] && `To ${seen(mail.head['to'], 500)}`, mail.files.length ? `Attached: ${mail.files.join(', ')}` : '', mail.text.slice(0, MANY), bytes.length >= LARGEST ? '(The mail is larger. Only its beginning was read.)' : ''].filter(Boolean).join('\n')
      out = { items: [itemOf(i['item']!, mail.head, text)] }
    } else if (action === 'prepare_reply') out = await this.#prepare(imap, i['item'] ?? '', validity)
    else throw new SaidNo(`${NAME} can't do that here.`)
    talk.send('z LOGOUT\r\n')
    return out
  }

  async #prepare(imap: Imap, item: string, validity: string): Promise<Brought> {
    const [at, uid] = item.split(':'), gone = 'This mail is not there any more. List the mails again.'
    if (at !== validity || !/^\d{1,10}$/.test(uid ?? '')) throw new SaidNo(gone)
    const got = await imap.ask(`UID FETCH ${uid} (UID BODY.PEEK[]<0.${LARGEST}>)`), bytes = got.all.find((u) => new RegExp(`\\bUID ${uid}\\b`).test(u.text) && u.blocks.length)?.blocks[0]
    if (!got.ok || !bytes) throw new SaidNo(gone)
    const mail = readMail(bytes), said = (name: string): string => words(mail.head[name] ?? '')
    const to = answerTo({ from: mail.head['from'] ?? '', replyTo: [mail.head['reply-to'] ?? ''], unsubscribe: mail.head['list-unsubscribe'], auto: mail.head['auto-submitted'], own: (mail.head['from'] ?? '').toLowerCase().includes(`<${this.#e.user.toLowerCase()}>`) || (mail.head['from'] ?? '').trim().toLowerCase() === this.#e.user.toLowerCase() })
    const sent = await this.#sent(imap, to)
    const text = [mail.head['to'] && `To ${seen(mail.head['to'], 500)}`, mail.files.length ? `Attached: ${mail.files.join(', ')}` : '', mail.text.slice(0, MAIL_MOST)].filter(Boolean).join('\n')
    return prepared({ service: 'mail', id: item, to, subject: said('subject'), mail: itemOf(item, mail.head, text), sent })
  }

  /** How the user wrote to this person, else to anybody. null: there is no folder of sent mails. The folder is only looked at. */
  async #sent(imap: Imap, to: string): Promise<string[] | null> {
    const boxes = (await imap.ask('LIST "" "*"')).all.flatMap((u) => {
      const m = /^\* LIST \(([^)]*)\) (?:"(?:[^"\\]|\\.)*"|NIL) (.+)$/i.exec(u.text)
      if (!m) return []
      const name = m[2] === '{}' ? u.blocks[0]?.toString('utf8') ?? '' : m[2]!.startsWith('"') ? m[2]!.slice(1, -1).replace(/\\(.)/g, '$1') : m[2]!
      return name && !/[\r\n]/.test(name) ? [{ marks: m[1]!.toLowerCase().split(' '), name }] : []
    })
    const box = boxes.find((b) => b.marks.includes('\\sent')) ?? boxes.find((b) => SENT.includes(b.name.toLowerCase().replace(/^inbox[./]/, '')))
    if (!box) return null
    const open = await imap.ask(`EXAMINE ${quoted(box.name)}`)
    if (!open.ok) return null
    const count = Number(/^\* (\d+) EXISTS/m.exec(open.all.map((u) => u.text).join('\n'))?.[1] ?? 0)
    const texts = async (command: string): Promise<string[]> => {
      const got = await imap.ask(`${command} (UID BODY.PEEK[]<0.${EACH}>)`)
      const all = got.all.flatMap((u) => { const n = /\bUID (\d+)/.exec(u.text)?.[1]; return n && u.blocks[0] ? [{ uid: Number(n), text: readMail(u.blocks[0]).text }] : [] })
      return examples(all.sort((a, b) => b.uid - a.uid).map((x) => x.text))
    }
    const found = await imap.ask(`UID SEARCH TO ${quoted(to)}`), uids = found.all.flatMap((u) => (/^\* SEARCH\b/.test(u.text) ? u.text.match(/\d+/g) ?? [] : [])).map(Number).sort((a, b) => b - a)
    const same = uids.length ? await texts(`UID FETCH ${uids.slice(0, LOOKED).join(',')}`) : []
    return same.length || !count ? same : texts(`FETCH ${Math.max(1, count - LOOKED + 1)}:${count}`)
  }

  async #send(talk: Talk, from: string, to: string[], subject: string, text: string): Promise<void> {
    /** The last line of an answer has no dash after its number. */
    const answer = async (): Promise<{ code: number; text: string }> => {
      let all = ''
      for (let n = 0; n < 100; n++) {
        const line = (await talk.line()).toString('utf8')
        all += `${line}\n`
        if (!/^\d{3}-/.test(line)) return { code: Number(line.slice(0, 3)), text: all }
      }
      throw new SaidNo('The mail server answered without an end.')
    }
    const say = async (line: string, ...fine: number[]): Promise<string> => {
      talk.send(`${line}\r\n`)
      const got = await answer()
      if (!fine.includes(got.code)) throw new SaidNo(`The mail server said no (${got.code}). Nothing was sent.`)
      return got.text
    }
    if ((await answer()).code !== 220) throw new SaidNo('This is no server that sends mail. Check its name.')
    // The name of this computer is nobody's business.
    const can = await say('EHLO [127.0.0.1]', 250), password = await this.#e.key(), b64 = (s: string): string => Buffer.from(s).toString('base64')
    try {
      if (/^250[ -]AUTH[ =].*\bPLAIN\b/im.test(can)) await say(`AUTH PLAIN ${b64(`\0${this.#e.user}\0${password}`)}`, 235)
      else { await say('AUTH LOGIN', 334); await say(b64(this.#e.user), 334); await say(b64(password), 235) }
    } catch (e) { if (e instanceof SaidNo) throw new Gone('The mail server doesn\'t accept the name or the password for sending. Make a new app password and enter it again.'); throw e }
    await say(`MAIL FROM:<${from}>`, 250)
    for (const person of to) await say(`RCPT TO:<${person}>`, 250, 251)
    await say('DATA', 354)
    const head = [`From: ${from}`, `Date: ${new Date(this.#e.now()).toUTCString().replace('GMT', '+0000')}`, `Message-ID: <${randomUUID()}@${from.split('@')[1]!}>`].join('\r\n')
    const whole = `${head}\r\n${Buffer.from(letter({ to, subject, text }), 'base64url').toString('utf8')}`
    await say(`${whole.replace(/^\./gm, '..')}\r\n.`, 250)
    talk.send('QUIT\r\n')
  }
}
