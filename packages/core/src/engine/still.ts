/** Ends an answer that would never end by itself: one that writes the same thing over and over, or one whose engine no longer moves. */
export class Stuck extends Error {
  how: 'still' | 'circles'
  constructor(how: 'still' | 'circles') { super(how === 'still' ? 'The engine stood still.' : ROUND); this.how = how }
}
export const ROUND = 'The model wrote the same thing over and over, so the app stopped it. Ask again, or choose another model.'
/** Said to the model once, when it went round in circles. */
export const ONCE = '(This note comes from the app. You wrote the same thing over and over, so the app stopped you. Write it once and keep it short, or answer in words.)'

/** Whether a text ends in one piece that stands there at least four times in a row. `least` is the length of the end that is looked at. */
export function circles(text: string, least: number): boolean {
  if (text.length < least) return false
  const end = text.slice(-least), key = end.slice(-40), before = end.lastIndexOf(key, end.length - 41), period = end.length - 40 - before
  if (before < 0 || period * 4 > least) return false
  for (let i = end.length - 1; i >= period; i--) if (end[i] !== end[i - period]) return false
  return true
}

/** Fields that may hold a whole file, a long text or the call of another tool. */
const LONG = /text|content|code|body|command|script|edit|patch|html|old|new|data|input|argument|message|note|step|goal|task|prompt|brief|value|row|cell|slide|page/i
/** A call without such a field is never this long: a wish, some names, a few settings. */
const SHORT_CALL = 8_000
/** Watches the calls of one answer while they are written. */
export function callWatch(tools: { function: { name: string; parameters: unknown } }[] | undefined): (call: { tool: string; input: string }) => boolean {
  const looked = new Map<object, number>()
  return (call) => {
    if (call.input.length < (looked.get(call) ?? 2_000)) return false
    looked.set(call, call.input.length + 400)
    const known = tools?.find((t) => t.function.name === call.tool), fields = Object.keys((known?.function.parameters as { properties?: object } | undefined)?.properties ?? { input: 0 })
    const long = fields.some((f) => LONG.test(f))
    return (!long && call.input.length > SHORT_CALL) || circles(call.input, long ? 12_000 : 2_000)
  }
}

/** Looks at one answer while it comes. After the first sign of life words follow each other quickly: long silence means the engine goes round without writing, or stands still. `look` tells where the engine is, or null. */
export class StillWatch {
  #timer: NodeJS.Timeout
  #quiet = 0
  #begun = false
  #at: string | null = null
  #since = 0
  /** `every`: milliseconds between two looks at the clock. Counted in looks, so the time a computer sleeps is not taken for silence. `most`: after so many without a word it is over in any case. `reading`: so many may pass while a part of the text is read. */
  constructor(look: () => Promise<{ at: string; writing: boolean } | null>, stuck: () => void, every = 1_500, most = 40, reading = 90) {
    this.#timer = setInterval(() => {
      const quiet = ++this.#quiet
      if (this.#begun && quiet >= most) return this.#end(stuck)
      if (quiet < 5) return
      void look().catch(() => null).then((now) => {
        // A word came in the meantime, so this look is old.
        if (this.#quiet < quiet) return
        if (!now || now.at !== this.#at) { this.#at = now?.at ?? null; this.#since = quiet; return }
        // Reading a long part at once may take a slow computer minutes. Writing one word never does.
        if (quiet - this.#since >= (now.writing ? 3 : reading)) this.#end(stuck)
      })
    }, every)
    this.#timer.unref()
  }
  /** A sign of life. */
  sign(): void { this.#begun = true; this.#quiet = 0; this.#at = null }
  #end(stuck: () => void): void { this.end(); stuck() }
  end(): void { clearInterval(this.#timer) }
}
