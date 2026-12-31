import { randomUUID } from 'node:crypto'
import { asked, list, object, read, some, word, type Ends, type Obj } from './door.ts'
import { SaidNo, type Brought, type Item, type Line } from './line.ts'

/** The Matrix client-server interface (spec.matrix.org, Apache 2.0, read on 29 December 2026). Messages are read and written, nothing is deleted or joined. */
const NAME = 'Matrix', ROOM = /^w:(![^\s/]{1,250})$/, MOST_ROOMS = 30

export class Matrix implements Line {
  #e: Ends
  constructor(e: Ends) { this.#e = e }
  async connect(): Promise<void> { /* each question stands alone */ }
  async close(): Promise<void> { /* nothing stays open */ }

  async #ask(path: string, signal: AbortSignal, o: { body?: Obj; fine?: number[] } = {}): Promise<{ status: number; data: Obj }> {
    const r = await asked(NAME, this.#e.fetch, `${await this.#e.address()}/_matrix/client/v3/${path}`, { ...(o.body ? { method: 'PUT' as const, body: o.body } : {}), ...(o.fine ? { fine: o.fine } : {}), headers: { authorization: `Bearer ${await this.#e.key()}` }, signal })
    return { status: r.status, data: object(read(NAME, r.text)) }
  }
  async #state(room: string, kind: string, signal: AbortSignal): Promise<Obj | null> {
    const got = await this.#ask(`rooms/${encodeURIComponent(room)}/state/${kind}/`, signal, { fine: [404] })
    return got.status === 404 ? null : got.data
  }
  async call(action: string, i: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Brought> {
    const room = (): string => { const m = ROOM.exec(i['item'] ?? ''); if (!m) throw new SaidNo('Give the number of a room. list_rooms shows them.'); return m[1]! }
    switch (action) {
      case 'list_rooms': {
        const all = ((await this.#ask('joined_rooms', signal)).data['joined_rooms'] as unknown[] | undefined ?? []).map(String), some_ = all.slice(0, MOST_ROOMS)
        const items = await Promise.all(some_.map(async (id): Promise<Item> => ({ id: `w:${id}`, title: word((await this.#state(id, 'm.room.name', signal))?.['name']) ?? id })))
        return { items, ...(all.length > some_.length ? { text: `${all.length} rooms, ${some_.length} are here.` } : {}) }
      }
      case 'list_recent': {
        const me = String((await this.#ask('account/whoami', signal)).data['user_id'])
        const filter = JSON.stringify({ presence: { types: [] }, account_data: { types: [] }, room: { ephemeral: { types: [] }, account_data: { types: [] }, state: { types: ['m.room.name'] }, timeline: { limit: 10, types: ['m.room.message', 'm.room.encrypted', 'm.room.name'] } } })
        const rooms = Object.entries(object(object((await this.#ask(`sync?${new URLSearchParams({ timeout: '0', filter })}`, signal)).data['rooms'])['join']))
        const items = rooms.flatMap(([id, r]) => {
          const room_ = object(r), events = list(object(room_['timeline'])['events']), name = [...list(object(room_['state'])['events']), ...events].findLast((e) => e['type'] === 'm.room.name')
          const title = word(object(name?.['content'])['name']) ?? id
          return events.filter((e) => e['type'] !== 'm.room.name' && !(i['others'] && e['sender'] === me)).map((e) => ({ at: Number(e['origin_server_ts']), item: messageOf(e, title) }))
        })
        return { items: items.sort((a, b) => b.at - a.at).slice(0, 40).map((x) => x.item) }
      }
      case 'read_room': {
        const id = room(), got = (await this.#ask(`rooms/${encodeURIComponent(id)}/messages?${new URLSearchParams({ dir: 'b', limit: '30' })}`, signal)).data
        const name = word((await this.#state(id, 'm.room.name', signal))?.['name']) ?? id
        return { items: list(got['chunk']).filter((e) => e['type'] === 'm.room.message' || e['type'] === 'm.room.encrypted').reverse().map((e) => messageOf(e, name)) }
      }
      case 'send_message': {
        const id = room()
        // Words sent as they are into a room that locks them would be readable to the server.
        if (await this.#state(id, 'm.room.encryption', signal)) throw new SaidNo('This room is encrypted, and the app can\'t write into such rooms. Nothing was sent.')
        await this.#ask(`rooms/${encodeURIComponent(id)}/send/m.room.message/${randomUUID()}`, signal, { body: { msgtype: 'm.text', body: i['text']! } })
        return {}
      }
    }
    throw new SaidNo(`${NAME} can't do that here.`)
  }
}
function messageOf(e: Obj, room: string): Item {
  const at = new Date(Number(e['origin_server_ts'])), content = object(e['content'])
  return { id: String(e['event_id']), title: room, ...some({ by: word(e['sender']), date: Number.isNaN(at.getTime()) ? undefined : at.toISOString().slice(0, 16).replace('T', ' '), text: e['type'] === 'm.room.encrypted' ? '(encrypted, not readable here)' : word(content['body'], 4_000) }) }
}
