export const TEN_MINUTES = 600_000

interface Ticket {
  person: string
  bot: boolean
  since: number
  start: () => void
  place: (n: number) => void
  previous: number
}

export class Line {
  slots: number
  waiting: Ticket[] = []
  running = new Set<Ticket>()
  #scores = new Map<string, { score: number; time: number }>()
  #perPerson: { atOnce: number; waiting: number }
  #now: () => number
  available = false

  constructor(slots: number, perPerson: { atOnce: number; waiting: number }, now = Date.now) {
    this.slots = slots
    this.#perPerson = perPerson
    this.#now = now
  }

  #active(person: string) {
    return [...this.running].filter(ticket => ticket.person === person).length
  }

  #score(person: string, now: number) {
    const row = this.#scores.get(person)
    return row ? row.score * 2 ** (-(now - row.time) / TEN_MINUTES) : 0
  }

  charge(person: string, read: number, written: number): void {
    const time = this.#now()
    this.#scores.set(person, { time, score: this.#score(person, time) + read + 4 * written })
  }

  forget(person: string): void {
    this.#scores.delete(person)
  }

  #ordered() {
    const now = this.#now()
    const bot = (ticket: Ticket) => Number(ticket.bot && now - ticket.since < TEN_MINUTES)
    return [...this.waiting].sort((a, b) => bot(a) - bot(b) ||
      this.#active(a.person) - this.#active(b.person) ||
      this.#score(a.person, now) - this.#score(b.person, now) || a.since - b.since)
  }

  status(person: string) {
    const ticket = this.#ordered().findIndex(entry => entry.person === person)
    return { place: ticket < 0 ? null : ticket + 1, running: this.running.size, waiting: this.waiting.length }
  }

  add(person: string, bot: boolean, start: () => void, place: (n: number) => void): (() => void) | null {
    const ticket: Ticket = { person, bot, since: this.#now(), start, place, previous: 0 }
    const alreadyWaiting = this.waiting.filter(entry => entry.person === person).length
    this.waiting.push(ticket)
    this.#dispatch()
    if (!this.running.has(ticket) && alreadyWaiting >= this.#perPerson.waiting) {
      this.waiting.splice(this.waiting.indexOf(ticket), 1)
      this.refresh()
      return null
    }
    this.refresh()
    return () => {
      const index = this.waiting.indexOf(ticket)
      if (index >= 0) this.waiting.splice(index, 1)
      this.running.delete(ticket)
      this.tick()
    }
  }

  #dispatch(): void {
    while (this.available && this.running.size < this.slots) {
      const next = this.#ordered().find(ticket => this.#active(ticket.person) < this.#perPerson.atOnce ||
        this.waiting.every(other => other.person === ticket.person))
      if (!next) break
      this.waiting.splice(this.waiting.indexOf(next), 1)
      this.running.add(next)
      next.start()
    }
  }

  tick(): void {
    this.#dispatch()
    this.refresh()
  }

  refresh(): void {
    this.#ordered().forEach((ticket, index) => {
      const place = index + 1
      if (ticket.previous !== place) {
        ticket.previous = place
        ticket.place(place)
      }
    })
  }
}
