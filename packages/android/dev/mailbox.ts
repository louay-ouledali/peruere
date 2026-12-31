/** A made-up mail server on this computer, for the walks of the stories. It only answers what the app asks when it reads. */
import { createServer, type AddressInfo, type Socket } from 'node:net'

const nl = (s: string): string => s.replace(/\r?\n/g, '\r\n')

export async function mailbox(): Promise<{ port: number; deliver: (from: string, subject: string, text: string) => void }> {
  const mails = new Map<number, string>()
  let next = 101
  const serve = (s: Socket): void => {
    let buffer = ''
    const head = (uid: number): string => mails.get(uid)!.split('\r\n\r\n')[0]!.split('\r\n').filter((l) => /^(From|Subject|Date):/.test(l)).join('\r\n') + '\r\n\r\n'
    const fetch = (uids: number[], whole: boolean): void => uids.forEach((uid, n) => { const body = Buffer.from(whole ? mails.get(uid)! : head(uid)); s.write(`* ${n + 1} FETCH (UID ${uid} BODY[] {${body.length}}\r\n`); s.write(body); s.write(')\r\n') })
    s.on('error', () => {}); s.write('* OK ready\r\n')
    s.on('data', (d) => {
      buffer += d.toString('utf8')
      for (let at = buffer.indexOf('\r\n'); at >= 0; at = buffer.indexOf('\r\n')) {
        const [tag = '', ...rest] = buffer.slice(0, at).split(' '), command = rest.join(' '), all = [...mails.keys()]
        buffer = buffer.slice(at + 2)
        if (command === 'EXAMINE INBOX') s.write(`* ${mails.size} EXISTS\r\n* OK [UIDVALIDITY 7] v\r\n`)
        else if (command.startsWith('FETCH')) fetch(all, false)
        else if (command.startsWith('UID SEARCH')) s.write(`* SEARCH ${all.join(' ')}\r\n`)
        else if (command.startsWith('UID FETCH')) fetch(/UID FETCH ([\d,]+)/.exec(command)![1]!.split(',').map(Number).filter((u) => mails.has(u)), command.includes('BODY.PEEK[]'))
        s.write(`${tag} OK\r\n`)
      }
    })
  }
  const server = createServer(serve)
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  server.unref()
  return { port: (server.address() as AddressInfo).port, deliver: (from, subject, text) => { mails.set(next++, nl(`From: ${from}\nSubject: ${subject}\nDate: ${new Date().toUTCString()}\nTo: me@example.com\nContent-Type: text/plain; charset=utf-8\n\n${text}\n`)) } }
}
