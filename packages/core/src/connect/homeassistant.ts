import { asked, list, object, read, word, type Ends, type Obj } from './door.ts'
import { SaidNo, type Brought, type Item, type Line } from './line.ts'

/** Home Assistant over its REST interface (developers.home-assistant.io/docs/api/rest, read on 29 December 2026). */
const NAME = 'Home Assistant', ID = /^[a-z_]+\.[a-z0-9_]+$/
/** Only what can be switched back and forth without harm. No locks, doors, covers, alarms, heaters or scripts. */
const SWITCHED = new Set(['light', 'switch', 'fan', 'input_boolean', 'media_player', 'humidifier'])

const STATEFUL = new Set([...SWITCHED, 'binary_sensor', 'lock', 'cover', 'alarm_control_panel', 'person', 'device_tracker'])

export class HomeAssistant implements Line {
  #e: Ends
  constructor(e: Ends) { this.#e = e }
  async connect(): Promise<void> { /* each question stands alone */ }
  async close(): Promise<void> { /* nothing stays open */ }

  async #ask(path: string, signal: AbortSignal, body?: Obj): Promise<unknown> {
    const r = await asked(NAME, this.#e.fetch, `${await this.#e.address()}/api/${path}`, { ...(body ? { method: 'POST' as const, body } : {}), headers: { authorization: `Bearer ${await this.#e.key()}` }, signal })
    return read(NAME, r.text)
  }
  async call(action: string, i: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Brought> {
    if (action === 'list_states') {
      const words = (i['text'] ?? '').toLowerCase().split(/\s+/).filter(Boolean)
      const all = list(await this.#ask('states', signal)).filter((s) => ID.test(String(s['entity_id']))).map(item)
      const found = all.filter((x) => words.every((w) => x.title.toLowerCase().includes(w))).sort((a, b) => a.id.localeCompare(b.id))
      return { items: found.slice(0, 40), ...(found.length > 40 ? { text: `${found.length} things, the first 40 are here. Search with words of a name, such as light or kitchen.` } : {}) }
    }
    // Numbers such as temperatures change all the time, so only what is on or off, open or shut, home or away.
    if (action === 'list_on_off') return { items: list(await this.#ask('states', signal)).filter((s) => ID.test(String(s['entity_id'])) && STATEFUL.has(String(s['entity_id']).split('.')[0]!)).map(item).slice(0, 1_000) }
    const id = i['item'] ?? ''
    if (!ID.test(id)) throw new SaidNo('This is not there.')
    if (action === 'read_state') {
      const s = object(await this.#ask(`states/${id}`, signal)), attributes = Object.entries(object(s['attributes'])).slice(0, 30).map(([k, v]) => `${k}: ${JSON.stringify(v).slice(0, 200)}`)
      return { items: [{ ...item(s), text: [item(s).text, ...attributes].join('\n') }] }
    }
    if (action !== 'turn_on' && action !== 'turn_off') throw new SaidNo(`${NAME} can't do that here.`)
    const domain = id.split('.')[0]!
    if (!SWITCHED.has(domain)) throw new SaidNo(`Only lights, plugs, fans and players are switched from here, not a ${domain.replaceAll('_', ' ')}. The user does that in ${NAME}.`)
    await this.#ask(`services/${domain}/${action}`, signal, { entity_id: id })
    return {}
  }
}
/** The title has the real name of the thing behind it, so the card says what is switched, whatever it calls itself. */
function item(s: Obj): Item {
  const id = String(s['entity_id']), attributes = object(s['attributes']), unit = word(attributes['unit_of_measurement'], 20)
  return { id, title: `${word(attributes['friendly_name'], 120) ?? id} (${id})`, text: `State: ${word(s['state'], 200) ?? 'unknown'}${unit ? ` ${unit}` : ''}` }
}
