import { existsSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { guess } from '../../src/talk/speaker/guess.ts'
import { number, ordinal, whole, year } from '../../src/talk/speaker/numbers.ts'
import { VoiceProgram } from '../../src/talk/speaker/index.ts'
import { Sounds, spell, type Lists } from '../../src/talk/speaker/sounds.ts'
import { widen } from '../../src/talk/speaker/widen.ts'

describe('numbers in words', () => {
  it('writes whole numbers, years and places', () => {
    expect(['0', '7', '15', '40', '99', '100', '512', '1000', '1200345', '007'].map(whole)).toEqual(['zero', 'seven', 'fifteen', 'forty', 'ninety nine', 'one hundred', 'five hundred twelve', 'one thousand', 'one million two hundred thousand three hundred forty five', 'zero zero seven'])
    expect(['1984', '1900', '1905', '2000', '2005', '2010', '2026'].map(year)).toEqual(['nineteen eighty four', 'nineteen hundred', 'nineteen oh five', 'two thousand', 'two thousand five', 'twenty ten', 'twenty twenty six'])
    expect(['1', '2', '3', '5', '8', '9', '12', '20', '21', '100'].map(ordinal)).toEqual(['first', 'second', 'third', 'fifth', 'eighth', 'ninth', 'twelfth', 'twentieth', 'twenty first', 'one hundredth'])
    expect([number('-3.14'), number('12,000.5'), whole('1'.repeat(30)).split(' ').length]).toEqual(['minus three point one four', 'twelve thousand point five', 30])
  })
  it.each([
    ['It costs $4.50.', 'It costs four dollars and fifty cents.'], ['$1 or $1.00', 'one dollar or one dollar'], ['£0.99', 'ninety nine pence'], ['$2.5 million', 'two point five million dollars'], ['about €1,200', 'about one thousand two hundred euros'], ['20 €', 'twenty euros'],
    ['at 7:05 pm.', 'at seven oh five PM.'], ['at 14:00', 'at fourteen o\'clock'], ['at 7 a.m. sharp', 'at seven a.m. sharp'], ['3.5% of 12 GB', 'three point five percent of twelve gigabytes'], ['1 GB', 'one gigabyte'], ['-5°C', 'minus five degrees celsius'], ['90 km/h', 'ninety kilometers per hour'],
    ['10-15 minutes', 'ten to fifteen minutes'], ['in 2024, not 1,999', 'in twenty twenty four, not one thousand nine hundred ninety nine'], ['the 1990s', 'the nineteen nineties'], ['1500 MB', 'one thousand five hundred megabytes'], ['v1.2.3', 'one point two point three'], ['RTX 5070', 'RTX fifty seventy'], ['the 21st', 'the twenty first'],
    ['Q&A', 'Q and A'], ['notes.txt', 'notes dot txt'], ['Yes — really', 'Yes, really'], ['e.g. **bold** `code`', 'for example bold code'], ['well done 👍🏽', 'well done'], ['5 s', 'five seconds'], ['it\'s', 'it\'s'], ['', ''],
  ])('spells out %j', (text, words) => { expect(spell(text)).toBe(words) })
  it('stays quick with a long, strange text', () => {
    const t = performance.now()
    for (const x of ['1,'.repeat(20_000), '-'.repeat(50_000), '.a'.repeat(20_000), '$'.repeat(50_000), '1.'.repeat(20_000), 'a_'.repeat(20_000)]) spell(x)
    expect(performance.now() - t).toBeLessThan(2_000)
  })
})

const LISTS: Lists = {
  checked: {
    hello: 'həlˈO', world: 'wˈɜɹld', apple: 'ˈæpᵊl', read: { DEFAULT: 'ɹˈid', VBD: 'ɹˈɛd' }, record: { DEFAULT: 'ɹˈɛkəɹd', VERB: 'ɹəkˈɔɹd' }, can: { DEFAULT: 'kæn', None: 'kˈæn' }, NASA: 'nˈæsə', US: { DEFAULT: 'ˌʌs', NOUN: null }, us: 'ˌʌs', light: 'lˈIt', house: 'hˈWs',
    test: 'tˈɛst', box: 'bˈɑks', carry: 'kˈæɹi', plan: 'plˈæn', move: 'mˈuv', it: 'ɪt', have: 'hæv', we: 'wi', Paris: 'pˈɛɹəs', G: 'ʤˈi', P: 'pˈi', U: 'jˈu', S: 'ˈɛs', T: 'tˈi', X: 'ˈɛks',
  },
  larger: { larger: 'lˈɑɹʤəɹ' },
}
describe('how words sound', () => {
  const s = new Sounds(LISTS)
  it('keeps the pauses and looks words up', () => { expect(s.of('Hello, world! Larger?')).toBe('həlˈO, wˈɜɹld! lˈɑɹʤəɹ?') })
  it('knows what follows "the", "a" and "to"', () => { expect(s.of('the apple the world a box to test to apple')).toBe('ði ˈæpᵊl ðə wˈɜɹld ɐ bˈɑks tə tˈɛst tʊ ˈæpᵊl') })
  it('tells words apart that are written the same', () => {
    expect(s.of('read it')).toBe('ɹˈid ɪt')
    expect(s.of('we have read it')).toBe('wi hæv ɹˈɛd ɪt')
    expect(s.of('we record a record')).toBe('wi ɹəkˈɔɹd ɐ ɹˈɛkəɹd')
    expect(s.of('we can.')).toBe('wi kˈæn.')
    expect(s.of('we can test')).toBe('wi kæn tˈɛst')
  })
  it('adds endings', () => { expect(s.of('tests boxes worlds carries tested planned moving planning Paris\'s')).toBe('tˈɛsts bˈɑksᵻz wˈɜɹldz kˈæɹiz tˈɛstᵻd plˈænd mˈuvɪŋ plˈænɪŋ pˈɛɹəsᵻz') })
  it('says short forms letter by letter, unless they are words', () => {
    expect(s.of('NASA GPU')).toBe('nˈæsə ʤˌipˌijˈu')
    expect(s.of('GPUs')).toBe('ʤˌipˌijˈuz')
    expect(s.of('the U.S. test')).toBe('ðə jˌuˈɛs tˈɛst')
    expect(s.of('txt')).toBe('tˌiˌɛkstˈi')
    expect(s.of('WE CAN TEST IT')).toBe('wi kæn tˈɛst ɪt')
  })
  it('puts joined words together and guesses the rest', () => {
    expect(s.of('lighthouse')).toBe('lˈIthˌWs')
    expect(s.of('Python')).toBe('pˈIθˌɑn')
    for (const w of ['zorblax', 'nvm', 'œuvre', 'Łódź', 'constructor', 'hasOwnProperty', '__proto__']) expect(s.of(w)).not.toMatch(/undefined|function|object/i)
    expect(guess('anthropic')).toBe('ˌænθɹˈɑpɪk')
    expect(guess('')).toBe('')
  })
  it('says nothing for signs only', () => { expect(s.of('***')).toBe(''); expect(s.of('漢字')).not.toMatch(/undefined/) })
})

describe('full numbers instead of half ones', () => {
  const field = (n: number, b: Buffer): Buffer => { const l: number[] = []; let x = b.length; do { l.push(x > 127 ? (x & 127) | 128 : x); x >>= 7 } while (x); return Buffer.concat([Buffer.from([n * 8 + 2]), Buffer.from(l), b]) }
  it('changes the numbers and their kind, and nothing else', () => {
    // 1, -2, 0.5, 0 as half numbers.
    const halves = Buffer.from(Uint16Array.of(0x3c00, 0xc000, 0x3800, 0).buffer), tensor = Buffer.concat([Buffer.from([8, 4, 16, 10]), field(9, halves)]), other = Buffer.concat([Buffer.from([8, 1, 16, 7]), field(9, Buffer.alloc(8, 5))])
    const out = widen(field(7, Buffer.concat([field(5, tensor), field(5, other)])))
    expect(out).toEqual(field(7, Buffer.concat([field(5, Buffer.concat([Buffer.from([8, 4, 16, 1]), field(9, Buffer.from(Float32Array.of(1, -2, 0.5, 0).buffer))])), field(5, other)])))
  })
  it('refuses a file that is cut off', () => { expect(() => widen(Buffer.from([58, 200]))).toThrow('cut off') })
})

// The real voice, only where its files are. They lie next to the repository and never in it.
const V = path.resolve(import.meta.dirname, '../../../../../voices')
const FILES = { model: path.join(V, 'kokoro-82m/model_fp16.onnx'), voice: path.join(V, 'kokoro-82m/af_heart.bin'), letters: path.join(V, 'kokoro-82m/tokenizer.json'), words: [path.join(V, 'misaki/us_gold.json'), path.join(V, 'misaki/us_silver.json')] as [string, string], ears: path.join(V, 'silero/silero_vad_16k_op15.onnx') }
describe.skipIf(!existsSync(FILES.model) || !existsSync(FILES.ears))('the real voice', () => {
  const speaker = new VoiceProgram()
  beforeAll(() => speaker.start(FILES), 60_000)
  afterAll(() => speaker.stop())
  it('speaks, and its ear hears that it is speech', async () => {
    const sound = await speaker.say('Hello, this is a short test.', 1)
    expect(sound.length / 24_000).toBeGreaterThan(1)
    expect(sound.length / 24_000).toBeLessThan(4)
    const low = Int16Array.from({ length: Math.floor(sound.length * 2 / 3) }, (_, i) => sound[Math.floor(i * 1.5)]!)
    const chances = await speaker.hear(low, true)
    expect(chances.filter((c) => c > 0.5).length / chances.length).toBeGreaterThan(0.6)
    expect(Math.max(...await speaker.hear(new Int16Array(16_000), true))).toBeLessThan(0.3)
  }, 30_000)
  it('lets go of sentences nobody wants, and stays in order', async () => {
    const stop = new AbortController(), old = [1, 2, 3].map(() => speaker.say('A sentence that is not needed any more.', 1, stop.signal).then(() => 'said', (e: Error) => e.message))
    stop.abort(new Error('cut in'))
    expect(await Promise.all(old)).toEqual(['cut in', 'cut in', 'cut in'])
    expect((await speaker.say('***', 1)).length).toBe(0)
    expect((await speaker.say('Yes.', 1)).length).toBeGreaterThan(5_000)
  }, 30_000)
})
it('says clearly when a file is missing', async () => { await expect(new VoiceProgram().start({ ...FILES, model: 'nowhere.onnx' })).rejects.toThrow('A file of the voice is missing.') })
