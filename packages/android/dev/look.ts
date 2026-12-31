/** Walks through the screens like a user and takes pictures of them. `node packages/android/dev/look.ts <folder> [360x800]` */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { wav } from '../../core/src/voice/sound.ts'
import { eyes, faults } from './eyes.ts'
import { stand } from './stand.ts'

const [out = 'shots', size = '360x800'] = process.argv.slice(2), [w, h] = size.split('x').map(Number) as [number, number]
let half = process.argv[4] ?? ''
mkdirSync(out, { recursive: true })
// The made-up microphone hears somebody for a second, then nothing for a while, over and over. Nothing comes out of the loudspeaker.
const heard = join(tmpdir(), `app-look-${process.pid}.wav`)
if (half === 'talk') { const x = Int16Array.from({ length: 16_000 * 14 }, (_, i) => (i > 64_000 && i < 80_000 ? 9_000 * Math.sin(i / 8) : 0)); writeFileSync(heard, wav(x)) }
// Made-up keys go to a made-up service, never to the real one.
if (half === 'connect') process.env['LOOK_CONNECT'] = '1'
// The story of a day with the phone has a model of its own.
if (half === 'day') process.env['FAKE_PLAY'] = new URL('actors/phone.mjs', import.meta.url).href
// An answer that is written anew has a model of its own too.
if (half === 'anew') process.env['FAKE_PLAY'] = new URL('actors/twice.mjs', import.meta.url).href
// After a meeting and after work: a calendar that is made up, and a clock that can be moved on.
if (half === 'after' || half === 'keyboard') Object.assign(process.env, { FAKE_PLAY: new URL('actors/meeting.mjs', import.meta.url).href, LOOK_STORY: '1', LOOK_NET: '1' })
const s = await stand(), e = await eyes(s.url, w, h, false, half === 'talk' ? ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${heard}`, '--autoplay-policy=no-user-gesture-required', '--mute-audio'] : [])
// The same walk in one of the ready themes: LOOK_THEME=Paper.
if (process.env.LOOK_THEME) await s.core('theme', { name: process.env.LOOK_THEME })
/** Nothing may stick out at the side, and nothing to touch may be smaller than a finger. */
const check = async (name: string): Promise<void> => {
  const bad = await e.run<string[]>(`(() => { const seen = (r) => r.width && r.height && r.bottom > 0 && r.top < innerHeight, out = []; if (document.documentElement.scrollWidth > innerWidth) out.push('page is wider than the screen'); for (const x of document.querySelectorAll('button, a, input, textarea')) { const r = x.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); if (!seen(r) || !x.contains(top)) continue; const n = (x.getAttribute('aria-label') ?? x.textContent).trim().slice(0, 40); if ((r.right > innerWidth + 1 || r.left < -1) && !x.closest('.keys, .choice, .tabs, .prose, .spent')) out.push('sticks out: ' + n); if (r.height < 43.5 && !x.closest('.prose, .code, .locks, .choice, .switch') && x.role !== 'switch') out.push(Math.round(r.height) + ' high: ' + n) } return out })()`)
  for (const b of bad) console.log(`${name}: ${b}`)
}
/** Told once each. */
const seen = new Set<string>()
const shot = async (name: string): Promise<void> => { for (const b of await e.run<string[]>(`(${faults.toString()})()`)) if (!seen.has(b)) { seen.add(b); console.log(`${name}: ${b}`) } if (await e.run(`document.querySelector('.stack-of-pages').scrollTop`)) console.log(`${name}: the page can't be scrolled, it slips instead`); await e.shot(join(out, `${size}-${name}.png`)); await check(name) }
try {
  await e.until(`document.querySelector('.list .item') && !document.querySelector('.away')`, 'the chats')
  await e.until(`document.body.innerText.includes('Needs your answer')`, 'the question')
  await shot('chats')
  if (half === 'day') {
    const still = (ms = 600): Promise<void> => new Promise((r) => setTimeout(r, ms)), ok = (what: string, good: boolean): void => { console.log(`${good ? 'ok ' : 'BAD'} ${what}`) }
    const page = (): Promise<string> => e.run<string>(`document.body.innerText`), sees = async (what: string, words: RegExp, ms = 15_000): Promise<void> => { const end = Date.now() + ms; while (!words.test(await page()) && Date.now() < end) await still(200); ok(what, words.test(await page())); await still(300) }
    const write = async (words: string): Promise<void> => { await e.run(`document.querySelector('.write textarea').focus()`); await e.type(words); await e.tap('Send') }
    await s.core('bots'); await s.core('botasks', { name: 'New mail' }); await still(6_000)
    await e.run(`document.querySelector('.bell button').click()`); await sees('the message of the bot came', /Shall I follow this/); await shot('day-1-came')
    await e.run(`[...document.querySelectorAll('button, li')].find((b) => b.textContent.includes('Shall I follow') && b.getClientRects().length).click()`); await sees('it opens in the chat of the bot, with its words', /Shall I follow this/); await shot('day-2-open')
    await write('Yes.'); await sees('the yes is taken', /I follow it now/); await shot('day-3-yes')
    s.set.file = { name: 'slides.md', data: '# New prices\n\nEverything costs five percent more from May.\n' }
    await e.run(`document.querySelector('[aria-label="Add pictures and documents"]').click()`); await still(); await e.tap('Files'); await still(); await write('@Dawn look at this'); await sees('Dawn has it', /Dawn has it now/); await shot('day-4-dawn')
    await still(4_000); await e.tap('Back'); await still(); await e.run(`document.querySelector('.bell button').click()`); await sees('Dawn says what is missing', /can.t find “Explain the delivery times”|still open|missing/i); await shot('day-5-missing'); await e.tap('Back'); await still(); await e.tap('New mail'); await sees('back in the same chat', /Dawn has it now/); await shot('day-6-chat')
    s.drop(true); await still(1_500); await write('And what is still missing?'); await sees('what is written waits', /Waits for your computer/); await shot('day-7-waits')
    s.drop(false); await sees('it goes later and is answered', /The delivery times are still missing/, 25_000); ok('nothing waits any more', !/Waits for your computer|On its way/.test(await page())); await shot('day-8-gone')
    const chat = (await s.core('sessions') as { id: string; schedule?: unknown }[]).find((x) => x.schedule)!
    await s.core('typed', { title: chat.id, text: 'Good, I will add the delivery times tonight.' }); await sees('what is written at the computer stands in the same chat', /add the delivery times tonight/); await shot('day-9-computer')
    half = 'none'
  }
  if (half === 'anew') {
    const h = await s.core('moment', { name: 'anew' }) as { title: string }
    await e.until(`document.body.innerText.includes(${JSON.stringify(h.title)})`, 'the chat'); await e.tap(h.title)
    await e.until(`document.body.innerText.includes('Writing it anew')`, 'the line'); await shot('anew')
    half = 'none'
  }
  // Two models in one chat.
  if (half === 'duo') {
    const mind = async (): Promise<void> => { await e.run(`document.querySelector('.mind').click()`); await e.until(`document.querySelector('.up')`); await new Promise((r) => setTimeout(r, 400)) }, press = (q: string, n = 0): Promise<unknown> => e.run(`[...document.querySelectorAll(${JSON.stringify(q)})].at(${n}).click()`), still = (): Promise<void> => new Promise((r) => setTimeout(r, 500)), end = (): Promise<unknown> => e.run(`document.querySelector('.up-body').scrollTop=9999`)
    await s.core('duo'); await e.until(`document.body.innerText.includes('Bread')`, 'the chat'); await e.tap('Bread'); await e.until(`document.querySelector('.other')`, 'the way to the other one'); await shot('duo-chat')
    await mind(); await shot('duo-mind'); await press('.may button', -1); await shot('duo-next'); await press('.up .item', 1); await e.until(`document.querySelector('.duo .sheet-list')`, 'the page'); await still(); await shot('duo-page'); await end(); await still(); await shot('duo-page-end')
    await press('.duo .sheet-list button', 0); await e.until(`document.querySelector('.duo .sheet-list button').classList.contains('on')`, 'one model again'); await still(); await shot('duo-page-none'); await press('.duo .sheet-list button', 1); await e.until(`document.querySelector('.pace.two')`, 'two again'); await e.tap('Close'); await still(); await e.tap('Close'); await still()
    await s.core('duo', { empty: 'yes' }); await e.run(`document.querySelector('.write textarea').focus()`); await e.type('Explain why sourdough keeps longer.'); await e.tap('Send'); await e.until(`document.querySelector('.alone')`, 'the light one alone'); await still(); await e.run(`document.activeElement.blur()`); await shot('duo-alone'); await s.core('duo', { empty: 'no' })
    await e.tap('Back'); await e.tap('Price lists'); await e.until(`document.querySelectorAll('.pieces').length === 2`, 'both plans'); await still(); await shot('duo-hard'); await e.run(`document.querySelector('.pieces .fold button').click()`); await still(); await e.run(`document.querySelector('.pieces').scrollIntoView({ block: 'start' })`); await shot('duo-plan'); await e.tap('Back')
    console.log('fingers', s.fingers); half = 'none'
  }
  if (half === 'auto') {
    const still = (ms = 500): Promise<void> => new Promise((r) => setTimeout(r, ms))
    await s.core('moment', { name: 'versions' }); await e.until(`document.body.innerText.includes('A name for the bakery')`, 'the chat'); await e.tap('A name for the bakery'); await e.until(`document.querySelector('.versions')`, 'the way to the earlier answer'); await shot('versions'); await e.tap('Back'); await e.until(`!document.querySelector('.versions')`, 'the list')
    await s.core('auto'); await e.until(`document.body.innerText.includes('The failing check')`, 'the chat'); await e.tap('The failing check'); await e.until(`document.querySelector('.took .link')`, 'the line'); await still(); await shot('auto-chat')
    await e.run(`document.querySelector('.mind').click()`); await e.until(`document.querySelector('.pace button')`, 'the choice'); await still(); await shot('auto-mind'); await e.run(`document.querySelector('.pace').scrollIntoView({ block: 'center' })`); await shot('auto-mind-pace')
    await e.run(`document.querySelector('.up .item').scrollIntoView(); document.querySelector('.up .item').click()`); await still(); await shot('auto-mind-all')
    console.log('fingers', s.fingers); half = 'none'
  }
  if (half === 'learn') {
    const still = (ms = 500): Promise<void> => new Promise((r) => setTimeout(r, ms))
    await e.tap('Settings'); await e.tap('Improve'); await e.until(`[...document.querySelectorAll('.row h3, .way b')].some((x) => x.textContent === 'Learning')`, 'the row'); await still(); await e.run(`[[...document.querySelectorAll('.page .row, .page .way')].find((r) => r.querySelector('h3, b')?.textContent === 'Learning')].forEach((x) => (x.matches('.way') ? x : x.querySelector('button, a')).click())`); await e.until(`document.body.innerText.includes('What it learned')`, 'the page')
    await s.core('learned'); await e.until(`document.body.innerText.includes('The small tasks are off')`, 'the fault'); await still(); await shot('learn-page'); await e.run(`document.querySelector('.page').scrollTop = 99999`); await still(); await shot('learn-end')
    console.log('fingers', s.fingers); half = 'none'
  }
  if (half === 'think') {
    const still = (ms = 500): Promise<void> => new Promise((r) => setTimeout(r, ms))
    await s.core('think'); await e.until(`document.body.innerText.includes('Sums of primes')`, 'the chat'); await e.tap('Sums of primes'); await e.until(`document.querySelector('.receipt')`, 'the line below'); await still(); await shot('think-chat')
    await e.run(`document.querySelector('.mind').click()`); await e.until(`document.querySelector('.pace button')`, 'the choice'); await still(); await e.run(`document.querySelector('.pace').scrollIntoView({ block: 'center' })`); await shot('think-mind')
    console.log('fingers', s.fingers); half = 'none'
  }
  // Needs LOOK_CONNECT. Nobody outside is asked.
  if (half === 'connect') {
    const row = (n: string): Promise<unknown> => e.run(`[[...document.querySelectorAll('.page .row, .page .way')].find((r) => r.querySelector('h3, b')?.textContent === ${JSON.stringify(n)})].forEach((x) => (x.matches('.way') ? x : x.querySelector('button, a')).click())`), key = async (k: string): Promise<void> => { await e.run(`(() => { const x = document.querySelector('.web-own .field'); x.focus(); x.select() })()`); await e.type(k) }
    await e.tap('New chat'); await e.tap('Chat'); await e.until(`document.querySelector('.mind')`, 'the model'); await e.run(`document.querySelector('.mind').click()`); await e.tap('Deep research'); await e.until(`document.querySelector('.open-only')`, 'the note'); await shot('con-research'); await e.run(`document.querySelector('.open-only .link').click()`); await e.until(`document.querySelectorAll('.page .row, .page .way').length > 5`, 'the list'); await shot('con-list')
    await row('Exa'); await e.until(`document.querySelector('.web-steps')`); await shot('con-exa'); await key('wrong-key'); await e.tap('Connect'); await e.until(`document.querySelector('.web-said')`, 'the answer'); await e.run(`document.activeElement.blur()`); await shot('con-no')
    await key('good-key'); await e.tap('Connect'); await e.until(`document.querySelector('.web-said') && !document.querySelector('.web-steps')`, 'connected'); await shot('con-yes'); s.say('back'); await e.until(`document.querySelectorAll('.page .row, .page .way').length > 5`, 'the list after back'); await shot('con-list-one'); s.say('back'); await e.until(`document.body.textContent.includes('Exa is connected')`, 'the page after back'); await shot('con-page')
  }
  // Needs LOOK_WEB with a kept web.db, and asks only for squares of the map.
  if (half === 'web') {
    const ask = async (title: string, tool: string, input: object, text: string): Promise<void> => { await s.core('chat', { title, text: `${title}? do ${JSON.stringify([[[tool, input]], text])}` }) }
    await ask('Something with leeks', 'search', { where: 'recipes', question: 'easy leek and potato soup' }, 'Here are a few that fit what you have. The first one [1] is the quickest. If you want it lighter, leave the cream out and blend half of the soup [1, 3].')
    await ask('Musée d’Orsay', 'search', { where: 'places', question: "Musée d'Orsay, Paris" }, 'The museum stands on the left bank of the Seine, in a former railway station [1]. It is closed on Mondays.')
    await ask('Museums in Strasbourg', 'search', { where: 'places', question: 'museum, Strasbourg' }, 'Here are five. Press one in the list to see it on the map.')
    await ask('Red pandas', 'search', { where: 'pictures', question: 'red panda' }, 'They live in the forests of the eastern Himalayas and are about as large as a cat.')
    await ask('How tall is the Eiffel Tower', 'search', { where: 'web', question: 'How tall is the Eiffel Tower?' }, 'It is **330 metres** tall, with the antennas on top [1].')
    const top = (q: string): Promise<unknown> => e.run(`(() => { const x = document.querySelector(${JSON.stringify(q)}), m = document.querySelector('.messages'); m.scrollTop += x.getBoundingClientRect().top - m.getBoundingClientRect().top - 12 })()`)
    await e.tap('Something with leeks'); await e.until(`document.querySelectorAll('.recipe img, .source img').length > 1`, 'something about leeks'); await shot('web-recipes')
    // The open sources know few recipes, so on some days there is no card for one.
    if (await e.run(`!!document.querySelector('.recipe')`)) { await top('.recipes'); await e.run(`document.querySelector('.recipe').click()`); await shot('web-recipe'); await e.tap('Close') }
    await e.run(`document.querySelector('.answer:last-of-type .receipt').scrollIntoView()`); await shot('web-end'); await e.tap('Back')
    await e.tap('Musée d’Orsay'); await e.until(`document.querySelector('.world')`); await top('.place'); await shot('web-place'); await e.run(`document.querySelector('.map-open').click()`); await shot('web-map'); await e.tap('Close'); await e.tap('Back')
    await e.tap('Museums in Strasbourg'); await e.until(`document.querySelector('.place-list')`); await top('.place'); await shot('web-places'); await e.tap('Back')
    await e.tap('Red pandas'); await e.until(`document.querySelectorAll('.gallery img').length > 5`); await top('.gallery'); await shot('web-gallery'); await e.run(`document.querySelector('.gallery button').click()`); await shot('web-picture'); s.say('back'); await e.until(`!document.querySelector('dialog[open]') && document.querySelector('.gallery')`, 'the chat again after back'); await e.tap('Back')
    await e.tap('How tall is the Eiffel Tower'); await e.until(`document.querySelector('.source')`); await shot('web-answer'); await e.run(`document.querySelector('.mind').click()`); await shot('web-switch'); await e.tap('Close'); await e.tap('Back')
    await e.tap('Settings'); await shot('web-settings'); await e.tap('Web'); await e.until(`document.querySelectorAll('.page .row, .page .way').length > 2`); await shot('web-page'); await e.tap('Open sources'); await shot('web-services')
  }
  if (half === 'types') {
    const still = (n = 350): Promise<void> => new Promise((r) => setTimeout(r, n)), more = async (): Promise<void> => { await e.tap('More'); await still() }, says = (t: string): Promise<void> => e.until(`document.body.innerText.includes(${JSON.stringify(t)})`, `“${t}”`)
    const finger = (what: string, before: number): void => { const f = s.fingers.slice(before); console.log(f.some((x) => x.startsWith(what)) ? 'ok  finger for' : 'BAD no finger for', what); if (!f.some((x) => x.startsWith(what))) process.exitCode = 1 }
    const { folder } = await s.core('types') as { folder: string }; await says('Offers for a heat pump'); await still(); await shot('two-list')
    await e.tap('New chat'); await still(); await shot('two-new'); await e.tap('Work'); await still(); await shot('two-where'); let n = s.fingers.length; await e.tap('Without a folder'); await says('What should we do on your computer?'); finger('sessions.create', n); await still(); await shot('two-work')
    await more(); await shot('two-work-more'); await e.tap('Permission'); await still(); await shot('two-rights-bare'); await e.tap('Close'); await still(); await e.tap('Back')
    await e.tap('Tidy the holiday photos'); await e.until(`document.querySelector('.write textarea')`); await still(); await more(); await shot('two-folder-more'); await e.tap('Permission'); await still(); await shot('two-rights'); await e.tap('Close'); await still(); await e.tap('Back')
    await e.tap('Three heat pumps compared'); await says('Written by the AI of'); await e.run(`document.querySelector('.messages').scrollTop = 0`); await shot('two-begun-by'); await e.tap('Open that chat'); await says('It shortened what it reads here'); await shot('two-first'); await e.run(`document.querySelector('.messages').scrollTop = 0`); await shot('two-went')
    await more(); await e.tap('Turn into work'); await still(); await shot('two-to-work'); n = s.fingers.length; await e.tap('Without a folder'); await still(900); finger('sessions.update', n); await more(); await shot('two-turned'); await e.tap('Close'); await still(); await e.tap('Back')
    await e.tap('Offers for a heat pump'); await e.until(`document.querySelector('.ask .task')`, 'the question'); await still(); await shot('two-ask'); await e.run(`document.querySelector('.ask .task').scrollTop = 99999`); await shot('two-ask-end'); await e.tap('Back')
    const kept = (await s.core('sessions') as { title: string; kind: string; folder: string | null }[]).find((x) => x.title === 'Heating for the old house'); if (kept?.kind !== 'work' || kept.folder || !folder) throw new Error('It did not become work')
    console.log('fingers', s.fingers.map((f) => f.slice(0, 80))); half = 'none'
  }
  if (half === 'memory') {
    const still = (n = 400): Promise<void> => new Promise((r) => setTimeout(r, n)), says = (t: string): Promise<void> => e.until(`document.body.innerText.includes(${JSON.stringify(t)})`, `“${t}”`), known = (): Promise<{ id: number; text: string; state: string; away: boolean }[]> => s.core('known') as never, ok = (what: string, good: unknown): void => { console.log(good ? 'ok ' : 'BAD', what); if (!good) process.exitCode = 1 }
    const to = (t: string): Promise<unknown> => e.run(`[...document.querySelectorAll('.page h2, .page h3')].find((x) => x.textContent === ${JSON.stringify(t)}).scrollIntoView({ block: 'start' })`), line = (t: string, b: string): Promise<unknown> => e.run(`(async () => { const li = () => [...document.querySelectorAll('.known > li')].find((x) => x.innerText.includes(${JSON.stringify(t)})); if (!li()) { for (const b of document.querySelectorAll('.known-project > button[aria-expanded=false]')) b.click(); await new Promise((r) => setTimeout(r, 120)) } const it = () => [...li().querySelectorAll('button')].find((x) => x.textContent === ${JSON.stringify(b)} && !x.classList.contains('fact')); if (!it()) { li().querySelector('.fact')?.click(); await new Promise((r) => setTimeout(r, 120)) } it().click() })()`).then(() => still())
    await e.tap('Settings'); await still(); await e.run(`document.querySelector('.scroll.list').scrollTop = 9999`); await shot('mem-settings'); await e.tap('Memory'); await says('Write it down'); await still(); await shot('mem-empty')
    await s.core('facts'); await says('Waiting for your yes'); await still(); await shot('mem-full'); for (const t of ['Waiting for your yes', 'About you', 'About your projects', 'Forget everything']) { await to(t); await still(150); await shot(`mem-${t.replaceAll(' ', '-').toLowerCase()}`) }
    let n = s.fingers.length; await line('coffee', 'Change'); await e.type(' Never.'); await shot('mem-edit'); await e.tap('Save'); await still(); ok('changed without a finger', (await known()).some((f) => f.text.endsWith('after noon. Never.')) && s.fingers.length === n)
    await line('Lina', 'Forget'); await says('Forgotten.'); await shot('mem-forgotten'); await e.tap('Bring it back'); await still(); await e.tap('Add something yourself'); await still(); await e.type('The hedge is cut in February.'); await shot('mem-add'); await e.tap('Save'); await still(); ok('forgotten, back and added without a finger', (await known()).some((f) => f.text.includes('Lina')) && (await known()).some((f) => f.text.includes('hedge')) && s.fingers.length === n)
    await line('coffee', 'Change'); await e.run(`document.querySelector('.known-write .tick input').click()`); await e.tap('Save'); await still(700); ok('a finger for models elsewhere', s.fingers.length === n + 1 && (await known()).some((f) => f.text.includes('coffee') && f.away)); n = s.fingers.length
    await e.run(`document.querySelector('.page').scrollTop = 0`); await e.tap('Off'); await still(700); ok('a finger for the setting', s.fingers.length === n + 1); await shot('mem-off'); await e.tap('By itself'); await still(700)
    await e.tap('Back'); await still(); await e.tap('Chats'); await still(); await e.tap('A first hello'); await e.until(`document.querySelector('.known-fate')`, 'the line'); await still(); await shot('mem-chat-kept'); await e.tap('Back'); await still()
    await e.tap('Moving to Lyon'); await e.until(`document.querySelectorAll('.known-yes').length === 2`, 'two offers'); await still(); await shot('mem-chat-offered'); n = s.fingers.length; await e.run(`document.querySelector('.known-yes button').click()`); await still(); await e.tap('No'); await still(); await shot('mem-chat-answered'); ok('yes and no without a finger', (await known()).some((f) => f.text.includes('Lyon') && f.state === 'kept') && !(await known()).some((f) => /Minou|Strasbourg/.test(f.text)) && s.fingers.length === n)
    await e.tap('More'); await still(); await e.run(`document.querySelector('.filled').scrollIntoView({ block: 'end' })`); await shot('mem-ring'); await e.tap('Close'); await still(); await e.tap('Back')
    console.log('fingers', s.fingers.map((f) => f.slice(0, 80))); half = 'none'
  }
  if (half === 'after') {
    const still = (ms = 600): Promise<void> => new Promise((r) => setTimeout(r, ms)), ok = (what: string, good: boolean): void => { console.log(`${good ? 'ok ' : 'BAD'} ${what}`) }
    const page = (): Promise<string> => e.run<string>(`document.body.innerText`), sees = async (what: string, words: RegExp, ms = 15_000): Promise<void> => { const end = Date.now() + ms; while (!words.test(await page()) && Date.now() < end) await still(200); ok(what, words.test(await page())); await still() }
    const slides = join(tmpdir(), `app-after-${process.pid}.md`); writeFileSync(slides, '# New prices\n\nEverything costs five percent more from May.\n')
    await s.core('bots'); await s.core('meetingsetup', { slides }); await still(1_500); await s.core('later', { hours: 1 }); await still(2_500)
    await e.tap('Flint'); await sees('the bot asks what came out', /What came out of it\?/); await sees('the message box says where it gets noted', /This gets noted for “Talk about the spring offer”/); await shot('after-1-asks')
    await e.run(`document.querySelector('.write textarea').focus()`); await e.type('Out of the meeting: they want us to say how long delivery takes.'); await shot('after-2-typed'); await e.tap('Send'); await sees('the answer says in one line what it noted', /Noted for “Talk about the spring offer”/, 20_000); await shot('after-3-noted')
    const { id } = await s.core('moment', { name: 'check', state: 'missing' }) as { id: string }
    await e.tap('Back'); await still(); await e.tap('Opening hours of the shop'); await sees('the quiet check says what is missing', /The same hours on the page for holidays/); await e.run(`document.querySelector('.asked, .checks').scrollIntoView({ block: 'center' })`); await still(); await shot('after-4-missing')
    ok('a way to run the tests, and none to look for faults', await e.run(`/Run the tests|Build it/.test(document.body.innerText) && !/Look for faults/.test(document.body.innerText)`))
    await s.core('moment', { name: 'faults' }); await e.tap('Back'); await still(); await e.tap('Faults in the shop'); await sees('the look at the changes is there', /The total is wrong/); await e.run(`document.querySelector('.mend-here').scrollIntoView({ block: 'center' })`); await still(); await shot('after-5-mend')
    await e.run(`document.querySelector('.mend-here button').click()`); await still(); await shot('after-6-mend-pressed')
    console.log('chat', id); half = 'none'
  }
  // What is left of the screen above a keyboard: run it with 360x430. The field, Send and the end of the chat stay in reach.
  if (half === 'keyboard') {
    const still = (ms = 700): Promise<void> => new Promise((r) => setTimeout(r, ms))
    const reach = async (name: string): Promise<void> => {
      await still(); await shot(name)
      const bad = await e.run<string[]>(`(() => { const out = [], box = (s) => document.querySelector(s)?.getBoundingClientRect(), hit = (el, what) => { if (!el) return out.push('no ' + what); const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; if (r.top < 0 || r.bottom > innerHeight + 1) return out.push(what + ' is off the screen'); const at = document.elementFromPoint(x, y); if (at !== el && !el.contains(at)) out.push(what + ' lies under ' + (at?.className || at?.tagName)) }; hit(document.querySelector('.write textarea'), 'the field'); hit(document.querySelector('.write-row [type=submit], .write-row > button:last-child'), 'Send'); const list = box('.messages'), write = box('.write'); if (list.height < 44) out.push('only ' + Math.round(list.height) + ' high for the chat'); if (list.bottom > write.top + 1) out.push('the message box lies over the chat'); const w = document.querySelector('.write'); if (w.scrollHeight > w.clientHeight + 1) out.push('the message box scrolls, ' + (w.scrollHeight - w.clientHeight) + ' too high'); return out })()`)
      console.log(bad.length ? `BAD ${name}: ${bad.join('; ')}` : `ok  ${name}`)
    }
    const six = 'One line\nand a second\nand a third\nand a fourth\nand a fifth\nand the sixth'
    const write = async (): Promise<void> => { await e.run(`document.querySelector('.write textarea').focus()`); await e.type(six) }
    const file = async (kind: string): Promise<void> => { await e.tap('Add pictures and documents'); await still(); await e.tap(kind); await still(1_200) }
    await e.tap('Why does my bread not rise'); await e.until(`document.querySelector('.write textarea')`); await write(); await reach('keys-1-lines')
    await file('Files'); await file('Pictures'); await reach('keys-2-files')
    await e.tap('Back'); await still(); await e.tap('Make the notes shorter'); await e.until(`document.querySelector('.ask')`); await reach('keys-3-question'); await write(); await reach('keys-4-question-lines')
    await e.tap('Back'); await still()
    const slides = join(tmpdir(), `app-keys-${process.pid}.md`); writeFileSync(slides, '# New prices\n\nEverything costs five percent more from May.\n')
    await s.core('bots'); await s.core('meetingsetup', { slides }); await still(1_500); await s.core('later', { hours: 1 }); await still(2_500)
    await e.tap('Flint'); await e.until(`document.body.innerText.includes('This gets noted for')`); await reach('keys-5-noted'); await write(); await reach('keys-6-noted-lines')
    half = 'none'
  }
  if (half === 'memfull') {
    const still = (n = 500): Promise<void> => new Promise((r) => setTimeout(r, n))
    await s.core('memfull'); await e.tap('Settings'); await still(); await e.run(`document.querySelector('.scroll.list').scrollTop = 9999`); await e.tap('Memory'); await still(1_500); await shot('memfull-1')
    await e.run(`[...document.querySelectorAll('.fact')].find((b) => /WortWort/.test(b.textContent)).click()`); await still(); await shot('memfull-2-long-open')
    await e.run(`[...document.querySelectorAll('.known-project > button')].find((b) => /a-very-long/.test(b.textContent)).click()`); await still(); await e.run(`document.querySelector('.known-project > button[aria-expanded=true]').scrollIntoView()`); await still(); await shot('memfull-3-long-project')
    if (!(await e.run(`document.documentElement.scrollWidth <= window.innerWidth && [...document.querySelectorAll('.page *')].every((x) => x.getBoundingClientRect().right <= window.innerWidth + 1)`))) throw new Error('Something is wider than the screen')
    half = 'none'
  }
  if (half === 'groups') {
    const still = (n = 350): Promise<void> => new Promise((r) => setTimeout(r, n)), end = (): Promise<unknown> => e.run(`document.querySelector('.page').scrollTop = 99999`), back = async (): Promise<void> => { await e.tap('Back'); await still() }
    const open = async (n: string): Promise<void> => { await e.run(`[[...document.querySelectorAll('.page .row, .page .way')].find((r) => r.querySelector('h3, b')?.textContent === ${JSON.stringify(n)})].forEach((x) => (x.matches('.way') ? x : x.querySelector('button, a')).click())`); await still() }
    await s.core('group', { name: 'none' }); await s.core('groupChats'); await e.run(`location.reload()`); await still(800); await e.until(`document.querySelector('.list .item') && !document.querySelector('.away')`, 'the chats again'); await e.tap('Settings'); await e.tap('Cloud'); await e.until(`document.body.innerText.includes('A group of models')`, 'the page'); await end(); await shot('grp-none')
    await open('A group of models'); await e.until(`document.querySelector('.group-pick .switch')`, 'the models'); await shot('grp-new'); await end(); await shot('grp-new-end'); await back()
    for (const name of ['ready', 'resting', 'stuck', 'waiting']) { await s.core('group', { name }); await still(); await e.run(`document.querySelector('.page').scrollTop = 0`); await shot(`grp-cloud-${name}`); await open('Free'); await shot(`grp-${name}`); await end(); await shot(`grp-${name}-end`); await back() }
    await s.core('group', { name: 'resting' }); await still(); await open('Free'); const before = s.fingers.length
    await e.tap('Move down'); await still(); await e.run(`document.querySelector('.page').scrollTop = 0`); await shot('grp-changed')
    if (s.fingers.length !== before) throw new Error('A move alone asked for the finger')
    await e.tap('Save the changes'); await still(600); if (!s.fingers.at(-1)?.startsWith('groups.save')) throw new Error('Saving did not ask for the finger')
    if (await e.run(`!!document.querySelector('.group-save')`)) throw new Error('It still wants to be saved'); await e.tap('Add models'); await e.until(`document.querySelector('.group-pick .switch')`, 'the models'); await shot('grp-add'); await back(); await back()
    await open('Another one'); await e.run(`[...document.querySelectorAll('.add')].at(-1).querySelector('button').click()`); await still(); await e.run(`(() => { const x = document.querySelector('.connect select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(x, 'Cloudflare Workers AI'); x.dispatchEvent(new Event('change', { bubbles: true })) })()`); await end(); await shot('grp-server'); await back(); await open('Groq'); await shot('grp-connection'); await back()
    await e.tap('Back'); await e.tap('Chats'); await s.core('group', { name: 'waiting' }); await e.tap('Why leaves turn red'); await e.until(`document.body.innerText.includes('Maples')`, 'the answers'); await shot('grp-answers')
    await e.run(`document.querySelector('.mind').click()`); await still(); await e.tap('Free'); await still(); await shot('grp-models'); await e.tap('Close'); await still(); await e.tap('Back'); await e.tap('A plan for the garden'); await e.until(`document.querySelector('.held')`, 'the line'); await shot('grp-held')
    console.log('fingers', s.fingers)
  }
  if (half === 'improve') {
    const open = (n: string, word: string): Promise<unknown> => e.run(`[[...document.querySelectorAll('.page .row, .page .way')].find((r) => r.querySelector('h3, b')?.textContent === ${JSON.stringify(n)})].forEach((x) => (x.matches('.way') ? x : x.querySelector('button, a')).click())`).then(() => e.until(`document.querySelector('.page.below') && document.body.innerText.includes(${JSON.stringify(word)})`, word)), end = (): Promise<unknown> => e.run(`document.querySelector('.page').scrollTop = 9999`), back = async (): Promise<void> => { s.say('back'); await new Promise((r) => setTimeout(r, 350)) }
    await s.core('improve', { name: 'empty' }); await e.tap('Settings'); await shot('imp-settings'); await e.tap('Improve'); await e.until(`document.querySelectorAll('.page .row, .page .way').length > 2`, 'the page'); await shot('imp-empty')
    for (const name of ['running', 'failed', 'ready', 'plain']) { await s.core('improve', { name }); await new Promise((r) => setTimeout(r, 400)); await shot(`imp-${name}`) }
    await open('Profile', 'Quiet evenings'); await shot('imp-profiles'); await open('Quiet evenings', 'Not on your computer'); await shot('imp-one'); await open('Copy', 'Cancel'); await shot('imp-copy'); await open('Compare', 'With'); await e.until(`document.querySelector('.better-table, .better-same')`, 'the table'); await shot('imp-compare'); await back(); await back(); await back()
    await open('Measure', 'Last result'); await shot('imp-measure'); await end(); await shot('imp-measure-end'); await s.core('improve', { name: 'measuring' }); await e.run(`document.querySelector('.page').scrollTop = 0`); await new Promise((r) => setTimeout(r, 400)); await shot('imp-measuring'); await s.core('improve', { name: 'plain' }); await back()
    await open('Something better', 'Is there something new?'); await shot('imp-found'); await end(); await shot('imp-found-end'); await open('Look by itself', 'while the app is open'); await end(); await shot('imp-plan'); await e.tap('Cancel')
    for (const [n, f] of [['Engine b13760', 'engine'], ['Reading batch: 4,096 tokens', 'setting'], ['Smaller experts for graphics cards with 12 GB', 'idea']] as const) { await open(n, 'What can go wrong'); await shot(`imp-${f}`); await end(); await shot(`imp-${f}-end`); await back() }
    await back(); await e.until(`!document.querySelector('.page.below')`, 'the first page after back')
  }
  if (half === 'research') {
    await e.tap('New chat'); await e.tap('Chat'); await e.until(`document.querySelector('.mind')`, 'the model'); await e.run(`document.querySelector('.mind').click()`); await e.tap('Deep research'); await e.until(`document.querySelector('.write .sizes')`, 'the sizes'); await shot('res-start'); await e.tap('Back')
    for (const name of ['asks', 'plan', 'read', 'write', 'paused', 'failed', 'report']) {
      await e.tap(await s.core('research', { name }) as string); await e.until(`document.querySelector('.research')`); if (name === 'report') await e.run(`document.querySelector('.messages').scrollTop = 0`); await shot(`res-${name}`)
      if (name === 'report') { await e.run(`document.querySelector('.messages').scrollTop = 99999`); await shot('res-report-end') }
      await e.tap('Back')
    }
    // An empty chat in the list is called “New chat” too.
    await e.run(`document.querySelector('.icon-button[aria-label="New chat"]').click()`); await e.tap('Chat'); await e.until(`document.querySelector('.write textarea')`); await e.run(`document.querySelector('.write textarea').focus()`); await e.type(`Compare heat pumps. do ${JSON.stringify([[['start_research', { task: 'Compare heat pumps for a house from 1975 in Germany: price, support and running costs.', size: 'normal' }]], 'It begins now.'])}`)
    await e.tap('Send'); await e.until(`document.querySelector('.research-ask')`, 'the proposal'); await e.run(`document.activeElement.blur()`); await shot('res-ask')
  }
  if (half !== 'none' && half !== 'types' && half !== 'after' && half !== 'keyboard' && half !== 'memfull' && half !== 'memory' && half !== 'connect' && half !== 'groups' && half !== 'improve' && half !== 'talk' && half !== 'rest' && half !== 'plans' && half !== 'web' && half !== 'research') {
  await e.tap('New chat'); await shot('new'); await e.tap('Close')
  const hold = (title: string): Promise<unknown> => e.run(`[...document.querySelectorAll('.list .item')].find((x) => x.textContent.startsWith(${JSON.stringify(title)})).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))`)
  await hold('Why does my bread'); await e.until(`document.querySelector('.up')`); await shot('hold'); await e.tap('Labels'); await e.run(`document.querySelector('.up input').focus()`); await e.type('Kitchen'); await e.tap('Add'); await e.until(`document.querySelector('.up .item.on')`, 'the new label'); await shot('hold-labels'); await e.tap('Close'); await e.until(`!document.querySelector('.up')`, 'the sheet gone')
  await hold('Why does my bread'); await e.tap('Pin at the top'); await e.until(`document.querySelector('[aria-label="Pinned"]')`, 'the pinned chat'); await e.until(`!document.querySelector('.up')`, 'the sheet gone'); await hold('A name for the cat'); await e.tap('Archive'); await e.until(`document.querySelector('.away-line')`, 'the archive'); await e.run(`document.querySelector('.away-line').click()`); await shot('list-kept')
  await e.tap('Search'); await e.type('bread'); await e.until(`document.querySelectorAll('.list .item').length === 1`, 'one chat with that word'); await shot('search'); await e.run(`document.querySelector('.look-for input').select()`); await e.run(`document.execCommand('delete')`); await e.tap('Kitchen'); await e.until(`document.querySelectorAll('.list .item').length === 1`, 'the chat with that label'); await shot('search-label'); await e.tap('Close the search')
  await e.tap('A weekend in Strasbourg'); await shot('chat')
  await e.tap('Add pictures and documents'); await shot('add'); await e.tap('Files'); await e.until(`document.querySelector('.drafts li')`); await shot('draft')
  await e.run(`document.querySelector('.mind').click()`); await e.until(`document.querySelector('.pace')`); await shot('mind'); await e.tap('All combinations'); await e.until(`document.querySelector('.locks')`); await shot('board'); await e.tap('Close'); await e.tap('Close')
  await s.core('bots'); await e.tap('More'); await shot('more'); await e.until(`document.body.innerText.includes('Who speaks')`, 'the choice of the bot'); await e.tap('Who speaks'); await shot('who'); await e.run(`document.querySelector('.up [data-tile=flint], .up .tiles-row button:last-child').click()`); await e.until(`[...document.querySelectorAll('.up .item')].some((x) => x.textContent === 'Who speaksFlint')`, 'Flint speaks now'); await e.tap('Close'); await e.until(`document.querySelector('.letters .theirs')`, 'the chat as messages'); await shot('letters'); await e.tap('Back'); await e.until(`document.querySelector('.mates button')`, 'the bots above the chats'); await new Promise((r) => setTimeout(r, 500)); await shot('mates'); await e.run(`document.querySelectorAll('.mates button')[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))`); await e.until(`document.querySelector('.up .item')`, 'what a long press shows'); await new Promise((r) => setTimeout(r, 500)); await shot('mates-held'); await e.tap('Close'); await new Promise((r) => setTimeout(r, 500))
  await e.tap('Make the notes'); await e.until(`document.querySelector('.ask')`); await shot('question')
  await e.tap('More'); await e.tap('Permission'); await shot('permission'); await e.tap('Close'); await e.tap('Back')
  }
  if (half !== 'none' && half !== 'types' && half !== 'after' && half !== 'keyboard' && half !== 'memfull' && half !== 'memory' && half !== 'connect' && half !== 'groups' && half !== 'improve' && half !== 'talk' && half !== 'chats' && half !== 'plans' && half !== 'web' && half !== 'research') {
  await e.tap('Models'); await e.until(`document.querySelector('.ideas')`); await shot('models'); await s.core('shop'); await e.tap('The store'); await e.until(`document.querySelector('.shop-search')`); await shot('store'); await e.tap('Back')
  await e.tap('Computer'); await shot('computer'); await e.tap('What it can run'); await e.until(`document.querySelector('.page')`); await shot('machine'); await e.tap('Optimizations'); await e.until(`document.querySelector('.below')`); await shot('optimizations'); await e.tap('Back'); await e.run(`[[...document.querySelectorAll('.page .row, .page .way')].find((r) => r.textContent.startsWith('All combinations'))].forEach((x) => (x.matches('.way') ? x : x.querySelector('button, a')).click())`); await e.until(`document.querySelector('.locks')`); await shot('combinations'); await e.tap('Back'); await e.tap('Back')
  await e.tap('Terminal'); await e.until(`document.querySelector('.head-back')`); await shot('terminal'); await e.tap('Back')
  await e.tap('Settings'); await shot('settings'); await e.run(`document.querySelector('.look-for input').focus()`); await e.type('dark'); await e.until(`document.querySelectorAll('.list .item').length < 5`, 'only what fits'); await shot('settings-seek'); await e.tap('Empty the search'); await e.until(`document.querySelectorAll('.list .item').length > 10`, 'all of them again'); await e.tap('This phone'); await shot('phone'); await e.tap('Back')
  for (const [name, file] of [['General', 'general'], ['Voice', 'voice'], ['Permissions', 'permissions'], ['Cloud', 'cloud']] as const) { await e.tap(name); await e.until(`document.querySelector('.page')`); await shot(file); await e.tap('Back') }
  // What only the computer can do has to say so here.
  const row = (title: string): Promise<unknown> => e.run(`[[...document.querySelectorAll('.page .row, .page .way')].find((x) => x.textContent.startsWith(${JSON.stringify(title)}))].forEach((x) => (x.matches('.way') ? x : x.querySelector('button, a')).click())`)
  await e.tap('Permissions'); await e.until(`document.querySelector('.page')`); await row('What it can use'); await e.until(`document.body.innerText.includes('What it never touches')`, 'what it can use'); await shot('uses'); await row('Services'); await e.until(`document.body.innerText.includes('Your mail, your notes')`, 'the services'); await shot('uses-services'); await row('Notion'); await e.until(`document.body.innerText.includes('You can connect it only at the computer.')`, 'the words about the computer'); await shot('uses-service'); await e.run(`document.querySelector('.page.below button').click()`); await e.until(`document.body.innerText.includes('Your mail, your notes')`, 'the list again'); await e.tap('Back')
  await e.tap('Team'); await e.until(`document.querySelector('.team-person')`); await shot('team'); await e.run(`document.querySelector('.team-person').scrollIntoView()`); await shot('team-people'); await e.run(`[...document.querySelectorAll('.block')].at(-1).scrollIntoView()`); await shot('team-share'); await e.tap('Back')
  await e.tap('Chats'); await e.run(`document.querySelector('.bell .icon-button').click()`); await e.until(`document.querySelector('.news-all')`, 'what came'); await shot('news'); await e.tap('Back')
  await e.tap('Chats'); await s.core('away'); await e.until(`document.querySelector('.away')`); await shot('away')
  // And it answers again: without it every place but this phone is greyed out.
  await s.core('back'); await e.until(`!document.querySelector('.away')`, 'the computer again')
  }
  if (half !== 'none' && half !== 'types' && half !== 'after' && half !== 'keyboard' && half !== 'memfull' && half !== 'memory' && half !== 'connect' && half !== 'groups' && half !== 'improve' && half !== 'talk' && half !== 'chats' && half !== 'rest' && half !== 'web' && half !== 'research') {
  await e.tap('Chats'); await e.tap('Settings'); await e.tap('Bots'); await e.until(`document.querySelector('.page')`); await shot('plans-empty'); await e.tap('New bot'); await e.until(`document.querySelector('.plan-wish')`); await shot('plans-add'); await e.tap('Go on'); await e.until(`document.querySelector('[aria-label="How often"]')`, 'the form')
  await e.run(`document.querySelector('.plan-form textarea').focus()`); await e.type('Look up the news about storks since yesterday, and sum them up.'); await shot('plans-new')
  await e.run(`(()=>{const x=document.querySelector('[aria-label="How often"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(x,'weeks 1');x.dispatchEvent(new Event('change',{bubbles:true}));document.activeElement.blur()})()`); await shot('plans-weeks')
  await e.tap('More choices'); await e.run(`document.querySelector('.plan-more').scrollIntoView()`); await shot('plans-more'); await e.tap('Set it up'); await e.until(`document.querySelector('.bot-bar')`, 'the page of the new bot'); await shot('plans-one')
  await e.tap('Try it now'); await e.run(`[...document.querySelectorAll('[aria-label="Change it"]')].at(-1).click()`); await e.until(`document.querySelector('.page').textContent.includes('Done')`, 'a finished run'); await e.run(`document.querySelector('button.did').click()`); await e.until(`document.querySelector('.letters .theirs')`, 'its chat'); await shot('plans-chat'); await e.tap('Back')
  await e.tap('Settings'); await e.tap('Bots'); await e.until(`document.querySelector('.bot-card')`, 'the list again'); await shot('plans-list'); await e.tap('Back'); await e.tap('Chats')
  await e.tap('New chat'); await e.tap('Chat'); await e.until(`document.querySelector('.write textarea')`); await e.run(`document.querySelector('.write textarea').focus()`)
  await e.type(`Every weekday at 8 a text about birds. do ${JSON.stringify([[['set_schedule', { title: 'Birds in the morning', task: 'Write a short text about one bird that lives in Europe, a different one each time. At most eight lines, in plain words.', repeat: 'weeks', times: ['8am'], weekdays: ['weekdays'], work: 'small-jobs' }]], 'It is set up.'])}`)
  await e.tap('Send'); await e.until(`document.querySelector('.plan-ask')`, 'the card'); await e.run(`document.activeElement.blur()`); await shot('plans-ask'); await e.tap('Edit'); await shot('plans-ask-change'); await e.tap('Cancel'); await e.tap('Set it up'); await e.until(`!document.querySelector('.plan-ask')`, 'the card is gone'); await shot('plans-set')
  }
  if (half === 'talk') {
    const still = (ms = 500): Promise<void> => new Promise((r) => setTimeout(r, ms)), state = (t: string): Promise<void> => e.until(`document.querySelector('.talk-state')?.textContent === '${t}'`, t)
    await e.tap('New chat'); await e.tap('Chat'); await e.until(`document.querySelector('.write textarea')`); await still(); await shot('talk-chat')
    await e.tap('Talk')
    if (process.env.LOOK_TALK === 'missing') { await e.until(`document.querySelector('.talk-offer')`, 'the offer'); await still(); await shot('talk-offer') }
    else {
      await e.until(`document.querySelector('.talk')`, 'the talk'); await state('Listening'); await shot('talk-listening'); await state('Speaking'); await still(300); await shot('talk-speaking')
      await e.tap('Turn the microphone off'); await state('Your microphone is off'); await shot('talk-muted'); await e.tap('Turn the microphone on')
      await e.tap('Show the chat'); await e.until(`document.querySelector('.talk-line')`, 'the line'); await still(); await shot('talk-line'); await e.run(`document.querySelector('.talk-open').click()`); await e.until(`document.querySelector('.talk')`, 'the talk again')
      await e.tap('End'); await e.until(`!document.querySelector('.talk') && document.querySelector('.write')`, 'the chat again'); await still(); await shot('talk-after')
      await e.tap('Back'); await e.tap('Settings'); await e.tap('Voice'); await e.until(`document.querySelector('.page')`); await still(); await e.run(`[...document.querySelectorAll('h2,h3')].find((x) => x.textContent === 'Talk with it').scrollIntoView()`); await shot('talk-settings')
    }
  }
  console.log('fingers', s.fingers)
} catch (x) { process.exitCode = 1; console.log('stopped:', (x as Error).message); await e.shot(join(out, `${size}-stopped.png`)).catch(() => {}) } finally { for (const p of new Set(e.problems)) console.log('problem:', p.slice(0, 400)); await e.close(); await s.close(); rmSync(heard, { force: true }) }
process.exit()
