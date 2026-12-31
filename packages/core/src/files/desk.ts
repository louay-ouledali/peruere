import { readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { FILE_LIMITS, type ChatFile, type DrawShape, type StoreCard, type StoreQuery } from '@app/shared'
import type { FoundBrowser } from '../control/browser/find.ts'
import type { Picture } from '../control/types.ts'
import type { Files } from './files.ts'
import type { Chart } from './make/chart.ts'
import { make, makeChart, type Made } from './make/make.ts'
import { find, outline, show, type Part } from './parts.ts'
import type { Draw } from '../draw/draw.ts'
import { isCorrection } from '../agent/feedback.ts'

/** What a tool may use while it runs. */
interface Run { max: number; signal: AbortSignal; place?: unknown; picture?(p: Picture): void; storeCards?(cards: StoreCard[]): void }
/** The files of one session, the way its model works with them. */
/** Draws, for the AI of a chat. */
export type Artist = Pick<Draw, 'order'> & Partial<Pick<Draw, 'again' | 'how' | 'lastWish' | 'betterModel'>>
/** Whether the words ask for the last picture to be better, and not for another one. */
export const wantsBetter = (words: string): boolean => (isCorrection(words) || /\b(?:better|fix|improve)\b/i.test(words)) && !/\b(?:another|new|different|instead)\b/i.test(words)

const DRAWS = /\b(?:images?|pictures?|photos?|photograph\w*|drawings?|illustrations?|anime|manga|art(?:work)?|logos?|paint\w*)\b/i, SEES = /\b(?:sees?|seeing|reads?|reading|vision|understands?|describes?|looks? at|recogni[sz]\w+)\b/i
/** Two to four words for a picture nobody named. */
const titleOf = (text: string): string => {
  const words = text.replace(/[^\p{L}\p{N}'’ -]+/gu, ' ').split(/\s+/).filter((w) => w.length > 2 && !/^(?:all|yes|yeah|well|hey|hello|please|just|some|now|then|the|and|with|for|please|generate|draw|make|create|give|show|picture|image|photo|about|realistic|can|could|you|want|would|like|right|okay|that|this|now|use|have|access|model|generation)$/i.test(w)).slice(0, 4).join(' ')
  return words ? words[0]!.toUpperCase() + words.slice(1, 60) : 'Picture'
}
export class FileDesk {
  #files: Files
  #session: string
  #browser: () => FoundBrowser | null
  #sees: boolean
  /** Files of messages the user went back from. */
  #gone: ReadonlySet<string>
  /** Where the documents of its collection lie. */
  #shelf: string | null
  /** Made or handed out since the last look. */
  #given: ChatFile[] = []
  /** Makes pictures from words, when a model for it is here. */
  #artist: Artist | null
  #request: string
  /** How often the model has drawn for the user's last message. Once more than the first time, and then the user decides. */
  #drawn: number
  #store: ((input: StoreQuery) => Promise<{ text: string; cards: StoreCard[] }>) | undefined
  constructor(files: Files, session: string, browser: () => FoundBrowser | null, sees: boolean, gone: ReadonlySet<string> = new Set(), shelf: string | null = null, artist: Artist | null = null, request = '', store?: (input: StoreQuery) => Promise<{ text: string; cards: StoreCard[] }>, drawn = 0) { this.#drawn = drawn; this.#shelf = shelf; this.#artist = artist; this.#files = files; this.#session = session; this.#browser = browser; this.#sees = sees; this.#gone = gone; this.#request = request; this.#store = store }
  async store(input: StoreQuery, show?: (cards: StoreCard[]) => void): Promise<string> {
    if (!this.#store) throw new Error('The store is unavailable here.')
    // "A model for anime pictures" is a model that draws, whatever the AI writes into its call. One that sees or reads pictures is a model for chats.
    const wish = [input.words, input.for].filter(Boolean).join(' ') || this.#request
    const draws = input.what === 'models' && DRAWS.test(`${wish} ${this.#request}`) && !SEES.test(`${wish} ${this.#request}`)
    const result = await this.#store(draws ? { ...input, what: 'pictures' } : input)
    show?.(result.cards)
    return result.text
  }
  given(): ChatFile[] { return this.#given.splice(0) }

  async read(which: string, part: number, words: string | undefined, d: Run): Promise<string> {
    if (this.#shelf && /^(all|all documents|\*)$/i.test(which.trim())) {
      if (words) return this.#through(this.#shelf, words, d)
      return `Say with find which words to look for, or name one of them:\n${this.#files.all(this.#shelf).map((f) => `- ${f.name}`).join('\n').slice(0, d.max)}`
    }
    const f = this.#named(which)
    if (f.kind === 'picture') {
      const p = this.#sees ? this.#files.picture(f.id) : null
      if (!p) return 'This is a picture, and you can\'t see it. Tell the user that a model that sees pictures is needed.'
      d.picture?.(p)
      return `Here is ${f.name}.`
    }
    if (f.eyes) {
      if (!this.#sees) return 'This document is only a scan, and you can\'t see pictures. Tell the user that a model that sees pictures is needed.'
      const p = await this.#files.page(f.id, part)
      if (!p) return part > (f.pages ?? 0) ? `This document has ${f.pages} pages.` : 'There is no picture on this page.'
      d.picture?.(p)
      return `Here is page ${part} of ${f.pages} of ${f.name}.`
    }
    return this.#words(this.#files.parts(f.id), part, words, d)
  }
  /** A PDF, a document of Office or a picture in the folder. */
  async outside(full: string, part: number, words: string | undefined, d: Run): Promise<string> {
    if (statSync(full).size > FILE_LIMITS.bytes) throw new Error(`This file is larger than ${Math.round(FILE_LIMITS.bytes / 2 ** 20)} MB.`)
    const name = path.basename(full), f = await this.#files.outside(name, readFileSync(full), part)
    d.signal.throwIfAborted()
    if (f.kind !== 'picture' && !f.eyes) return `${f.note ? `(${f.note})\n` : ''}${this.#words(f.parts, part, words, d)}`
    if (!this.#sees || !d.picture) return `This is ${f.eyes ? 'only a scan' : 'a picture'}, and this model sees no pictures. Name the models here that do (about_this_app says which) and offer to switch.`
    if (!f.picture) return f.why ?? (part > (f.pages ?? 0) ? `This document has ${f.pages} pages.` : 'There is no picture on this page.')
    d.picture(f.picture)
    return f.eyes ? `Here is page ${part} of ${f.pages} of ${name}.` : `Here is ${name}.`
  }
  /** The file of the chat with this name, if there is one. */
  sent(which: string): ChatFile | null { try { return this.#named(which) } catch { return null } }
  /** What was sent in the chat comes before the collection. */
  #named(which: string): ChatFile {
    try { return this.#files.named(this.#session, which, this.#gone) } catch (e) { if (!this.#shelf || !this.#files.all(this.#shelf).length) throw e; return this.#files.named(this.#shelf, which) }
  }
  /** The best places out of all documents of the collection, each with where it stands. */
  #through(shelf: string, words: string, d: Run): string {
    const hits: { name: string; text: string; score: number }[] = [], shut: string[] = [], all = this.#files.all(shelf), wanted = words.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1)
    for (const f of all) {
      d.signal.throwIfAborted()
      if (f.kind === 'picture' || f.eyes) { shut.push(f.name); continue }
      const parts = this.#files.parts(f.id), text = parts.length ? find(parts, words, Math.max(800, Math.floor(d.max / 3))) : ''
      if (!text || text.startsWith('None of these words')) continue
      const low = text.toLowerCase()
      hits.push({ name: f.name, text, score: wanted.filter((w) => low.includes(w)).length })
    }
    const note = shut.length ? `\n\n(Not looked through, because they are pictures or scans: ${shut.slice(0, 10).join(', ')}.)` : ''
    if (!hits.length) return `These words stand in none of the ${all.length} documents. Try others, also in the language of the documents.${note}`
    let out = ''
    for (const h of hits.sort((a, b) => b.score - a.score)) { const t = `${out ? '\n\n' : ''}From ${h.name}: ${h.text}`; if (out && out.length + t.length > d.max - note.length - 60) { out += '\n\n(There is more in other documents. Look for something more exact.)'; break } out += t }
    return out + note
  }
  #words(parts: Part[], part: number, words: string | undefined, d: Run): string {
    if (!parts.length) return 'There is no text in this document.'
    if (words) return find(parts, words, d.max)
    const whole = part === 1 && parts.length > 1 && parts.reduce((n, p) => n + p.text.length + 40, 0) > d.max
    return whole ? `What is in it:\n${outline(parts, Math.floor(d.max / 4))}\n\n${show(parts, 1, Math.floor(d.max * 0.7))}` : show(parts, part, d.max)
  }
  /** `folder`: this session has one, and a small model easily thinks the card is a file in it. */
  async #give(m: Made, folder: boolean): Promise<string> {
    const f = await this.#files.add(this.#session, m.name, m.data, m.opens)
    this.#given.push(f)
    const pages = f.pages ? `, ${f.pages} ${f.kind === 'powerpoint' ? 'slides' : f.kind === 'excel' ? 'sheets' : 'pages'}` : ''
    return `Done: ${f.name}${f.pages === 1 ? '' : pages}. The user sees it in the chat now, with buttons to open and save it. Don't repeat the content.${folder ? ' It is only a card in the chat, not a file in the working folder. If it belongs there, use write_file.' : ''}${m.note ? ` ${m.note}` : ''}`
  }
  async make(name: string, content: string, d: Run): Promise<string> { return this.#give(await make(name, content, { browser: this.#browser, picture: (n) => this.#picture(n), signal: d.signal }), !!d.place) }
  /** A file the app made itself. */
  async hand(name: string, data: Buffer, d: Run): Promise<string> { return this.#give({ name, data }, !!d.place) }
  async chart(name: string, chart: Chart, d: Run): Promise<string> { return this.#give(await makeChart(name, chart, { browser: this.#browser, picture: () => null, signal: d.signal }), !!d.place) }
  /** The answer to a first call that only says what is wished. */
  #told = false
  /** The first call is told how. Many models then write a fine description and send it as the wish once more: that is the order, and it is drawn. */
  async begin(wish: string, model: string | undefined, d: Run): Promise<string> {
    if (!this.#told || !wish.trim()) { this.#told = true; return this.howToDraw(wish, model) }
    return this.draw({ pictures: [{ title: titleOf(this.#request || wish), shows: wish.trim() }], model }, d)
  }
  howToDraw(wish: string, model?: string): string {
    if (!this.#artist) throw new Error('Pictures can\'t be made here.')
    return this.#artist.how?.(this.#session, [this.#request, wish].join(' '), model) ?? 'There is no model for pictures here yet. Show the user one from the store that fits the wish.'
  }
  async draw(i: { pictures: { title: string; shows: string; subjects?: string[] | undefined; not?: string | undefined; shape?: DrawShape | undefined }[]; model?: string | undefined; why?: string | undefined; loras?: { id: string; strength?: number | undefined }[] | undefined; begin_with?: string | undefined; change?: number | undefined }, d: Run): Promise<string> {
    if (!this.#artist) throw new Error('Pictures can\'t be made here.')
    // "The face is wrong" means this picture, better, and not another one by chance.
    const better = !i.begin_with && i.pictures.length === 1 && wantsBetter(this.#request) && this.#artist.lastWish?.(this.#session)
      ? this.#files.all(this.#session).filter((f) => f.kind === 'picture' && f.from === 'ai').at(-1) : undefined
    const from = i.begin_with ? this.#named(i.begin_with) : better ?? null
    if (from && from.kind !== 'picture') throw new Error(`${from.name} is not a picture.`)
    const pictures = i.pictures.map((p) => ({
      name: p.title, shows: p.subjects ? `${p.subjects.join(', ')}, ${p.shows}` : p.shows, not: p.not, shape: p.shape,
    }))
    if (this.#drawn >= 2) return 'Nothing is drawn. You have drawn again once already since the user wrote. Say what is there and what is still wrong with it, and ask the user whether you should draw another one.'
    const again = this.#artist.again?.(pictures.map((p) => p.shows), this.#session, [this.#request, ...i.pictures.map((p) => p.title)].join(' '), i.model, i.why)
    if (again) return again
    const r = await this.#artist.order({ pictures, wish: this.#request, model: i.model, loras: i.loras, ...(from ? { from: { fileId: from.id, change: i.change ?? (better ? 0.45 : 0.6) } } : {}), signal: d.signal }, this.#session)
    this.#given.push(...r.files)
    if (r.restoreError) throw r.restoreError
    const before = this.#drawn
    if (r.files.length) this.#drawn++
    const all = i.pictures.length, n = r.files.length, model = r.model ? ` Picture model used: ${r.model}.` : '', here = n ? `${n === all ? '' : `${n} of ${all} ${n === 1 ? 'is' : 'are'} done. `}The user sees ${n === 1 ? 'it' : 'them'} in the chat now: ${r.files.map((f) => f.name).join(', ')}.${model}` : ''
    if (r.stopped) return `The user stopped it. ${here} Ask in one sentence what should be different. Don't begin again by yourself.`.replace('  ', ' ')
    if (r.problem && !n) throw new Error(`No picture came. ${r.problem} Tell the user why, and what helps. Only try again when you can change what was wrong.`)
    if (r.problem) return `${here} Then it stopped: ${r.problem} Tell the user why, and what helps.`
    if (n && r.modelId && d.storeCards) {
      const better = this.#artist.betterModel?.(this.#session, this.#request, r.modelId)
      if (better) d.storeCards([better])
    }
    const made = `Done. ${here}${r.model ? ' Tell the user which picture model was used.' : ''}${i.model && i.why ? ` Include your reason for choosing it (${JSON.stringify(i.why)}).` : ''}`, first = r.files[0]
    const picture = this.#sees && d.picture && first ? this.#files.picture(first.id) : null
    if (picture) {
      d.picture!(picture)
      const once = before ? 'Don\'t draw again by yourself.' : 'If something that was asked for is plainly missing or broken, draw once more, and only once.'
      return `${made} Here is ${first!.name}. Look at it and compare with the wish: is everything there, face, hands, objects? Say in one or two sentences what is good and what is wrong. ${once}`
    }
    return `${made} Say that it is here and ask one short question about it. Say nothing about waiting or about what you did while it was drawn. Don't claim that it shows what was asked. Only if the user asks you to look: this model sees no pictures, so name the models here that do (about_this_app says which) and offer to switch.`
  }
  handOut(full: string, _: Run): Promise<string> {
    const s = statSync(full)
    if (!s.isFile()) throw new Error('This is not a file.')
    if (s.size > FILE_LIMITS.bytes) throw new Error(`This file is larger than ${Math.round(FILE_LIMITS.bytes / 2 ** 20)} MB. Tell the user where it is instead.`)
    return this.#give({ name: path.basename(full), data: readFileSync(full) }, false)
  }
  /** Only from this chat. An address on the web or a path on the disk finds nothing. */
  #picture(name: string): { type: string; data: Buffer } | null {
    let f: ChatFile
    try { f = this.#files.named(this.#session, name.replace(/^\.\//, ''), this.#gone) } catch { return null }
    if (f.kind !== 'picture' && f.type !== 'image/svg+xml') return null
    // Photos are large. The small copy is sharp enough for a page.
    const small = f.bytes > 2e6 ? this.#files.picture(f.id) : null
    return small ?? { type: f.type, data: this.#files.data(f.id) }
  }
}
