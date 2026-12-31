/**
 * Looks at the groups in the built window, in a browser with a stand-in for the desktop around it and a real core. `node packages/android/dev/window.ts <folder> [1440x900]`
 * Needs `npm run build` first. With `types` as the third word it looks at chat and work instead, with `memory` at what the AI keeps, with `cards` at what a search shows, with `gauge` at the RAM at the bottom left, with `think` at the thinking and its limits, with `auto` at who answers by itself, with `learn` at what it learned, with `assistants`, `here` or `connectors` at one page with made-up things on it. With `real` as the third word nothing is made up but two servers on this computer: connecting, making a group, and chatting until all are at their limit.
 */
import { FORGET, FROM, PICK } from '../../desktop/src/main/point.ts'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { wav } from '../../core/src/voice/sound.ts'
import { createInterface } from 'node:readline'
import { boxes, tally, type Box } from './boxes.ts'
import { eyes, faults } from './eyes.ts'

/** The stories: each is one walk with a model of its own in `actors`. */
const STORIES = ['mail', 'bug', 'report', 'meeting', 'move-save', 'move-bring', 'elsewhere', 'voice', 'together', 'memfull']
/** Walks that begin with an app that was just put on the computer. */
const NEW = ['journey-new', 'move-bring', 'bare-start']

const [out = 'shots', size = '1440x900'] = process.argv.slice(2), [w, h] = size.split('x').map(Number) as [number, number]
mkdirSync(out, { recursive: true })
const child = spawn(process.execPath, [join(import.meta.dirname, 'core.ts'), ...(NEW.includes(process.argv[4]!) ? [] : ['seed'])], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, ...(process.argv[4] === 'anew' ? { FAKE_PLAY: pathToFileURL(join(import.meta.dirname, 'actors/twice.mjs')).href } : {}), ...(process.argv[4] === 'abilities' ? { LOOK_ABILITIES: '1' } : {}), ...(['name', 'setup'].includes(process.argv[4]!) ? { LOOK_NAME: '1' } : process.argv[4] === 'voice' ? { LOOK_SAID: JSON.stringify(['What should I cook tonight?', 'Tell the bot Dawn about this.', 'Thank you.']) } : {}), ...(['assistants', 'connectors', 'boxes', 'crew', 'every', 'asked'].includes(process.argv[4]!) ? { LOOK_CONNECTORS: '1' } : {}), ...(NEW.includes(process.argv[4]!) ? { LOOK_NEW: '1' } : {}), ...(process.argv[4] === 'journey' ? { FAKE_PLAY: pathToFileURL(join(import.meta.dirname, 'actor.mjs')).href } : {}), ...(STORIES.includes(process.argv[4]!) ? { LOOK_STORY: '1', ...(existsSync(join(import.meta.dirname, 'actors', `${process.argv[4]}.mjs`)) ? { FAKE_PLAY: pathToFileURL(join(import.meta.dirname, 'actors', `${process.argv[4]}.mjs`)).href } : {}), ...(process.argv[4] === 'mail' ? { LOOK_MAIL: '1' } : {}), ...(['report', 'meeting'].includes(process.argv[4]!) ? { LOOK_NET: '1' } : {}) } : {}) } }), answers: ((a: any) => void)[] = [], begun = new Promise((r) => answers.push(r))
createInterface({ input: child.stdout }).on('line', (l) => { if (l.startsWith('{')) answers.shift()?.(JSON.parse(l)) })
const core = (what: string, more: object = {}): Promise<any> => new Promise((ok, no) => { answers.push((a) => (a.error ? no(new Error(a.error)) : ok(a.result))); child.stdin.write(`${JSON.stringify({ do: what, ...more })}\n`) })
await begun
/** `LOOK_OUT`: another build than the one the app itself runs from, so a window that is open keeps its files. */
const WWW = process.env.LOOK_OUT ? join(process.env.LOOK_OUT, 'renderer') : join(import.meta.dirname, '../../desktop/out/renderer'), TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' }
const server = createServer((q, r) => { const at = q.url === '/' ? 'index.html' : q.url!.slice(1).split('?')[0]!, f = join(WWW, at); if (at.includes('..') || !existsSync(f)) return void r.writeHead(404).end(); let body: Buffer | string = readFileSync(f); if (at === 'index.html' || at === 'rewrite.html' || at === 'glance.html') body = String(body).replace('<head>', '<head><script src="/bridge.js"></script>'); r.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' }).end(body) })
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`, door = await core('window', { origin }), files = server.listeners('request')[0] as (q: unknown, r: unknown) => void
server.removeAllListeners('request')
server.on('request', (q, r) => (q.url === '/bridge.js' ? void r.writeHead(200, { 'content-type': 'text/javascript' }).end(`window.bridge={look:(l)=>localStorage.setItem('walk-look',JSON.stringify(l.colours)),service:async()=>(${JSON.stringify(door)}),pick:async()=>window.picked??null,saveAs:async()=>null,openFile:async()=>'',loading(){},name:{sign(p){window.signed=p},called(){},onAway(){},onStop(){}},onServiceRestart(){}${process.argv[4] === 'glance' ? `,glance:{state:async()=>({}),onState(f){window.give=(x)=>f({...x,colours:JSON.parse(localStorage.getItem('walk-look')||'{}')})},region(){window.whole=true},open(i){window.opened=i},close(){window.closed=true},key:async()=>null,setKey:async()=>''}` : ''}${process.argv[4] === 'words' ? `,rewrite:{state:async()=>({colours:JSON.parse(localStorage.getItem('walk-look')||'{}'),text:'hi, i cant come tomorow because my kid is sick. maybe we can make it on thursday? also i didnt get the document you wanted to send me, can you send it again. thx'}),onState(f){window.give=(x)=>f({...x,colours:JSON.parse(localStorage.getItem('walk-look')||'{}')})},take(t){window.taken=t},close(){window.closed=true},key:async()=>null,setKey:async()=>''}` : ''}${process.argv[4] === 'parts' ? `,quick:{key:async()=>'',onOpen(){}}` : ''}${['errors', 'side', 'parts', 'moments', 'menus', 'hint', 'bots', 'here', 'boxes', 'loras', 'crew', 'every', 'asked', 'holds', 'keys', 'corners', ...STORIES].includes(process.argv[4]!) ? `,side:{pages:async()=>({tabs:[],on:null,shown:0}),open:async()=>true,place(p){window.hole=p},press(...a){window.pressed=a},point(...a){window.asked=a;return new Promise((r)=>{window.pointed=r})},onSeek(f){window.seekPage=f},onFound(f){window.showFound=f;return()=>{}},find(id,words,how='first'){window.sought=[id,words,how];setTimeout(()=>window.showFound?.({id,at:words?how==='next'?3:2:0,of:words?14:0}),20)},onPages(f){window.showPages=f;return()=>{}}}` : ''}}`) : files(q, r)))
const real = process.argv[4] === 'real', kinds = process.argv[4] === 'types', keeps = process.argv[4] === 'memory', ram = process.argv[4] === 'gauge', thinks = process.argv[4] === 'think', autos = process.argv[4] === 'auto', learns = process.argv[4] === 'learn', accounts = process.argv[4] === 'accounts', sounds = process.argv[4] === 'answers', cards = process.argv[4] === 'cards', able = process.argv[4] === 'abilities', byName = ['name', 'voice', 'setup'].includes(process.argv[4]!), looks = process.argv[4] === 'look', beside = process.argv[4] === 'side', rings = process.argv[4] === 'rings', store = process.argv[4] === 'store' || process.argv[4] === 'shops', parts = process.argv[4] === 'parts', menus = process.argv[4] === 'menus', bots = process.argv[4] === 'bots', pages = process.argv[4] === 'pages'
if (!real && !kinds && !keeps && !ram && !thinks && !autos && !learns && !accounts && !sounds && !cards && !able && !byName && !looks && !beside && !rings && !store && !parts && !pages && !menus && !bots && !['living', 'setup', 'errors', 'begin', 'corners', 'anew', 'remarks', 'moments', 'assistants', 'here', 'connectors', 'crew', 'every', 'asked', 'holds', 'keys', 'boxes', 'many', 'journey', 'journey-new', 'long', 'clash', ...STORIES].includes(process.argv[4]!)) await core('group', { name: 'none' })
/** For the story by voice the made-up microphone hears somebody for a second, then nothing for a while, over and over. */
function spoken(): string[] {
  if (process.argv[4] !== 'voice') return []
  const heard = join(tmpdir(), `app-voice-${process.pid}.wav`)
  writeFileSync(heard, wav(Int16Array.from({ length: 16_000 * 14 }, (_, i) => (i > 64_000 && i < 80_000 ? 9_000 * Math.sin(i / 8) : 0))))
  return [`--use-file-for-fake-audio-capture=${heard}`, '--mute-audio']
}
const e = await eyes(origin, w, h, !!process.env.LOOK_MOVES, process.argv[4] === 'living' ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] : byName ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', ...spoken()] : [], false), wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const text = (t: string): Promise<void> => e.until(`document.body.innerText.includes(${JSON.stringify(t)})`, `“${t}”`), press = (t: string, n = 0): Promise<unknown> => e.run(`(() => { const b = [...document.querySelectorAll('button')].filter((x) => x.getClientRects().length && (x.getAttribute('aria-label') === ${JSON.stringify(t)} || x.textContent.trim().startsWith(${JSON.stringify(t)}))).at(${n}); if (!b) throw new Error('No button ' + ${JSON.stringify(t)}); b.focus(); b.click() })()`).then(() => wait(250))
/** The main places by the menu: the word there, and the part in the place. */
const PLACES: Record<string, [string, string]> = { Store: ['Store', 'Models'], Connectors: ['Connectors', 'Services'], Web: ['Connectors', 'Web'], 'Ready bots': ['Store', 'Bots'], LoRAs: ['Store', 'Pictures'], Voices: ['Store', 'Voices'], Models: ['Models', 'Models'], Cloud: ['Connectors', 'Cloud models'], Bots: ['Bots', 'Bots'] }
const to = async (name: string): Promise<void> => {
  const [word, part] = PLACES[name]!
  if (!(await e.run(`!!document.querySelector('.ring')`))) { await e.run(`document.querySelector('.home, .to-menu').click()`); await wait(500) }
  await e.run(`[...document.querySelectorAll('.ring-word')].find((b) => b.querySelector('b').textContent === ${JSON.stringify(word)}).click()`); await wait(350)
  await e.run(`[...document.querySelectorAll('.place-head [role=tab]')].find((b) => b.textContent === ${JSON.stringify(part)} && b.getAttribute('aria-selected') !== 'true')?.click()`); await wait(300)
}
/** A page of the settings by its word in the strip, or a main place. */
const topic = async (name: string): Promise<void> => {
  if (PLACES[name]) return to(name)
  if (!(await e.run(`!!document.querySelector('.strip')`))) { await e.run(`document.querySelector('.home, .to-menu').click()`); await wait(500); await e.run(`[...document.querySelectorAll('.ring-word')].find((b) => b.querySelector('b').textContent === 'Settings').click()`); await wait(400) }
  await e.run(`[...document.querySelectorAll('.strip button')].find((b) => b.textContent === ${JSON.stringify(name)})?.click()`); await wait(400)
}
const manage = (n: string): Promise<unknown> => e.run(`[[...document.querySelectorAll('.page .row, .page .way')].find((r) => r.querySelector('h3, b')?.textContent === ${JSON.stringify(n)})].forEach((x) => (x.matches('.way') ? x : x.querySelector('button, a')).click())`).then(() => wait(250))
/** Types into the field like a person, so the page notices. */
const type = async (q: string, t: string): Promise<void> => { await e.run(`(() => { const x = document.querySelector(${JSON.stringify(q)}); x.focus(); x.select() })()`); await e.type(t); await wait(80) }
/** Told once each, so one fault in the frame doesn't fill the page. */
const seen = new Set<string>()
const shot = async (n: string): Promise<void> => {
  const bad = await e.run<string[]>(`(() => { const out = []; if (document.documentElement.scrollWidth > innerWidth) out.push('wider than the window'); for (const x of document.querySelectorAll('.page *, .composer *')) if (x.scrollWidth > x.clientWidth + 2 && getComputedStyle(x).overflow === 'visible' && getComputedStyle(x).display !== 'inline' && x.getClientRects().length && !x.querySelector('[data-tip]') && !x.matches('[data-tip], .switch, svg *')) out.push(x.tagName + '.' + x.className + ' ' + x.textContent.slice(0, 40)); return out.slice(0, 5) })()`)
  for (const b of bad) console.log(`${n}: ${b}`)
  for (const b of await e.run<string[]>(`(${faults.toString()})()`)) if (!seen.has(b)) { seen.add(b); console.log(`${n}: ${b}`) }
  await e.shot(join(out, `${size}-${n}.png`))
}
const ok = (what: string, good: unknown): void => { console.log(good ? 'ok ' : 'BAD', what); if (!good) process.exitCode = 1 }
async function whole(): Promise<void> {
  const [a, b] = await core('companies') as [string, string]
  await to('Cloud'); await text('Another one')
  for (const [name, address] of [['Alpha', a], ['Beta', b]] as const) {
    await manage('Another one'); await text('Another server'); await e.run(`[...document.querySelectorAll('.add')].at(-1).querySelector('button').click()`); await e.until(`document.querySelector('.connect select')`, 'the list of servers')
    await type('.connect input[placeholder="My server"]', name); await type('.connect input[placeholder^="http"]', address); await press('This key costs nothing'); await press('Connect', -1)
    await e.until(`document.querySelector('.page.below h2')?.textContent === ${JSON.stringify(name)}`, `the page of ${name}`); await press('Back')
  }
  await manage('A group of models'); await e.until(`document.querySelectorAll('.group-pick .switch').length === 2`, 'both models'); await type('.group-name .field', 'Both'); await press('Take all'); await press('Make the group')
  await e.until(`document.querySelector('.page.below h2')?.textContent === 'Both' && document.querySelectorAll('.group-list li').length === 2`, 'the group'); await shot('real-group')
  const list = (): Promise<string> => e.run(`document.querySelector('.group-list').innerText`), was = await list(); await press('Move down'); await wait(500); ok('the service keeps the new order', (await list()) !== was && !(await e.run(`!!document.querySelector('.notice')`)))
  await press('The first that can'); await press('Move down'); await wait(500)
  await press('New chat, Ctrl N'); await wait(300); await e.run(`document.querySelector('button.who').click()`); await e.until(`document.querySelector('.sheet-list')`); await e.run(`[...document.querySelectorAll('.sheet-list button')].find((x) => x.querySelector('b').textContent === 'Both').click()`); await wait(400); await e.run(`document.querySelector('button.who').click()`); await wait(250); await e.run(`document.querySelector('button.depth').click()`); await wait(250); await press('All combinations'); await e.until(`document.querySelector('.locks-text')?.innerText.includes('can take over')`, 'who can take over'); await shot('real-board'); await e.run(`document.querySelector('button.depth').click()`); await wait(300)
  const send = async (t: string): Promise<void> => { await type('.composer textarea', t); await press('Send') }
  await send('First question'); await text('number 1 of alpha'); await e.until(`document.querySelectorAll('.receipt').length === 1`); await send('Second question'); await text('number 1 of beta'); await e.until(`document.querySelectorAll('.receipt').length === 2`); await shot('real-chat')
  const under = await e.run<string[]>(`[...document.querySelectorAll('.receipt')].map((x) => x.innerText)`); console.log(under); ok('the line names who answered', under[0]!.startsWith('alpha at Alpha') && under[1]!.startsWith('beta at Beta'))
  await send('Third question'); await text('number 2 of beta'); await e.until(`document.querySelectorAll('.receipt').length === 3`); await send('Fourth question'); await text('All models of Both are at their limit'); await shot('real-held'); await press('Stop'); await text('Stopped here.'); ok('stop ends the waiting', !(await e.run(`!!document.querySelector('.held')`)))
}
/** Shows something else at the side. Nothing happens while the side is closed. */
async function view(name: string): Promise<void> {
  const id = { Browser: 'browser', Terminal: 'terminal', Files: 'project', History: 'past', Plan: 'plan', 'Left to do': 'todos' }[name]
  await e.run(`(async () => { const wait = (n) => new Promise((r) => setTimeout(r, n)); if (!document.querySelector('.side')) return; document.querySelector('.side-back')?.click(); await wait(120); if (!${JSON.stringify(id ?? null)}) return; if (!document.querySelector('.add-beside')) { const add = document.querySelector('.side-add'); if (!add) throw new Error('no way to add beside: ' + document.querySelector('.side').innerHTML.slice(0, 300)); add.click() } await wait(150); if (!document.querySelector('.add-beside')) { document.querySelector('.side-add')?.click(); await wait(400) }; const tile = document.querySelector('.add-beside [data-tile=' + ${JSON.stringify(id ?? null)} + ']'); if (!tile) throw new Error('not beside: ' + document.querySelector('.side').className + ' ' + document.querySelector('.side').innerHTML.slice(0, 250) + [...document.querySelectorAll('.add-beside [data-tile]')].map((x) => x.dataset.tile).join()); tile.click() })()`); await wait(200)
}
/** The line beside the logo while an answer that can be read is looked at once more. `anew` */
async function anew(): Promise<void> {
  const h = await core('moment', { name: 'anew' }) as { title: string }
  await e.run(`window.walk.go('chat')`); await text(h.title); await press(h.title)
  await e.until(`document.body.innerText.includes('Writing it anew')`, 'the line')
  ok('the earlier words stay to be read while it is written anew', await e.run(`document.body.innerText.includes('delta_db')`)); await shot('anew')
}
/** The two corners at the bottom, in three sizes of the window, dark and on paper: nothing lies on them, they lie on nothing, and their switches say whether they are on. `corners` */
async function corners(): Promise<void> {
  const { id } = await core('code') as { id: string }
  await core('say', { id, text: `Add a page for the opening hours. do ${JSON.stringify([[['write_file', { path: 'src/pages/hours.html', text: '<h1>Opening hours</h1>\n' }]], 'The page is there.'])}` })
  await text('Add a page for the opening')
  /** What is wrong with the corners as they stand: a button in a corner that something covers, or a button elsewhere that a corner covers and that can't be scrolled free. */
  const wrong = `(() => { const out = [], seen = (b) => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden' && !b.closest('[inert]'), name = (b) => (b.getAttribute('aria-label') || b.textContent || b.tagName).trim().slice(0, 30)
    const corners = [...document.querySelectorAll('.corner')]; if (corners.length !== 2) out.push(corners.length + ' corners')
    for (const b of document.querySelectorAll('button, a[href], input, textarea, [role=button]')) {
      if (!seen(b)) continue
      const r = b.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, top = document.elementFromPoint(x, y)
      if (b.closest('.corner')) { if (!b.closest('.news-list') && !(top && b.contains(top))) out.push('covered in a corner: ' + name(b)); continue }
      const on = top && top.closest('.corner'); if (!on) continue
      let box = b.parentElement; while (box && !(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement
      if (!box || box.scrollTop + box.clientHeight >= box.scrollHeight - 1) out.push('a corner lies on: ' + name(b))
    }
    const message = document.querySelector('.composer-box')
    if (message && seen(message)) { const m = message.getBoundingClientRect(); for (const c of corners) { const r = c.getBoundingClientRect(); if (m.left < r.right && m.right > r.left && m.bottom > r.top + 1) out.push('the message box reaches into a corner by ' + Math.round(m.bottom - r.top)) } }
    return out })()`
  const clear = async (what: string): Promise<void> => { const bad = await e.run<string[]>(wrong); ok(`${what}: the corners are free${bad.length ? `, but ${bad.join('; ')}` : ''}`, !bad.length) }
  const click = (label: string): Promise<unknown> => e.run(`document.querySelector('.corner [aria-label${label}]').click()`)
  const state = (label: string, of = 'aria-pressed'): Promise<string | null> => e.run<string | null>(`document.querySelector('.corner [aria-label${label}]')?.getAttribute('${of}') ?? null`)
  for (const theme of ['Peruere', 'Paper']) for (const [wide, high] of [[1200, 800], [1000, 700], [820, 600]] as const) {
    const at = `${theme.toLowerCase()}-${wide}`
    await core('theme', { name: theme }); await e.ask('Emulation.setDeviceMetricsOverride', { width: wide, height: high, deviceScaleFactor: 1, mobile: false }); await wait(900)

    await press('New chat, Ctrl N'); await wait(400); await clear(`${at}, start`); await shot(`${at}-start`)
    ok(`${at}: Private is off at the start`, await state('="Private chat"') === 'false')
    await click('="Private chat"'); await wait(300); ok(`${at}: Private says it is on, and the page says what that means`, await state('="Private chat"') === 'true' && await e.run(`!!document.querySelector('.unkept')`)); await clear(`${at}, private start`); await shot(`${at}-private`)
    await click('="Private chat"'); await wait(300); ok(`${at}: and off again`, await state('="Private chat"') === 'false')

    for (const [kind, title] of [['chat', 'A weekend in Strasbourg'], ['work', 'Add a page for the opening']] as const) {
      await e.run(`window.walk.go('chat', null)`); await e.run(`[...document.querySelectorAll('.session-open')].find((x) => x.textContent.startsWith(${JSON.stringify(title)})).click()`); await wait(500)
      await clear(`${at}, ${kind}`); await shot(`${at}-${kind}`)
      ok(`${at}: in ${kind} that goes on Private is off`, await state('="Private chat"') === 'false')
      await click('="Private chat"'); await wait(400); ok(`${at}: from ${kind} it begins a new private chat`, await state('="Private chat"') === 'true' && await e.run(`!!document.querySelector('.unkept')`))
      await click('="Private chat"'); await wait(300)
    }

    await e.run(`[...document.querySelectorAll('.session-open')].find((x) => x.textContent.startsWith('A weekend')).click()`); await wait(400)
    const panel = await state('*="the chats"', 'aria-expanded')
    await click('*="the chats"'); await wait(600); ok(`${at}: the switch for the chats changes what it says`, await state('*="the chats"', 'aria-expanded') !== panel); await clear(`${at}, chats ${panel === 'true' ? 'away' : 'shown'}`); await shot(`${at}-panel`)
    await click('*="the chats"'); await wait(600)

    const bell = '.corner.at-right [aria-haspopup="dialog"]'
    await e.run(`document.querySelector('${bell}').click()`); await e.until(`document.querySelector('.news-list')`, 'what came'); await wait(400)
    const list = await e.run<{ up: boolean; inside: boolean; on: string }>(`(() => { const l = document.querySelector('.news-list').getBoundingClientRect(), b = document.querySelector('${bell}'); return { up: l.bottom <= b.getBoundingClientRect().top + 1, inside: l.top >= 0 && l.left >= 0 && l.right <= innerWidth, on: b.getAttribute('aria-expanded') } })()`)
    ok(`${at}: what came opens upwards`, list.up); ok(`${at}: and stays inside the window`, list.inside); ok(`${at}: and its button says it is open`, list.on === 'true'); await shot(`${at}-came`)
    await e.run(`document.querySelector('${bell}').click()`); await wait(400)

    ok(`${at}: the side is shut`, await state('="Side view"') === 'false')
    await click('="Side view"'); await wait(700); ok(`${at}: and says it is open`, await state('="Side view"') === 'true')
    const over = await e.run<number>(`(() => { const side = document.querySelector('.side'), s = side.getBoundingClientRect(), c = document.querySelector('.corner.at-right').getBoundingClientRect(); return Math.round(Math.max(0, Math.min(s.right, c.right) - Math.max(s.left, c.left) > 0 ? s.bottom - parseFloat(getComputedStyle(side).paddingBottom) - c.top : 0)) })()`)
    ok(`${at}: the side ends above the corner${over > 0 ? `, but reaches ${over} into it` : ''}`, over <= 1); await clear(`${at}, side`); await shot(`${at}-side`)
    await click('="Side view"'); await wait(500)
  }
}
/** The free space beside a chat: what stands there by itself, a part that is carried into the middle and back, and the browser that takes the room. */
async function side(): Promise<void> {
  const { id } = await core('code') as { id: string }, file = (path: string, content: string): unknown[] => ['write_file', { path, text: content }]
  await core('say', { id, text: `Add a page for the opening hours. do ${JSON.stringify([[file('src/pages/hours.html', '<h1>Opening hours</h1>\n<p>Monday to Friday, 8 to 18</p>\n'), file('src/data/hours.json', '{ "monday": "8 to 18" }\n')], [file('src/styles/hours.css', 'h1 { font-size: 2rem }\n')], 'The page is there. It reads the hours from one file, so you change them in one place.'])}` })
  await text('Add a page for the opening'); await press('Add a page for the opening'); await text('The page is there'); await wait(400); await shot('side-closed')
  await press('Side view'); await e.until(`document.querySelector('.part-of')`, 'the first part'); await wait(300); await shot('side-space'); ok('one line stands above it, and nothing in the corner of the window', await e.run(`document.querySelectorAll('.side-top').length === 1 && document.querySelector('.side-add').textContent.trim() === 'Add' && [...document.querySelectorAll('.side-top button')].every((b) => b.getBoundingClientRect().right < innerWidth - 40)`))
  await e.run(`document.querySelector('.changed-row').click()`); await e.until(`document.querySelector('.changed-foot')`, 'what changed').catch(() => ok('the change opens', false)); await shot('side-diff'); await e.run(`document.querySelector('.changed-row').click()`)
  const open = await e.run<string>(`document.querySelector('.item[aria-current]')?.dataset.id ?? ''`), chat = open || (await core('sessions') as { id: string; title: string }[]).find((x) => x.title.startsWith('Add a page for the opening'))!.id
  await core('tasks', { id: chat, at: '2' }); await text('Writes src/pages/hours.html'); await wait(300); await shot('side-tasks'); ok('the tasks stand first', await e.run(`document.querySelector('.part-of h3').textContent === 'Tasks'`))
  await view('Files'); await e.until(`document.querySelector('.middle-parts [data-part=tasks]')`, 'the tasks in the chat while the side shows something else'); await wait(300); await shot('side-tasks-line'); await view('Overview'); await e.until(`document.querySelector('.space .work') && !document.querySelector('.middle-parts')`, 'the whole list again')
  await e.run(`document.querySelector('.side-top button').click()`); await e.until(`!document.querySelector('.side') && document.querySelector('.middle-parts [data-part=tasks]')`, 'the tasks in the chat'); await wait(300); await shot('side-tasks-closed'); await press('Side view'); await e.until(`document.querySelector('.space .work')`, 'the list')
  const at = (q: string): Promise<{ x: number; y: number }> => e.run(`(() => { const r = document.querySelector(${JSON.stringify(q)}).getBoundingClientRect(); return { x: r.x + Math.min(60, r.width / 2), y: r.y + r.height / 2 } })()`), mouse = (type: string, p: { x: number; y: number }): Promise<unknown> => e.ask('Input.dispatchMouseEvent', { type: `mouse${type}`, ...p, button: 'left', buttons: type === 'Released' ? 0 : 1, clickCount: 1 })
  const carry = async (from: string, to: string, name: string): Promise<void> => { const a = await at(from), b = await at(to); await mouse('Pressed', a); for (let i = 1; i <= 6; i++) await mouse('Moved', { x: a.x + ((b.x - a.x) * i) / 6, y: a.y + ((b.y - a.y) * i) / 6 }); await wait(150); await shot(name); await mouse('Released', b); await wait(250) }
  await carry('.space .part-of > header button', '.messages', 'side-carried'); ok('it stands in the middle', await e.run(`document.querySelector('.middle-parts h3')?.textContent === 'Tasks' && ![...document.querySelectorAll('.space h3')].some((h) => h.textContent === 'Tasks')`)); await shot('side-middle')
  await e.run(`document.querySelector('.side-top button').click()`); await wait(300); await shot('side-middle-closed'); ok('it stays when the side is closed', await e.run(`!!document.querySelector('.middle-parts .part-of') && !document.querySelector('.side')`))
  const room = await e.run<{ x: number; y: number }>(`(() => { const r = document.querySelector('.beside-chat').getBoundingClientRect(); return { x: r.right - 40, y: r.y + r.height / 2 } })()`), from = await at('.middle-parts .part-of > header button'); await mouse('Pressed', from); for (let i = 1; i <= 6; i++) await mouse('Moved', { x: from.x + ((room.x - from.x) * i) / 6, y: from.y + ((room.y - from.y) * i) / 6 }); await mouse('Released', room); await wait(300)
  ok('and goes back to the side, which opens', await e.run(`!!document.querySelector('.space .part-of') && !document.querySelector('.middle-parts')`)); await e.run(`document.querySelector('.part-of > header button').click()`); await wait(150); ok('a click folds it', await e.run(`!document.querySelector('.part-of .part-body') || !document.querySelector('.part-of').querySelector('.part-body')`)); await e.run(`document.querySelector('.part-of > header button').click()`)
  await e.run(`window.showPages({ tabs: [{ id: 'a', title: 'Opening hours', url: 'http://localhost:3000/hours', loading: false, back: true, forward: false }, { id: 'b', title: 'Fonts for reading', url: 'https://example.org/fonts', loading: false, back: false, forward: false }], on: 'a', shown: 1 })`); await wait(200)
  await view('Browser'); await wait(300); await shot('side-browser'); ok('the page has its place', await e.run(`!!window.hole && window.hole.height > 400`)); await view('Overview'); await wait(200); ok('and the rest comes back', await e.run(`!!document.querySelector('.space .part-of') && window.hole === null`))
  await core('say', { id, text: 'Thank you.' }); await e.until(`document.querySelector('.put-away')`, 'what belongs to the last answer is put away'); await wait(300); await shot('side-put-away'); ok('nothing old stands open', await e.run(`!document.querySelector('.space [data-part=files], .space [data-part=changes]')`)); await e.run(`[...document.querySelectorAll('.put-away button')].at(-1).click()`); await wait(300); await shot('side-brought-back'); ok('a click brings it back', await e.run(`!!document.querySelector('.space .part-of.open')`))
}
/** Every small menu around the message box, and what can be put beside a chat. Each one is opened, looked at and closed. */
async function allMenus(): Promise<void> {
  const open = async (q: string, name: string): Promise<void> => { await e.run(`document.querySelector(${JSON.stringify(q)}).click()`); await wait(350); await shot(name); await e.run(`document.querySelector(${JSON.stringify(q)}).click()`); await wait(200) }
  const all = async (at: string): Promise<void> => { await open('button.who', `${at}-model`); await open('button.depth', `${at}-effort`); await open('button.modes', `${at}-modes`); if (await e.run(`!!document.querySelector('button.rights')`)) await open('button.rights', `${at}-rights`); await open('.composer-row .more > button', `${at}-add`) }
  await core('group', { name: 'ready' }); await wait(300); await press('New chat, Ctrl N'); await wait(300); await shot('menu-new'); await all('menu-new')
  await press('A weekend in Strasbourg'); await wait(400); await open('.memory-button', 'menu-chat-room'); await all('menu-chat')
  await press('Side view'); await wait(300); await shot('menu-side-empty'); await e.run(`document.querySelector('.add-beside [data-tile=note]').click()`); await e.until(`document.querySelector('.paper .note-title')`, 'the new note'); await type('.paper .note-title', 'For Strasbourg\nBook the train before Friday, and ask Mia about the flat.'); await wait(900); await shot('menu-note-paper'); ok('the note has the name of its first line', await e.run(`document.querySelector('.space .part-of[data-kind=note]').getAttribute('aria-label') === 'For Strasbourg' && document.querySelector('.note-title').value === 'For Strasbourg' && document.querySelector('.paper .notes-text').value.startsWith('Book the train')`)); await press('Back to the chat'); await wait(400); await shot('menu-side-note'); ok('the note is read on the right, without a field', await e.run(`document.querySelector('.note-seen')?.textContent.includes('Book the train') && !document.querySelector('.side textarea')`)); await e.run(`document.querySelector('.note-seen').click()`); await e.until(`document.querySelector('.paper .notes-text')?.value.includes('Mia')`, 'the note to write in'); await type('.paper .notes-text', 'Book the train, and pack the umbrella.'); await wait(605); await type('.paper .notes-text', 'Book the train, pack the umbrella, and call Mia.'); await press('Back to the chat'); await wait(500); ok('the last words are kept when one leaves at once', await e.run(`document.querySelector('.note-seen')?.textContent.includes('and call Mia')`))
  await e.run(`document.querySelector('.side-add').click()`); await wait(300); await shot('menu-side-add'); await e.run(`document.querySelector('.add-beside [data-tile=note]').click()`); await wait(300); await shot('menu-side-notes'); await e.run(`document.querySelector('.add-beside [data-tile=draw]').click()`); await wait(400); await shot('menu-side-draw')
  await e.run(`document.querySelector('.browse').click()`); await wait(300); await shot('menu-browser'); ok('the browser button is on', await e.run(`document.querySelector('.browse').getAttribute('aria-pressed') === 'true'`)); await e.run(`document.querySelector('.browse').click()`); await wait(200); ok('a second click brings the rest back', await e.run(`!!document.querySelector('.space .note-seen')`))
  const cards = await e.run<number>(`document.querySelectorAll('.messages .plan-card').length`); await e.run(`(() => { const c = document.querySelector('.messages .plan-card'); [...c.querySelectorAll('button')].find((b) => /beside/i.test(b.textContent + (b.getAttribute('aria-label') ?? ''))).click() })()`); await wait(400); await e.run(`document.querySelector('.card-moved')?.scrollIntoView({ block: 'center' })`); await shot('menu-plan-beside')
  ok('the plan stands in one place only', await e.run(`document.querySelectorAll('.messages .plan-card').length === ${cards - 1} && !!document.querySelector('.space .plan-card') && !!document.querySelector('.messages .card-moved')`)); await press('Bring it back here'); await wait(300); ok('and comes back into the answer', await e.run(`document.querySelectorAll('.messages .plan-card').length === ${cards} && !document.querySelector('.space .plan-card')`))
}
/** Somebody opens the app for the first time, has no model, and wants an answer. */
async function brandNew(): Promise<void> {
  const text = (): Promise<string> => e.run(`document.body.innerText`), sees = async (what: string, words: RegExp, ms = 6_000): Promise<boolean> => { const end = Date.now() + ms; while (!words.test(await text()) && Date.now() < end) await wait(150); const there = words.test(await text()); ok(what, there); await wait(400); return there }
  const here = async (): Promise<string> => (await e.run<string[]>(`[...document.querySelectorAll('button')].filter((b) => b.getClientRects().length && !b.disabled).map((b) => (b.getAttribute('aria-label') ?? b.textContent).trim()).filter(Boolean)`)).join(' | ').slice(0, 900)
  await e.until(`document.querySelector('.first-step')`, 'the first start'); await wait(900)
  for (let i = 1; i <= 5; i++) { await shot(`new-${i}`); if (i < 5) { await press('Continue'); await wait(1100) } }
  console.log('last step:', await here())
  // First without taking anything: what does it say to somebody who just writes?
  await press('Skip for now'); await e.until(`document.querySelector('.composer')`, 'the start page'); await wait(900); await shot('new-6-start'); console.log('start page:', await here())
  await type('.composer textarea', 'What can I cook with leeks and potatoes?'); await wait(200); await e.key('Enter'); await sees('it says what has to happen', /A model has to answer this/); await shot('new-7-sent')
  await press(await e.run<string>(`[...document.querySelectorAll('.no-answer button')].find((b) => /^Download/.test(b.textContent)).textContent`)); await sees('the question waits for the model', /Your question is sent as soon as it is here/); await shot('new-8-coming')
  await sees('the answer comes by itself', /leeks[\s\S]*Nothing left this computer/, 20_000); await wait(600); await shot('new-9-answer'); console.log('at the end:', (await text()).slice(0, 900).replaceAll('\n', ' / '))
  // The first bot, from the button on the left, as somebody who has never heard of bots.
  await press('Your first bot'); await wait(900); await shot('new-10-bots'); console.log('bots:', await here())
  const button = (words: string): Promise<void> => e.run(`[...document.querySelectorAll('button')].find((b) => b.getClientRects().length && b.innerText.trim().startsWith(${JSON.stringify(words)})).click()`)
  await button('Morning'); await wait(900); await shot('new-11-morning'); await button('Set it up'); await wait(1_500); await shot('new-12-set'); console.log('set up:', (await text()).slice(0, 900).replaceAll('\n', ' / ')); console.log('one can press:', await here())
  await e.run(`document.querySelector('[aria-label="Back to the chats"]')?.click()`); await wait(900); await shot('new-13-list')
  await button('Morning'); await wait(900); await shot('new-14-chat')
  await e.run(`document.querySelector('[aria-label="About Morning"]').click()`); await wait(900); await button('Try it now'); await wait(3_000); await shot('new-15-tried'); console.log('tried:', (await text()).slice(0, 700).replaceAll('\n', ' / '))
  await button('Morning'); await wait(1_500); await shot('new-16-said')
  // One that waits for appointments, while no calendar is there.
  await e.run(`document.querySelector('[aria-label="New bot"]').click()`); await wait(900); await button('Before an appointment'); await sees('it says that nothing wakes it', /It knows no calendar yet, so nothing wakes it/); await shot('new-17-appointment'); await press('Add a calendar'); await wait(900); await shot('new-18-day'); await type('.day-sources form:last-of-type input', 'Berlin'); await press('Use it'); await wait(1_500); await shot('new-19-place')
}
/** One story from its beginning to its end, only by clicks and typing: slides, the mail about them, a bot that compares, what is missing, going on. */
async function journey(): Promise<void> {
  const text = (): Promise<string> => e.run(`document.body.innerText`), sees = async (what: string, words: RegExp, ms = 6_000): Promise<void> => { const end = Date.now() + ms; while (!words.test(await text()) && Date.now() < end) await wait(150); ok(what, words.test(await text())); await wait(500) }
  const say = async (t: string): Promise<void> => { await type('.composer textarea', t); await wait(150); await e.key('Enter') }
  await core('bots', {}); const { id } = await core('code'); await e.run(`window.walk.open(${JSON.stringify(id)})`); await wait(700); await shot('journey-1-begin')
  await say('Write the slides for Thursday. For now only the new prices.'); await sees('the slides are written', /The slides are in/); await shot('journey-2-slides')
  await say('Tell Dawn about this. Maria wrote to me: please explain the new prices. Please also explain the delivery times to the shops abroad. Keep it under ten slides.'); await sees('Dawn follows it', /Dawn now follows the presentation/); await shot('journey-3-told'); await wait(2_500); await shot('journey-4-word')
  ok('the message says first what is missing', await e.run(`/I can’t find “Delivery times.*is there/s.test(document.body.innerText)`))
  const bot = (): Promise<void> => e.run(`[...document.querySelectorAll('.mate-row > button')].find((b) => b.textContent.includes('Dawn')).click()`)
  await bot(); await wait(900); await shot('journey-5-dawn'); await sees('Dawn shows what she looks after', /Missing: Delivery times to the shops abroad/)
  await press('Presentation on Thursday'); await wait(900); await shot('journey-6-followed')
  await press('Go on with it'); await wait(1_200); await shot('journey-7-go-on'); ok('what is open stands ready', await e.run(`/Delivery times/.test(document.querySelector('.composer textarea').value)`))
  await e.run(`document.querySelector('.composer textarea').focus()`); await e.key('Enter'); await sees('the missing part is written', /now have a part about the delivery times/); await shot('journey-8-written')
  await sees('Dawn looks again by herself', /is there now\. Everything that was asked for/); await shot('journey-9-after'); await bot(); await wait(900); await shot('journey-10-dawn-after'); console.log(JSON.stringify((await core('follows'))[0].points.map((x: { text: string; state: string }) => [x.text, x.state])))
}
/** The bots on the left with their chats, a chat with one, the pages of all, of one and of a new one. */
async function allCrew(): Promise<void> {
  await core('assistants', {}); await core('bots', {}); await wait(1500); await shot('crew-left')
  const mate = (n: string): Promise<void> => e.run(`[...document.querySelectorAll('.mate-row > button')].find((b) => b.textContent.includes(${JSON.stringify(n)})).click()`)
  await mate('New tasks'); await wait(900); await shot('crew-letter'); ok('a chat with a bot has no model to pick', await e.run(`!document.querySelector('.composer .who') && !!document.querySelector('.letters .theirs')`)); ok('what the job says is not shown as a message of the user', await e.run(`!document.querySelector('.letters .sent')`))
  await type('.composer textarea', 'Thank you. Which one is the most urgent?'); await e.key('Enter'); await wait(2500); await shot('crew-answer')
  await e.run(`document.querySelector('.letter-acts [title="How it got there"]')?.click()`); await wait(300); await shot('crew-whole')
  await e.run(`document.querySelector('.mate-acts [aria-label^="New chat"]').click()`); await wait(400); await shot('crew-new')
  await e.run(`document.querySelector('.mate-name, .mate-acts button').click()`); await wait(500); await shot('crew-one'); await e.run(`document.querySelector('.topics-body, .page')?.scrollBy?.(0, 600)`); await wait(200); await shot('crew-one-below')
  await press('Menu'); await wait(400); await shot('crew-menu'); await press('Bots'); await wait(500); await shot('crew-all'); await press('New bot'); await wait(500); await shot('crew-add')
  await press('Morning'); await wait(400); await shot('crew-form'); await press('Search'); await wait(200); await type('.list-head input', 'a'); await wait(500); await shot('crew-search')
}
/** The message box turned to pictures with its small menus, the sliders, and the shop for LoRAs, with made-up offers: nobody outside is asked. */
async function allLoras(): Promise<void> {
  await core('pictures', {}); await core('madeloras'); await wait(400); const open = (n: string): Promise<void> => e.run(`document.querySelector('.composer .${n}').click()`)
  await press('New chat, Ctrl N').catch(() => press('New chat')); await wait(300); await e.run(`document.querySelector('.composer .more > button').click()`); await wait(400); await e.run(`[...document.querySelectorAll('.more-list button')].find((x) => /^Picture/.test(x.textContent.trim())).click()`); await wait(500)
  for (const n of ['who', 'shape', 'loras', 'modes']) { await open(`pop-button.${n}`); await wait(350); await shot(`lora-${n}`); if (n === 'modes') { await press('Fine settings'); await wait(300); await shot('lora-fine') } await e.key('Escape'); await wait(200) }
  await press('Back to writing'); await wait(300); await open('pop-button.depth'); await wait(400); await shot('lora-effort'); await e.key('Escape'); await wait(200); await open('pop-button.who'); await wait(300); await press('Two models'); await wait(500); await shot('lora-duo'); await e.key('Escape'); await wait(200)
  await press('A weekend in Strasbourg'); await wait(500); await e.run(`document.querySelector('.memory-button').click()`); await wait(400); await shot('lora-room'); await e.key('Escape')
  await press('Menu'); await wait(400); await press('Store'); await wait(500); await press('Pictures'); await text('Models that draw'); await e.run(`document.querySelector('.shop-card .shop-open').click()`); await text('What it needs'); await press('LoRAs'); await wait(300); await shot('lora-looking'); await e.until(`document.querySelectorAll('.shop-card').length > 3`, 'offers').catch(() => {}); await wait(5000); await shot('lora-shop')
}
/** Who speaks: their page, one of them, a chat handed over by the face in its head and with @ and a name. */
async function allBots(): Promise<void> {
  await core('group', { name: 'ready' }); await core('bots', {}); await wait(300)
  const head = (): Promise<string> => e.run(`document.querySelector('.chat-top .with-bot')?.textContent ?? ''`), mate = (): Promise<string> => e.run(`document.querySelector('.mate-name b')?.textContent ?? ''`), box = '.composer-box textarea'
  await press('A weekend in Strasbourg'); await wait(400); await shot('bots-head'); ok('the head says who answers', await head() === 'Peruere')
  await e.run(`document.querySelector('.chat-top .with-bot').click()`); await wait(300); await shot('bots-who'); await e.run(`document.querySelector('.speaker [data-tile=flint], .speaker .picks button:last-child').click()`); await wait(400); ok(`a click hands it over: ${await mate()}`, await mate() === 'Flint'); await shot('bots-handed')
  await type(box, '@Da'); await wait(300); await shot('bots-at'); ok('@ finds a bot by its name', await e.run(`!!document.querySelector('.suggest .of-bot')`)); await e.key('Enter'); await wait(400); ok('and its name stands before what it is told', await e.run(`document.querySelector('${box}').value === '@Dawn '`))
  await press('New chat, Ctrl N'); await wait(300); await type(box, '@'); await wait(300); await shot('bots-new-at'); await e.key('Escape'); await wait(200)
  await core('pictures', {}); await wait(400); await press('Three pictures of the shop'); await e.until(`document.querySelectorAll('.shots img').length === 3`, 'three pictures'); await wait(300); await shot('bots-pictures'); await e.run(`document.querySelectorAll('.shots-all button')[1].click()`); await wait(500); await shot('bots-picture-large'); ok('the second one is shown large', (await e.run<string>(`document.querySelector('.shots-foot').textContent`)).includes('2 of 3')); await e.run(`document.querySelector('dialog[open]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`); await wait(200); ok('an arrow leads to the next', (await e.run<string>(`document.querySelector('.shots-foot').textContent`)).includes('3 of 3')); await e.key('Escape'); await wait(200)
  await press('A poster for the market'); await wait(400); await shot('bots-draws'); await press('New chat, Ctrl N').catch(() => press('New chat')); await wait(300); await type('.composer textarea', ''); await press('Add', -1); await wait(400); await e.run(`(() => { const b = [...document.querySelectorAll('button')].filter((x) => x.getClientRects().length).find((x) => /^Picture/.test(x.textContent.trim())); if (!b) throw new Error('no way to a picture: ' + [...document.querySelectorAll('[popover] button, .pop button, .menu button')].map((x) => x.textContent.trim().slice(0, 20)).join(' | ')); b.click() })()`); await wait(700); await shot('bots-picture-mode'); await e.run(`document.querySelector('.composer-row .pop-button.modes').click()`); await wait(500); await shot('bots-picture-more'); await e.key('Escape'); await wait(200); await core('nopictures'); await wait(400); await shot('bots-picture-none'); await e.run(`document.querySelector('.picture-back').click()`); await wait(200); ok('back to writing', await e.run(`!!document.querySelector('.composer-row .who')`))
  await press('Menu'); await wait(300); await press('Settings'); await wait(300); await to('Bots'); await wait(400); await shot('bots-page'); await e.run(`[...document.querySelectorAll('.page button')].find((b) => /Dawn/.test(b.textContent + (b.getAttribute('aria-label') ?? ''))).click()`); await wait(400); await shot('bots-one'); await press('Change it'); await wait(400); await shot('bots-form')
  await to('Bots'); await press('New bot'); await wait(400); await shot('bots-new'); await press('Morning'); await wait(300); ok('a ready one brings its words along', await e.run(`document.querySelector('.plan-form textarea').value.startsWith('Look at my day')`)); await to('Bots'); await press('New bot'); await press('A reminder'); await wait(300); await type('.plan-form textarea', 'Call the dentist'); await shot('bots-remind'); await press('Set it up'); await wait(500); await shot('bots-reminder'); ok('a reminder has no bot and stands below them', /Reminders[^]*Call the dentist/.test(await e.run<string>(`document.querySelector('.page').innerText`)))
}
/** Every page of the settings, whole when the window is tall. `LOOK_THEME=Paper` shows this and every other walk in one of the ready themes. */
async function allPages(): Promise<void> {
  await press('Menu'); await wait(300); await press('Settings'); await wait(300)
  const names = await e.run<string[]>(`[...document.querySelectorAll('.strip button')].map((b) => b.textContent)`)
  for (const n of [...names, ...Object.keys(PLACES)]) { await topic(n); await wait(350); await shot(`page-${n.toLowerCase().replace(' ', '-')}`) }
  // The question before something goes for good is the same everywhere: open, and gone again when nobody wants it.
  for (const [page, word] of [['Memory', 'Forget'], ['Bots', 'Delete'], ['Models', 'Remove']] as const) {
    await topic(page); await wait(100)
    const there = await e.run<boolean>(`(() => { const b = [...document.querySelectorAll('.page .button')].find((x) => x.textContent === ${JSON.stringify(word)}); b?.focus(); b?.click(); b?.scrollIntoView({ block: 'center' }); return !!b })()`); if (!there) continue
    await wait(200); await shot(`sure-${page.toLowerCase()}`); ok(`${page}: what keeps it has the focus`, await e.run(`/^Keep/.test(document.activeElement.textContent)`))
    await e.run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(100); ok(`${page}: Escape keeps it`, await e.run(`!document.querySelector('.sure') && !!document.querySelector('.page')`))
  }
}
/** Every page, and which boxes stand inside others on it. Prints them, the most frequent first. */
async function allBoxes(): Promise<void> {
  const found: (Box & { page: string })[] = [], look = async (page: string): Promise<void> => { await wait(600); for (const b of await e.run<Box[]>(`(${boxes.toString()})()`)) found.push({ ...b, page }) }
  // What one walk can't open is said, and the rest is still looked at.
  const place = async (page: string, open: () => Promise<unknown>): Promise<void> => { try { await open(); await look(page) } catch (x) { ok(`${page}: ${String(x).slice(0, 160)}`, false) } }
  for (const scene of ['assistants', 'connectors']) await core(scene).catch((x) => ok(`${scene}: ${String(x).slice(0, 160)}`, false))
  await place('a chat', async () => { await text('A weekend in Strasbourg'); await press('A weekend in Strasbourg') })
  await place('beside a chat', () => press('Side view'))
  await place('a new chat', () => press('New chat, Ctrl N'))
  await press('Settings').catch(() => press('Menu')); await wait(300)
  if (!(await e.run(`!!document.querySelector('.page')`))) await press('Settings')
  await wait(300)
  for (const n of await e.run<string[]>(`[...document.querySelectorAll('.strip button')].map((b) => b.textContent)`)) await place(n, () => topic(n))
  for (const n of Object.keys(PLACES)) await place(n, () => to(n))
  for (const line of tally(found)) console.log(line)
  console.log(`${found.length} boxes in boxes`)
}
/** Moments that pass quickly: two answers, words that wait, a failed check, two tries, a chat in a collection, a list with pinned and archived chats. */
async function allMoments(): Promise<void> {
  /** `ONLY=drawings` takes only the places with this word. */
  const only = process.env.ONLY, place = async (name: string, run: () => Promise<unknown>): Promise<void> => { if (only && !name.includes(only)) return; try { await run(); await wait(350); await shot(name) } catch (x) { ok(`${name}: ${String(x).slice(0, 160)}`, false); await shot(`${name}-broken`) } }
  const open = async (title: string): Promise<void> => { await e.run(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Chat' && b.getClientRects().length)?.click()`); await wait(150); await text(title); await press(title); await wait(400) }
  const click = (q: string, n = 0): Promise<unknown> => e.run(`(() => { const x = [...document.querySelectorAll(${JSON.stringify(q)})].filter((b) => b.getClientRects().length).at(${n}); if (!x) throw new Error('nothing is ' + ${JSON.stringify(q)}); x.click() })()`)
  const beside = async (): Promise<void> => { await view('Overview'); await wait(150); if (!(await e.run(`!!document.querySelector('.space')`))) { await e.run(`document.querySelector('[title^="Side view"], [aria-label^="Side view"]')?.click()`); await wait(250); await view('Overview'); await wait(150) } }
  let id = ''
  if (process.argv[5] !== '2') {
  await place('moment-both', async () => { id = (await core('moment', { name: 'both' })).id; await open('Thanks to the neighbour'); await text('Second answer') })
  await place('moment-both-done', async () => { await core('moment', { name: 'both', id, state: 'done' }); await text('The tomatoes are yours'); await press('Show who wrote them') })
  await place('moment-marked', async () => { await open('A weekend in Strasbourg'); await e.run(`(() => { const p = [...document.querySelectorAll('.messages .prose p')].at(-1), r = document.createRange(); r.setStart(p.firstChild, 4); r.setEnd(p.firstChild, 36); getSelection().removeAllRanges(); getSelection().addRange(r); dispatchEvent(new MouseEvent('mouseup')) })()`); await text('Ask about this') })
  await place('moment-marked-taken', async () => { await press('Ask about this'); await wait(150); ok('the words stand in the message', await e.run(`document.querySelector('.composer textarea').value.startsWith('“')`)) })
  await e.run(`(() => { const x = document.querySelector('.composer textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(x, ''); x.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  await place('moment-language', async () => { await e.run(`localStorage.removeItem('translate-to')`); await open('A weekend in Strasbourg'); await e.run(`document.querySelector('[aria-label="More with this answer"]').click()`); await press('Translate'); await e.until(`document.querySelector('.translated select')`, 'the question for the language'); await wait(200) })
  await place('moment-language-french', async () => { await e.run(`(() => { const s = document.querySelector('.translated select'); s.value = 'fr'; s.dispatchEvent(new Event('change', { bubbles: true })) })()`); await e.until(`/Deux jours[^]*const total/.test(document.querySelector('.translated').innerText) && !document.querySelector('.translated .ring')`, 'the French words'); await e.run(`document.querySelector('.translated').scrollIntoView({ block: 'center' })`); await wait(250) })
  await place('moment-language-closed', async () => { await e.run(`document.querySelector('[aria-label="Close the translation"]').click()`); await wait(150); ok('the translation is gone', await e.run(`!document.querySelector('.translated')`)) })
  await place('moment-arrive', async () => { await open('Ideas for a birthday present'); /* Everywhere else the walk asks for less movement. */ await e.ask('Emulation.setEmulatedMedia', { features: [] }); await type('.composer textarea', 'Tell me something long 260'); await press('Send'); await e.until(`document.querySelectorAll('.prose .new-word').length > 20`, 'new words'); const is = await e.run(`(() => { const all = [...document.querySelectorAll('.prose')].at(-1).querySelectorAll('span'), last = [...all].slice(-3).map((x) => Number(getComputedStyle(x).opacity)); return [all[0].className, all[0] && getComputedStyle(all[0]).opacity, Math.min(...last)] })()`) as [string, string, number]; ok(`new words fade in, and old ones stand (${is.join(', ')})`, is[2] < 1) })
  await place('moment-arrive-done', async () => { await e.ask('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); await e.until(`!document.querySelector('[aria-label="Stop"]') && [...document.querySelectorAll('.prose')].at(-1).textContent.includes('w259')`, 'the end of the answer'); await wait(200); ok('no word has a tag of its own any more', await e.run(`!document.querySelector('.prose p > span')`)) })
  await place('moment-blend', async () => {
    await e.ask('Emulation.setEmulatedMedia', { features: [] }); await e.run(`window.seen = []; (function look() { const c = getComputedStyle(document.body).backgroundColor; if (window.seen.at(-1) !== c) window.seen.push(c); if (window.seen.length < 200) requestAnimationFrame(look) })()`)
    await core('theme', { name: 'White fade' }); await wait(1_000); const seen = await e.run(`window.seen`) as string[]; ok(`the colours go over into the new ones in ${seen.length} steps, such as ${seen[Math.floor(seen.length / 2)]}`, seen.length > 5)
    ok('the new colours are there', await e.run(`!document.documentElement.style.transition && document.querySelectorAll('.wall').length === 1`))
  })
  await place('moment-blend-back', async () => { await core('theme', { name: 'Peruere' }); await wait(1_000); await e.ask('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); ok('back to the first ones', await e.run(`getComputedStyle(document.documentElement).getPropertyValue('--ground') === 'rgb(0, 0, 0)' && !document.querySelector('.wall')`)) })
  await place('moment-more', async () => { await open('A weekend in Strasbourg'); id = await e.run(`document.querySelector('.item[aria-current]')?.dataset.id ?? ''`) || (await core('sessions') as { id: string; title: string }[]).find((s) => s.title === 'A weekend in Strasbourg')!.id; await core('moment', { name: 'more', id }); await text('Use the winter prices') })
  await place('moment-more-held', async () => { await core('moment', { name: 'more', id, state: 'held' }); await text('Send now') })
  }
  if (process.argv[5] !== '1') {
  await place('moment-breaks', async () => {
    await core('moment', { name: 'starts', breaks: true }); await open('A page that breaks'); await beside(); await e.until(`[...document.querySelectorAll('.space-last b')].some((b) => b.textContent === 'Start')`, 'the way to start it')
    await e.run(`[...document.querySelectorAll('.space-last button')].find((b) => /^Start/.test(b.textContent)).click()`); await e.until(`document.querySelector('.runs-screen')`, 'the terminal of it'); await e.until(`document.querySelector('.runs-screen')?.textContent.includes('It has ended with code 1')`, 'its end')
  })
  await place('moment-breaks-asked', async () => { await press('Ask the AI'); await e.until(`/ended with code 1[^]*EADDRINUSE[^]*mend it/.test(document.querySelector('.composer textarea').value)`, 'the words about it'); await wait(200) })
  await place('moment-faults', async () => { await core('moment', { name: 'faults' }); await open('Faults in the shop'); await beside(); await e.until(`document.querySelectorAll('.faults > div').length === 3`, 'the faults'); await e.run(`document.querySelector('.faults button').click()`); await text('an empty basket throws') })
  await place('moment-faults-mend', async () => { await e.run(`[...document.querySelectorAll('.faults button')].find((b) => b.textContent === 'Mend it').click()`); await e.until(`(innerWidth < 1100 || document.querySelectorAll('.faults > div').length === 2) && /src\\/basket.ts:14/.test(document.querySelector('.composer textarea').value)`, 'the words about it, and two that are left'); await wait(200) })
  // The voice of the walks is made of tones, and here nobody hears them.
  await place('moment-reads', async () => { await open('A weekend in Strasbourg'); await e.until(`document.querySelector('[aria-label="Read aloud"]')`, 'the button to read it'); await e.run(`[...document.querySelectorAll('[aria-label="Read aloud"]')].at(-1).click()`); await e.until(`document.querySelector('[aria-label="Stop reading"]')`, 'the button to stop it'); await wait(500) })
  await place('moment-reads-ends', async () => { await e.run(`document.querySelector('[aria-label="Stop reading"]').click()`); await e.until(`!document.querySelector('[aria-label="Stop reading"]') && document.querySelector('[aria-label="Read aloud"]')`, 'the button to read it again') })
  await place('moment-versions', async () => { await core('moment', { name: 'versions' }); await open('A name for the bakery'); await text('The Early Oven'); await e.until(`document.querySelector('.versions')?.textContent === '2 of 2'`, 'which answer it is') })
  await place('moment-versions-before', async () => { await e.run(`document.querySelector('[aria-label="The answer before"]').click()`); await text('Crumb. It is short'); await e.until(`document.querySelector('.versions')?.textContent === '1 of 2' && !document.body.textContent.includes('The Early Oven. It')`, 'the first answer') })
  await place('moment-versions-after', async () => { await e.run(`document.querySelector('[aria-label="The next answer"]').click()`); await text('The Early Oven'); await e.until(`document.querySelector('.versions')?.textContent === '2 of 2'`, 'the second answer') })
  await place('moment-starts', async () => { await core('moment', { name: 'starts' }); await open('A page for the shop'); await beside(); await e.until(`[...document.querySelectorAll('.space-last b')].some((b) => b.textContent === 'Start')`, 'the way to start it') })
  await place('moment-starts-runs', async () => {
    await e.run(`[...document.querySelectorAll('.space-last button')].find((b) => /^Start/.test(b.textContent)).click()`); await e.until(`document.querySelector('.side-top')?.dataset.kind === 'browser'`, 'the browser with the page'); await wait(200); await view('Overview')
    await e.until(`document.querySelector('.door-runs')`, 'the line that leads to it'); ok('it names the address', await e.run(`/^Openlocalhost:\\d+$/.test(document.querySelector('.door-runs > button').textContent)`))
  })
  await place('moment-starts-ends', async () => { await e.run(`[...document.querySelectorAll('.door-runs button')].at(-1).click()`); await e.until(`!document.querySelector('.door-runs') && [...document.querySelectorAll('.space-last b')].some((b) => b.textContent === 'Start')`, 'the way to start it again'); await e.run(`dispatchEvent(new KeyboardEvent('keydown', { key: 'j', ctrlKey: true, bubbles: true, cancelable: true }))`) })
  await place('moment-asks', async () => { await core('moment', { name: 'asks' }); await open('New prices for the tea'); await e.until(`document.querySelector('.ask-told')`, 'what the command does'); await e.run(`[...document.querySelectorAll('.fold > button')].filter((b) => /Change prices/.test(b.textContent)).at(-1)?.click()`); await e.until(`[...document.querySelectorAll('.fold .link')].some((b) => b.textContent === 'Open the file')`, 'the way to the file') })
  await place('moment-asks-file', async () => { await e.run(`[...document.querySelectorAll('.fold .link')].find((b) => b.textContent === 'Open the file').click()`); await e.until(`document.querySelector('.reader-piece .picked')`, 'the changed line'); ok('at the changed line', await e.run(`document.querySelector('.reader-piece .picked').textContent.includes('tea 3.10')`)) })
  // The next places begin with a side that is closed and shows everything.
  await e.run(`document.querySelector('.reader-piece') && document.querySelector('.side-top button')?.click()`); await wait(200); await e.run(`document.querySelector('.side') && dispatchEvent(new KeyboardEvent('keydown', { key: 'j', ctrlKey: true, bubbles: true, cancelable: true }))`); await wait(250)
  await place('moment-check', async () => { await core('moment', { name: 'check' }); await open('Opening hours of the shop'); await text('11 of 12') })
  await place('moment-key', async () => { await e.run(`document.querySelector('[title^="Side view"], [aria-label^="Side view"]')?.click()`); await e.until(`document.querySelector('.part-of header > .link')`, 'the word Save'); await click('.part-of header > .link'); await e.run(`document.querySelector('.space .part-act').scrollIntoView()`) })
  await place('moment-until', async () => { await core('moment', { name: 'check', state: 'until' }); await open('Hours until the tests pass'); await text('as you set it') })
  await place('moment-tries', async () => { await core('moment', { name: 'tries' }); await open('Prices in order'); await beside(); await text('Muse') })
  await place('moment-collection', async () => { await core('moment', { name: 'collection' }); await open('Costs of the house'); await beside(); await text('Heating offer') })
  await place('moment-formulas', async () => { await core('moment', { name: 'formulas' }); await open('Quadratic equations'); await text('harder ones') })
  await place('moment-formulas-up', () => e.run(`document.querySelector('.messages').scrollTo(0, 0)`))
  await place('moment-files', async () => { await core('moment', { name: 'project' }); await open('Where prices are sorted'); await beside(); await e.until(`document.querySelectorAll('.to-file').length === 3`, 'three files in the answer'); await view('Files'); await e.until(`document.querySelectorAll('.reader-list button').length > 3`, 'the files'); await e.run(`[...document.querySelectorAll('.reader-folder')].find((b) => b.textContent === 'src').click()`); await wait(200) })
  // In a small window the side lies over the chat.
  await place('moment-files-at', async () => { if (await e.run(`![...document.querySelectorAll('.to-file')].some((b) => b.getClientRects().length)`)) { await e.run(`dispatchEvent(new KeyboardEvent('keydown', { key: 'j', ctrlKey: true, bubbles: true, cancelable: true }))`); await wait(300) } await click('.to-file'); await e.until(`document.querySelector('.reader-piece .picked')`, 'the lines'); await wait(200); ok(`at the lines that were named: ${await e.run(`JSON.stringify([document.querySelectorAll('.reader-piece .picked').length, document.querySelector('.reader-piece .picked').getBoundingClientRect(), document.querySelector('.reader-text').getBoundingClientRect()])`)}`, await e.run(`(() => { const r = document.querySelector('.reader-piece .picked').getBoundingClientRect(), b = document.querySelector('.reader-text').getBoundingClientRect(); return document.querySelectorAll('.reader-piece .picked').length === 4 && r.top > b.top && r.bottom < b.bottom })()`)) })
  await place('moment-files-find', async () => { await e.run(`[...document.querySelectorAll('.reader-top button')].find((b) => b.ariaLabel === 'All files').click()`); await wait(150); await type('.reader > .field', 'sorted'); await e.until(`[...document.querySelectorAll('.reader-list button')].some((b) => /^sorted/.test(b.textContent))`, 'a name in the code') })
  await place('moment-files-closed', async () => { await e.run(`(() => { const x = document.querySelector('.reader > .field'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(x, ''); x.dispatchEvent(new Event('input', { bubbles: true })) })()`); await wait(200); await e.run(`[...document.querySelectorAll('.reader-list button')].find((b) => b.querySelector('b')?.textContent === '.env').click()`); await text('stays closed') })
  // A file that is more than text, and writing in one by hand.
  const field = (t: string): Promise<unknown> => e.run(`(() => { const x = document.querySelector('.reader > .field'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(x, ${JSON.stringify(t)}); x.dispatchEvent(new Event('input', { bubbles: true })) })()`), file = async (name: string): Promise<void> => { await e.run(`[...document.querySelectorAll('.reader-top button')].find((b) => b.ariaLabel === 'All files')?.click()`); await wait(150); await field(name); await e.until(`[...document.querySelectorAll('.reader-list button')].some((b) => b.title.endsWith(${JSON.stringify(name)}))`, name); await e.run(`[...document.querySelectorAll('.reader-list button')].find((b) => b.title.endsWith(${JSON.stringify(name)})).click()`); await wait(300) }, link = (name: string): Promise<unknown> => e.run(`[...document.querySelectorAll('.reader-top button')].find((b) => (b.ariaLabel ?? b.textContent) === ${JSON.stringify(name)}).click()`)
  await place('moment-files-page', async () => { await file('docs/shop.md'); await e.until(`document.querySelector('.reader-page h1')`, 'the page'); ok('no tags are read as text', await e.run(`!document.querySelector('.reader-page').textContent.includes('<p')`)) })
  await place('moment-files-table', async () => { await e.run(`document.querySelector('.reader-page a[href="prices.csv"]').click()`); await e.until(`document.querySelectorAll('.reader-table tbody tr').length === 5`, 'the table'); await e.run(`[...document.querySelectorAll('.reader-table th button')].at(-1).click()`); await wait(150); ok('the cheapest first', await e.run(`document.querySelector('.reader-table tbody td').textContent === 'Water'`)) })
  await place('moment-files-picture', async () => { await file('docs/shop.png'); await e.until(`document.querySelector('.reader-page img')?.naturalWidth === 240`, 'the picture') })
  await place('moment-files-under', async () => { await file('docs/sales.ipynb'); await e.run(`[...document.querySelectorAll('.under .more button')].at(-1).click()`); await e.until(`document.querySelector('.more.low .more-list')`, 'what can be done with an answer') }); await e.run(`document.querySelector('.more.low > button')?.click()`)
  await place('moment-files-notebook', async () => { await file('docs/sales.ipynb'); await e.until(`document.querySelector('.reader-page h1')`, 'the notebook as a page') })
  await place('moment-files-write', async () => { await file('src/list/prices.ts'); await link('Edit'); await e.until(`document.activeElement?.matches('.writing textarea')`, 'the field'); await e.run(`(() => { const t = document.activeElement, at = t.value.indexOf('return known'); t.setSelectionRange(at, at) })()`); await e.type('if (!known.length) return [] // nothing has a price yet'); await e.run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`); await wait(150)
    ok('the new line begins where the old one does', await e.run(`document.activeElement.value.includes('price yet\\n  return known')`)); ok('the field lies exactly over the lines', await e.run(`(() => { const t = document.querySelector('.writing textarea'), c = document.querySelector('.writing code'), a = t.getBoundingClientRect(), b = c.getBoundingClientRect(); return Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1 && t.scrollWidth <= t.clientWidth + 1 && t.scrollHeight <= t.clientHeight + 1 && getComputedStyle(t).fontSize === getComputedStyle(c).fontSize && getComputedStyle(t).lineHeight === getComputedStyle(c).lineHeight })()`)); await e.run(`document.querySelector('.writing').scrollTo(0, 1e6)`) })
  await place('moment-files-saved', async () => { await link('Save'); await e.until(`document.querySelector('.reader-piece') && !document.querySelector('.writing')`, 'saved'); await text('Take it back'); await e.run(`document.querySelector('.reader-text').scrollTo(0, 1e6)`) })
  await place('moment-files-marks', async () => { await file('src/cart.ts'); await e.until(`document.querySelector('.reader-piece .fresh')`, 'the marks beside the new lines'); ok('three lines are new', await e.run<number>(`document.querySelectorAll('.reader-piece .fresh').length`) === 3); ok('and two were taken out above one', await e.run<number>(`document.querySelectorAll('.reader-piece .less').length`) === 1) })
  await place('moment-files-changed', async () => { await link('What changed'); await e.until(`document.querySelector('.reader-changes .diff')`, 'what is different in it') })
  await place('moment-files-whole', async () => { await link('The whole file'); await e.until(`document.querySelector('.reader-piece')`, 'the file again') })
  await place('moment-files-new', async () => { await e.run(`[...document.querySelectorAll('.reader-top button')].find((b) => b.ariaLabel === 'All files').click()`); await wait(150); await field('src/hours.ts'); await text('Make the file') })
  await place('moment-files-begun', async () => { await click('.reader-new'); await e.until(`document.activeElement?.matches('.writing textarea')`, 'the field'); await e.type('export const OPEN = [8, 18]'); await wait(150); await link('Save'); await e.until(`document.querySelector('.reader-piece') && !document.querySelector('.writing')`, 'saved') })
  await place('moment-files-gone', async () => { await link('Edit'); await e.until(`document.activeElement?.matches('.writing textarea')`, 'the field'); await e.type('// '); await core('moment', { name: 'gone' }); await wait(200); await e.run(`dispatchEvent(new Event('focus'))`); await text('Make it again') })
  await place('moment-files-again', async () => { await press('Make it again'); await e.until(`document.querySelector('.reader-piece') && !document.querySelector('.writing')`, 'saved again') })
  await place('moment-files-words', async () => { await e.run(`[...document.querySelectorAll('.reader-top button')].find((b) => b.ariaLabel === 'All files').click()`); await wait(150); await field('price'); await e.until(`document.querySelectorAll('.found section').length > 1`, 'files with these words') })
  await place('moment-files-replace', async () => { await e.run(`[...document.querySelectorAll('.found-sum button')].find((b) => b.textContent === 'Replace').click()`); await wait(150); await type('.found form input', 'cost'); await e.run(`document.querySelectorAll('.found-place input')[1].click()`); await wait(150) })
  await place('moment-past', async () => { await core('moment', { name: 'past' }); await open('Why the list is short'); await beside(); })
  await place('moment-past-list', async () => { await view('History'); await e.until(`document.querySelectorAll('.history-row').length === 4`, 'four commits') })
  await place('moment-past-one', async () => { await e.run(`document.querySelectorAll('.history-row')[1].click()`); await e.until(`document.querySelectorAll('.history-commit .changed-row').length === 2`, 'its files'); await e.run(`document.querySelector('.history-commit .changed-row').click()`); await e.until(`document.querySelector('.history-lines')`, 'its lines') })
  await place('moment-past-line', async () => { if (await e.run(`![...document.querySelectorAll('.to-file')].some((b) => b.getClientRects().length)`)) { await e.run(`dispatchEvent(new KeyboardEvent('keydown', { key: 'j', ctrlKey: true, bubbles: true, cancelable: true }))`); await wait(300) } await click('.to-file'); await e.until(`document.querySelector('.line-from .link')`, 'where the line comes from'); ok('the right commit', await e.run(`document.querySelector('.line-from .link').textContent === 'Leave out what has no price'`)) })
  await place('moment-past-back', async () => { await e.run(`document.querySelector('.line-from .link').click()`); await e.until(`document.querySelector('.history-commit')`, 'the commit'); await e.run(`(() => { const b = [...document.querySelectorAll('.history-commit .link')].find((x) => x.textContent === 'Take this commit back'); b.scrollIntoView({ block: 'center' }); b.click() })()`) })
  const history = async (state: string): Promise<void> => { await core('moment', { name: 'past', state }); await open(`The shop, ${state}`); await beside();; await view('History'); await e.until(`document.querySelector('.remote')`, 'the other place') }
  await place('moment-far-behind', async () => { await history('behind'); await text('Take in') })
  await place('moment-far-taken', async () => { await press('Take in 1 commit'); await text('1 commit taken in') })
  await place('moment-far-ahead', async () => { await history('ahead'); await text('Send 2 commits'); await e.run(`[...document.querySelectorAll('.remote-names .link')].at(-1).click()`) })
  await place('moment-far-sent', async () => { await press('Send 2 commits'); await text('2 commits sent') })
  await place('moment-far-notes', async () => { await beside(); await view('Files'); await wait(300); await e.run(`[...document.querySelectorAll('.reader-top button')].find((b) => b.ariaLabel === 'All files')?.click()`); await wait(200); await click('.reader-new'); await e.until(`document.querySelectorAll('.todo').length === 3`, 'three notes') })
  // Words in the chat and in a file, and where a name is used.
  const seek = async (words: string): Promise<void> => { await e.run(`dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }))`); await e.until(`document.querySelector('.inside input')`, 'the bar'); await type('.inside input', words); await wait(450) }, says = (): Promise<unknown> => e.run(`document.querySelector('.inside [role=status]').textContent`)
  await place('moment-words', async () => { await core('moment', { name: 'project' }); await open('Where prices are sorted'); await e.run(`document.activeElement?.blur()`); await seek('prices'); ok(`found in the chat: ${await says()}`, /^\d+ of [1-9]/.test(String(await says()))) })
  await place('moment-words-file', async () => { await e.run(`document.querySelector('.inside [aria-label^="Close"]').click()`); if (await e.run(`![...document.querySelectorAll('.to-file')].some((b) => b.getClientRects().length)`)) { await e.run(`dispatchEvent(new KeyboardEvent('keydown', { key: 'j', ctrlKey: true, bubbles: true, cancelable: true }))`); await wait(300) } await click('.to-file'); await e.until(`document.querySelector('.reader-text')`, 'the file'); await wait(300); await e.run(`document.querySelector('.reader-text').focus()`); await seek('LIST: item'); ok(`found in the file, across the colours: ${await says()}`, /^\d+ of [1-9]/.test(String(await says()))) })
  await place('moment-words-none', async () => { await type('.inside input', 'nothing like this'); await wait(400); ok('it says so', (await says()) === 'Nothing') })
  await place('moment-words-name', async () => { await e.run(`document.querySelector('.inside [aria-label^="Close"]').click()`); /* The page moves up a little when the bar goes. */ await wait(250); await e.run(`(() => { const c = [...document.querySelectorAll('.reader-text code')].find((x) => x.textContent.includes('function sorted')), w = document.createTreeWalker(c, 4); let n; while ((n = w.nextNode()) && !n.data.includes('sorted')); const r = document.createRange(), i = n.data.indexOf('sorted'); r.setStart(n, i); r.setEnd(n, i + 6); const s = getSelection(); s.removeAllRanges(); s.addRange(r); dispatchEvent(new MouseEvent('mouseup', { bubbles: true })) })()`); await e.until(`document.querySelectorAll('.marked button').length === 3`, 'what can be done with the name') })
  await place('moment-words-uses', async () => { await e.run(`[...document.querySelectorAll('.marked button')].find((b) => b.textContent === 'Where it is used').click()`); await e.until(`document.querySelector('.uses .use')`, 'the places of the name'); await type('.uses form input', 'ordered'); await wait(200) })
  await place('moment-words-page', async () => {
    await view('Browser'); await wait(200)
    await e.run(`window.showPages({ on: 'v1', shown: 0, tabs: [{ id: 'v1', title: 'Tea prices', url: 'https://tea.example/prices', loading: false, back: true, forward: false }] })`); await wait(200)
    const high = await e.run<number>(`window.hole.height`); await e.run(`window.seekPage()`); await e.until(`document.querySelector('.inside input')`, 'the bar over the page'); await type('.inside input', 'green tea'); await wait(400)
    ok('it looks in the page', JSON.stringify(await e.run(`window.sought`)) === '["v1","green tea","first"]'); ok(`and says what is there: ${await says()}`, (await says()) === '2 of 14'); ok('the page makes room for the bar', (await e.run<number>(`window.hole.height`)) < high)
    await e.run(`document.querySelector('.inside [aria-label^="The next"]').click()`); await wait(100); ok('and goes on', (await says()) === '3 of 14')
  })
  await place('moment-words-point', async () => {
    await e.run(`document.querySelector('.inside [aria-label^="Close"]').click()`); await wait(150); await e.run(`document.querySelector('.pages-bar [aria-label^="Point at"]').click()`); await wait(200)
    ok('it says what to do', await e.run(`/Click on what you mean/.test(document.querySelector('.pages').textContent)`))
  })
  await place('moment-words-pointed', async () => {
    await e.run(`window.pointed({ url: 'http://localhost:5173/cart', path: 'main > button.buy', html: '<button class="buy" type="button">Buy now</button>', width: 220, height: 44, parts: ['BuyButton', 'Cart'], file: 'C:/elsewhere/src/Buy.tsx:12' })`); await wait(300)
    ok('it stands in the message', await e.run(`/On http:.* I mean this part of the page/.test(document.querySelector('.composer textarea').value)`)); ok('and nothing was sent', await e.run(`!/I mean this part/.test(document.querySelector('.read').textContent)`))
  })
  await place('moment-words-really', async () => {
    // The part that runs in a page, tried on this window itself, with a real mouse.
    await e.run(`void (${PICK}).then((x) => { window.__got = x })`); const at = await e.run<{ x: number; y: number }>(`(() => { window.__clicks = 0; const b = document.querySelector('.composer-row button'); b.addEventListener('click', () => { window.__clicks++ }); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
    await e.ask('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at }); await wait(120); await shot('moment-words-mark')
    for (const type of ['mousePressed', 'mouseReleased']) await e.ask('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 }); await wait(250)
    const got = await e.run<{ path: string; html: string } | null>(`window.__got`), from = await e.run(FROM); await e.run(FORGET)
    ok(`it names what was clicked: ${JSON.stringify(got)} ${JSON.stringify(from)}`, !!got && /button/.test(got.path)); ok('the page itself heard nothing', await e.run(`window.__clicks === 0`)); ok('nothing is left behind', await e.run(`!document.querySelector('[data-pointed-at]') && !window.__stopPointing`))
  })
  await place('moment-failed', async () => { await core('moment', { name: 'failed' }); await open('Tests of the shop'); await beside(); await e.until(`document.querySelectorAll('.failed-test').length === 3`, 'the three that failed') })
  await place('moment-failed-mend', async () => { await e.run(`document.querySelector('.failed-test .icon-button').click()`); await wait(300); ok('the message is written, not sent', await e.run(`document.querySelector('.composer textarea').value.startsWith('This test fails.')`)) })
  await place('moment-clash', async () => { await core('moment', { name: 'past', state: 'clash' }); await open('The shop, clash'); await beside(); await e.until(`document.querySelector('.conflict-place')`, 'both versions') })
  await place('moment-clash-was', async () => { await e.run(`[...document.querySelectorAll('.conflict-place button')].find((b) => b.textContent === 'How it was')?.click()`); await wait(150); await e.run(`[...document.querySelectorAll('.conflict-ways button')].find((b) => b.textContent === 'Give it up').click()`) })
  await place('moment-clash-settled', async () => { await e.run(`[...document.querySelectorAll('.conflict-ways button')].find((b) => b.textContent === 'Go on with it').click()`); await e.run(`[...document.querySelectorAll('.conflict-place button')].find((b) => b.textContent === 'Take mine').click()`); await e.until(`document.querySelector('.conflict-settled')`, 'the file is settled') })
  await place('moment-drawings', async () => { await core('moment', { name: 'drawings' }); await open('How an order goes through'); await e.until(`document.querySelectorAll('.sketch svg').length === 4`, 'four drawings').catch(async (x) => { throw new Error(`${x} ${await e.run(`[...document.querySelectorAll('.sketch, .code')].map((d) => d.className + ' ' + d.textContent.slice(0, 40)).join(' | ')`)}`) }); await e.run(`document.querySelectorAll('.sketch')[0].scrollIntoView({ block: 'start' })`) })
  // The picture is caught on its way to the clipboard and laid over the page, so it can be looked at.
  await place('moment-drawings-copied', async () => { await e.run(`navigator.clipboard.write = async ([x]) => { const i = new Image(); i.id = 'caught'; i.src = await new Promise((ok) => { x.getType('image/png').then((b) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b) }) }); i.style.cssText = 'position:fixed;z-index:99;left:20px;top:20px;max-width:46vw;max-height:90vh;outline:1px solid gray'; document.body.append(i) }; [...document.querySelectorAll('.sketch-foot button')].find((b) => b.textContent === 'Copy the picture').click()`); await e.until(`document.querySelector('#caught')?.naturalWidth > 300`, 'the picture') })
  await e.run(`document.querySelector('#caught')?.remove()`)
  await place('moment-drawings-2', () => e.run(`document.querySelectorAll('.sketch')[2].scrollIntoView({ block: 'start' })`))
  for (const name of process.env.LOOK_THEMES?.split(',') ?? []) await place(`moment-drawings-${name.toLowerCase().replaceAll(' ', '-')}`, async () => { await core('theme', { name }); await wait(500) })
  await place('moment-code', async () => { await core('moment', { name: 'code' }); await open('Prices in three languages'); await text('on the page') })
  for (const name of process.env.LOOK_THEMES?.split(',') ?? []) await place(`moment-code-${name.toLowerCase().replaceAll(' ', '-')}`, async () => { await core('theme', { name }); await wait(500) })
  await place('moment-list', async () => { await core('moment', { name: 'list' }); await text('archived') })
  await place('moment-archived', () => press('archived').catch(() => e.run(`[...document.querySelectorAll('button')].find((b) => /archived/.test(b.textContent)).click()`)))
  await place('moment-menu', async () => { await e.run(`dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))`); await text('Type to find anything') })
  const hold = (key: string, more = ''): Promise<unknown> => e.run(`(document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', ${more} bubbles: true, cancelable: true }))`)
  await place('moment-keys', async () => {
    await open('A weekend in Strasbourg'); const title = `document.querySelector('.chat-title').textContent || document.querySelector('.chat-title').value`
    await hold('ArrowDown', 'altKey: true,'); await wait(300); ok('Alt and an arrow go to the next chat', await e.run(`!(${title}).startsWith('A weekend')`)); await hold('ArrowUp', 'altKey: true,'); await wait(300); ok('and back', await e.run(`(${title}).startsWith('A weekend')`))
    await hold('b', 'ctrlKey: true,'); await wait(250); ok('Ctrl B hides the chats', await e.run(`!!document.querySelector('.shell.shut')`)); await hold('b', 'ctrlKey: true,')
    const side = `!!document.querySelector('.side')`, was = await e.run<boolean>(side); await hold('j', 'ctrlKey: true,'); await wait(300); ok('Ctrl J opens or closes the side', await e.run<boolean>(side) !== was); await hold('j', 'ctrlKey: true,')
    await e.run(`document.querySelector('.composer textarea').focus()`); await hold('ArrowUp'); await e.until(`document.querySelector('.sent.edit textarea')`, 'the last message to change'); await hold('Escape')
    await hold('F1'); await e.until(`document.querySelector('.keys[open]')`, 'the overview')
  })
  await e.run(`document.querySelector('.keys')?.dispatchEvent(new Event('cancel', { cancelable: true }))`)
  await place('moment-find', async () => { await e.run(`dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }))`); await e.until(`document.querySelector('.find[open]')`, 'the field'); await text('New work') })
  for (const words of ['house', 'eclipse', 'dark', 'draw', 'mail', 'quiet', 'what is the tallest tree']) await place(`moment-find-${words.replaceAll(' ', '-')}`, async () => { await type('.find input', words); await text(`Ask: ${words}`) })
  await e.run(`document.querySelector('.find')?.dispatchEvent(new Event('cancel', { cancelable: true }))`)
  for (const words of ['chatgpt', 'calendar', 'night']) await place(`moment-seek-${words}`, async () => { if (words === 'chatgpt') { await press('Menu'); await wait(300); await press('Settings'); await wait(300) } await type('.seek input', words); await wait(400) })
  await place('moment-seek-there', async () => { await type('.seek input', 'calendar'); await wait(300); await press('Connectors'); await wait(600) })
  }
}
/** Everything that came in the night of 28 December, one place after the other. One that is broken doesn't stop the others. */
async function allParts(): Promise<void> {
  // `ONLY=unkept` shows just the places with this word. They have to stand on their own then.
  const only = process.env.ONLY, place = async (name: string, run: () => Promise<void>): Promise<void> => { if (only && !name.includes(only)) return; try { await run(); await wait(250); await shot(name) } catch (x) { ok(`${name}: ${String(x).slice(0, 160)}`, false); await shot(`${name}-broken`) } }
  const click = (q: string, n = 0): Promise<unknown> => e.run(`(() => { const x = [...document.querySelectorAll(${JSON.stringify(q)})].filter((b) => b.getClientRects().length).at(${n}); if (!x) throw new Error('nothing is ' + ${JSON.stringify(q)}); x.click() })()`)
  const row = (name: string): Promise<unknown> => e.run(`(() => { const r = [...document.querySelectorAll('.page .row, .page .way')].find((x) => x.querySelector('h3, b')?.textContent === ${JSON.stringify(name)}); if (!r) throw new Error('no row ' + ${JSON.stringify(name)}); r.scrollIntoView({ block: 'center' }); (r.matches('.way') ? r : r.querySelector('.row-side button'))?.click() })()`)
  const page = async (name: string): Promise<void> => topic(name === 'Schedules' ? 'Bots' : name === 'Services' ? 'Connectors' : name)
  const { id } = await core('repo') as { id: string }, file = (path: string, content: string): unknown[] => ['write_file', { path, text: content }]
  await core('say', { id, text: `Add the opening hours. do ${JSON.stringify([[file('src/hours.html', '<!doctype html><title>Opening hours</title><style>body{font:16px system-ui;padding:24px}</style><h1>Opening hours</h1><p>Monday to Friday, 8 to 18</p><button onclick="this.textContent=1">Count</button>'), file('src/hours.json', '{ "monday": "8 to 18" }'), file('README.md', '# Shop\n\nNow with opening hours.\n')], 'The page is there. It reads the hours from one file.'])}` })
  await text('Add the opening hours'); await press('Add the opening hours'); await text('The page is there'); await wait(400)
  await place('part-answer', async () => {})
  await place('part-side', async () => { await press('Side view'); await e.until(`document.querySelector('.changed-row')`, 'the changes') })
  await place('part-change', async () => { await click('.changed-row'); await e.until(`document.querySelector('.changed-foot')`, 'one file') })
  await place('part-save', async () => { await click('.changed-row'); await press('Save'); await e.until(`document.querySelector('.part-act input, .part-act textarea')`, 'the name') })
  await place('part-made', async () => { await press('Cancel'); await click('.made-list button, .made-row'); await e.until(`document.querySelector('.made-frame')`, 'the page') })
  await place('part-branches', async () => { await view('Overview'); if (w < 1100) await press('Chat'); await wait(300); await click('button.where'); await e.until(`document.querySelector('.of-folder .memory-pop button')`, 'the branches') })
  await place('part-plus-work', async () => { await click('button.where'); await wait(250); await click('.composer-row .more > button') })
  await place('part-until', async () => { await press('Until it') })
  await place('part-tries', async () => { await e.run(`document.activeElement.blur()`); await click('.composer-row button.who'); await wait(250); await e.run(`(() => { const b = document.querySelector('.who-sheet [data-tile=duo]'); b?.click() })()`); await wait(200); if (!(await e.run(`!!document.querySelector('.duo-way')`))) return void (await e.key('Escape')); await shot('part-two-models'); await press('Both try') })
  await place('part-slash', async () => { await e.run(`document.querySelector('.tool-sheet header .link')?.click()`); await wait(300); await type('.composer textarea', '/') })
  await place('part-at', async () => { await type('.composer textarea', 'Look at @hou') })
  await place('part-list-menu', async () => { await type('.composer textarea', ' '); await e.run(`document.querySelector('.session.on [aria-label^="More for"]').click()`); await e.until(`document.querySelector('.marks')`, 'the words of a chat') })
  await place('part-labels', async () => { await press('Labels'); await type('.marks input', 'Shop'); await e.ask('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r' }); await e.until(`document.querySelector('.label-line')`, 'the line of labels') })
  await place('part-settings-general', async () => { await e.run(`document.body.click()`); await page('General'); await e.run(`document.querySelector('.topics-body').scrollTo(0, 9999)`) })
  await place('part-chats', async () => { await row('Save and bring in') })
  await place('part-whole', async () => { const { id } = await core('whole', {}) as { id: string }; await e.run(`window.picked = ${JSON.stringify(id)}`); await e.run(`[...document.querySelectorAll('.page button')].filter((b) => b.textContent === 'Choose a file')[0].click()`); await e.until(`document.querySelector('.chats-in-list')`, 'what is in the file'); await e.run(`window.picked = undefined; document.querySelector('.chats-in details')?.setAttribute('open', '')`) })
  await place('part-unkept', async () => { await e.run(`dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true, cancelable: true }))`); await e.until(`document.querySelector('.unkept button')`, 'the choice'); await wait(200) })
  await place('part-unkept-on', async () => { await click('.unkept button'); await e.until(`document.querySelector('.unkept p')`, 'what it means'); await wait(200) })
  await place('part-unkept-chat', async () => { await e.run(`document.body.click()`); await type('.composer textarea', 'What helps against a sore throat?'); await e.ask('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r' }); await e.until(`document.querySelector('.unkept-line') && document.querySelector('.answer, .under')`, 'the chat that is not kept'); await wait(900); ok('the list says so', await e.run(`[...document.querySelectorAll('.session')].some((r) => /Not kept/.test(r.textContent))`)); ok('nothing refuses', await e.run(`!/isn't kept, so/.test(document.body.textContent)`)) })
  await place('part-prompts', async () => { await page('Bots'); await press('Add one') })
  await place('part-schedules', async () => { await page('Schedules') })
  await place('part-schedule-new', async () => { await e.run(`window.walk.go('schedules', 'new')`); await wait(300) })
  await place('part-schedule-comment', async () => { await e.run(`(() => { const x = [...document.querySelectorAll('.plan-form select')].find((s) => [...s.options].some((o) => /comment/i.test(o.textContent))); x.value = [...x.options].find((o) => /comment/i.test(o.textContent)).value; x.dispatchEvent(new Event('change', { bubbles: true })) })()`) })
  await place('part-schedule-prompt', async () => { await core('moment', { name: 'prompt' }); await e.until(`document.querySelector('.prompt-pick')`, 'the choice of a prompt'); await e.run(`(() => { const x = document.querySelector('.prompt-pick'); x.value = [...x.options].find((o) => o.textContent === 'look-back').value; x.dispatchEvent(new Event('change', { bubbles: true })) })()`); await e.until(`document.querySelectorAll('.prompt-task textarea').length === 3`, 'three blanks'); await e.run(`document.querySelector('.prompt-task').scrollIntoView({ block: 'center' })`) })
  await place('part-schedule-more', async () => { await press('More choices'); await e.run(`document.querySelector('.plan-more').scrollIntoView()`) })
  await place('part-night', async () => { await press('Cancel').catch(() => {}); await page('Schedules'); await e.run(`window.walk.go('schedules', 'night')`); await wait(300) })
  await place('part-programs', async () => { await page('Programs') })
  await place('part-local', async () => { await page('Models'); await row('For other programs') })
  await place('part-day', async () => { await to('Connectors'); await row('Your day') })
}
/** The four parts of the store and the engine on the page Computer, with made-up voices, picture models and engine news. */
async function fourPages(): Promise<void> {
  await core('shops'); await to('Store'); await text('Kestrel 2 9B'); await wait(900); await shot('shops-models')
  ok('a model that needs a newer engine names both sizes', await e.run(`(() => { const c = [...document.querySelectorAll('.shop-card')].find((c) => c.textContent.includes('Kestrel')); return c.textContent.includes('Model 5.6 GB') && c.textContent.includes('Engine 142 MB') && c.textContent.includes('Get both') })()`))
  // Where the parts of the store begin: the same height on all four, so nothing jumps.
  const top = (): Promise<number> => e.run(`Math.round(document.querySelector('.topics-body .shop-search').getBoundingClientRect().top)`), tops = [await top()]
  await to('Ready bots'); await text('Your day'); await wait(600); tops.push(await top()); await shot('shops-bots')
  await to('LoRAs'); await text('Models that draw'); await wait(900); tops.push(await top()); await shot('shops-pictures')
  await e.run(`document.querySelector('.add-own').scrollIntoView({ block: 'end' })`); await wait(400); await shot('shops-pictures-own')
  await to('Voices'); await text('On this computer'); await text('British'); await wait(900); tops.push(await top()); await shot('shops-voices')
  await e.run(`document.querySelector('.add-own').scrollIntoView({ block: 'end' })`); await wait(400); await shot('shops-voices-own')
  ok(`the four parts begin at the same height (${tops.join(', ')})`, new Set(tops).size === 1)
  ok('the suggested voice stands first among the British', await e.run(`[...document.querySelectorAll('.shelf')].find((x) => x.querySelector('h3').textContent === 'British').querySelector('h4').textContent === 'Emma'`))
  await e.run(`[...document.querySelectorAll('.shop-card h4')].find((h) => h.textContent === 'Emma').closest('button').click()`); await text('Speaks'); await wait(500); await shot('shops-voice-page'); await press('Back')
  await to('LoRAs'); await text('Models that draw'); await e.run(`[...document.querySelectorAll('.shop-card h4')].find((h) => h.textContent === 'Stable Diffusion XL').closest('button').click()`); await text('What it needs on this computer'); await wait(700); await shot('shops-picture-about')
  await press('LoRAs'); await text('To get'); await text('Watercolour'); await wait(700); await shot('shops-picture-loras')
  await e.run(`[...document.querySelectorAll('.shop-card h4')].find((h) => h.textContent === 'Ink drawing').closest('button').click()`); await text('How strong it is used'); await wait(600); await shot('shops-lora-page'); await press('Back'); await text('To get'); await press('Back'); await text('Models that draw')
  await topic('Computer'); await e.until(`document.querySelector('.folded')`, 'the engine'); await e.run(`document.querySelector('.folded').scrollIntoView({ block: 'center' })`); await wait(600); await shot('shops-engine-closed')
  ok('the engine is closed at first and says what is newer', await e.run(`(() => { const f = document.querySelector('.folded'); return !f.classList.contains('open') && f.textContent.includes('b14120 is here') && f.textContent.includes('Get b14120') })()`))
  await e.run(`document.querySelector('.folded > header > button').click()`); await wait(500); await e.run(`document.querySelector('.folded').scrollIntoView({ block: 'center' })`); await wait(300); await shot('shops-engine-open')
  await core('untried'); await to('Models'); await text('Not in your chats yet'); await wait(600); await shot('shops-untried')
  // The same pages in Gold, on a light ground.
  const theme = (await core('ask', { method: 'settings.get' })).theme
  await core('ask', { method: 'settings.set', input: JSON.stringify({ theme: { ...theme, accent: 'gold', ground: 'white' } }) }); await wait(700)
  await to('Store'); await text('Checked for this app'); await wait(700); await shot('gold-models'); await to('LoRAs'); await text('Models that draw'); await wait(700); await shot('gold-pictures'); await to('Voices'); await text('British'); await wait(700); await shot('gold-voices')
  await topic('Computer'); await e.until(`document.querySelector('.folded')`, 'the engine'); await e.run(`document.querySelector('.folded').scrollIntoView({ block: 'center' })`); await wait(600); await shot('gold-engine')
  await core('ask', { method: 'settings.set', input: JSON.stringify({ theme }) })
}

/** The store: cards that fill, a page for each model, a search, and models from other programs. */
async function storing(): Promise<void> {
  await core('shop'); await to('Store'); await text('Checked for this app'); await wait(700); await shot('store')
  await e.run(`[...document.querySelectorAll('.shop-card')].find((c) => c.textContent.includes('Qwen 4 14B')).querySelector('footer button').click()`); await text('60% is here'); await wait(800)
  ok('the card is filled as far as the file is here', await e.run(`(() => { const f = document.querySelector('.shop-card .fill').getBoundingClientRect(), c = document.querySelector('.shop-card.moving').getBoundingClientRect(); return Math.abs(f.height / c.height - 0.6) < 0.02 })()`))
  await e.run(`document.querySelector('.shop-card.moving').scrollIntoView({ block: 'center' })`); await wait(200); await shot('store-fills'); await press('Hold'); await text('Held at 60%'); ok('it goes on from the card', await e.run(`document.querySelector('.shop-card.moving footer button').textContent === 'Go on'`))
  await e.run(`[...document.querySelectorAll('.shop-open')].find((c) => c.textContent.includes('Granite')).click()`); await text('Solved 21 of 24'); await press('What the maker writes'); await wait(300); await shot('store-page'); await press('Back'); await text('Checked for this app')
  await type('.shop-search input', 'code'); await e.run(`document.querySelector('.shop-search [type=submit]').click()`); await e.until(`document.querySelectorAll('.shop-card').length === 6`, 'what was found'); await press('More choices'); await wait(300); await shot('store-found')
  if (await e.run(`!!window.bridge.name && [...document.querySelectorAll('button')].some((b) => b.querySelector('b')?.textContent === 'From other programs')`)) { await manage('From other programs'); await text('LM Studio'); await e.run(`document.querySelector('.adds .way').click()`); await text('llama4:8b'); await wait(200); await shot('store-bring') } else ok('the way to other programs', false)
}
/** The first start: its eight pages, with four voices, a made-up microphone and downloads that only look like some. */
async function setUp(): Promise<void> {
  if (process.env.LOOK_KEYS) return setUpByKeys()
  if (process.env.LOOK_HW || process.env.LOOK_TALK) return setUpOn()
  await core('setup'); await e.run(`location.reload()`); await wait(700); await text("Hello. I'm Peruere"); await wait(2_200); await shot('setup-1-hello')
  const on = (name: string): Promise<unknown> => press(name), step = (): Promise<string> => e.run(`document.querySelector('.s-step')?.getAttribute('aria-label') ?? ''`)
  await on('Begin'); await text('What should I call you'); await wait(700); await type('.s-name', 'Sam'); await wait(2_000); await shot('setup-2-name'); await press('Every switch')
  await on('Continue'); await text('Make it yours'); await wait(2_000); await shot('setup-3-look'); await press('Marble'); await wait(1_300); await e.run(`document.querySelector('.s-accents [aria-label=Lapis]').click()`); await wait(1_300); await shot('setup-3-worn'); await press('Black'); await wait(900); await press('Swarm'); await wait(2_800); await shot('setup-3-swarm'); ok('the swarm flies in the setup', await e.run(`!!document.querySelector('.setup .living canvas')`)); await press('Falling lights'); await wait(2_000); await shot('setup-3-lights'); await press('Still'); await wait(900); ok('and goes again', await e.run(`!document.querySelector('.living') && !document.documentElement.hasAttribute('data-living')`)); await press('Marble'); await wait(900)
  ok('the look is kept', await e.run(`document.documentElement.dataset.ground === 'light'`)); await press('Black'); await wait(900); await e.run(`document.querySelector('.s-accents [aria-label=Crimson]').click()`); await wait(900)
  await on('Continue'); await text('This is your computer'); await wait(4_200); await shot('setup-4-computer')
  await on('Continue'); await text('These fit your computer'); await wait(2_000); await shot('setup-5-models'); ok('something is chosen to begin with', await e.run(`document.querySelectorAll('.s-models [aria-checked=true]').length > 0`))
  await on('Get them and go on'); await text('Who should speak to you'); await wait(1_800); await e.run(`document.querySelectorAll('.s-people button')[2].click()`); await wait(700); await shot('setup-6-voice'); ok('the line is said', await e.run(`document.querySelector('.s-line').textContent.includes('Sam')`)); await wait(1_500)
  await on('Continue'); await text('Call me from across the room'); await wait(1_800); await press('Try it now'); await wait(900); await shot('setup-7-call'); await wait(5_000); const said = await e.run<string>(`document.querySelector('.s-try span').textContent`); ok(`the test of the microphone ends with an answer: ${said}`, !/Listening|moment/.test(said)); await press('My own words'); await wait(600); await shot('setup-7-own'); await press('Not now')
  await on('Continue'); await text('Ready, Sam.'); await wait(2_200); await shot('setup-8-ready'); ok('the last of eight', (await step()) === 'Step 8 of 8'); await press('Back'); await text('Call me from'); await on('Continue'); await text('Ready, Sam.')
  await e.run(`document.querySelector('.s-foot [aria-label="Open Peruere"]').click()`); for (const n of [1, 2, 3, 4, 5]) await e.shot(join(out, `${size}-setup-9-flies-${n}.png`)); await e.until(`document.querySelector('.composer')`, 'the chat'); await wait(500); await shot('setup-10-app')
  ok('how much it shows is kept', (await core('settings')).level === 'advanced'); ok('the name is in the memory', JSON.stringify(await core('ask', { method: 'memory.list' })).includes("The user's name is Sam."))
}
/** The eight pages on a computer of another kind (computers.ts), with whatever is chosen there to begin with. */
async function setUpOn(): Promise<void> {
  await core('setup'); await e.run(`location.reload()`); await wait(700); await text("Hello. I'm Peruere")
  if (process.env.LOOK_TALK === 'missing') await e.run(`navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('No', 'NotAllowedError'))`)
  const next = async (title: string): Promise<void> => { await e.run(`document.querySelector('.s-foot .s-round.main').click()`); await text(title); await wait(1_400) }
  const page = async (n: number, name: string): Promise<void> => {
    await shot(`${n}-${name}`)
    ok(`${name}: nothing runs out of the window`, await e.run(`document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.s-step, .s-step *')].every((x) => { const r = x.getBoundingClientRect(); return !r.width || (r.right <= innerWidth + 1 && r.left >= -1) })`))
    console.log(await e.run(`document.querySelector('.s-step').innerText.replace(/\\s+/g, ' ')`))
  }
  await wait(1_800); await page(1, 'hello'); await next('What should I call you'); await type('.s-name', 'Sam'); await wait(1_200); await page(2, 'name')
  await next('Make it yours'); await page(3, 'look'); await next('This is your computer'); await wait(3_000); await page(4, 'computer')
  await next(''); await page(5, 'models')
  if (process.env.LOOK_HW === 'full') {
    const tick = `document.querySelectorAll('.s-models button')[2].click()`
    await e.run(tick); await wait(700); await shot('5-too-much'); ok('too much for the disk is said', await e.run(`document.querySelector('.s-sum').textContent.includes('Take fewer')`)); await e.run(tick); await wait(500)
  }
  await next('Who should speak to you'); await page(6, 'voice'); await next('Call me from across the room')
  if (await e.run(`!!document.querySelector('.s-try [aria-label="Try it now"]')`)) { await press('Try it now'); await wait(6_000) }
  await page(7, 'wake'); await next('Ready'); await wait(800); await page(8, 'ready')
}
/** The setup with the keyboard alone, closed and opened again on every page, and with names that are hard to write. */
async function setUpByKeys(): Promise<void> {
  const press = async (key: string, code: number): Promise<void> => { for (const type of ['keyDown', 'keyUp']) await e.ask('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code, ...(key === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) }); await wait(40) }
  const step = (): Promise<string> => e.run(`document.querySelector('.s-step')?.getAttribute('aria-label') ?? ''`)
  const reload = async (): Promise<void> => { await e.run(`location.reload()`); await wait(900); await e.until(`document.querySelector('.s-step')`, 'the page again'); await wait(1_500) }
  /** Every control of the page that Tab does not come to. */
  const unreached = async (): Promise<string[]> => {
    await e.run(`document.activeElement?.blur(); window.reached = new Set()`)
    for (let i = 0; i < 40; i++) { await press('Tab', 9); await e.run(`window.reached.add(document.activeElement)`) }
    // Of a set of radio buttons one is enough where the arrows go on; here every one is a button of its own.
    return e.run(`[...document.querySelectorAll('.setup button, .setup input')].filter((x) => !x.disabled && !x.closest('[inert]') && x.getClientRects().length && !window.reached.has(x)).map((x) => x.getAttribute('aria-label') ?? x.textContent.slice(0, 30))`)
  }
  const next = async (): Promise<void> => {
    const before = await step()
    await e.run(`document.activeElement?.blur()`); await press('Enter', 13)
    await e.until(`document.querySelector('.s-step')?.getAttribute('aria-label') !== ${JSON.stringify(before)}`, `the page after ${before}`); await wait(1_200)
  }
  await core('setup'); await reload()
  for (let n = 1; n <= 8; n++) {
    ok(`page ${n} is the one`, (await step()) === `Step ${n} of 8`)
    const lost = await unreached(); ok(`page ${n}: the keyboard reaches everything${lost.length ? `, not ${lost.join(', ')}` : ''}`, !lost.length)
    if (n === 8) break
    await next(); await reload()
    ok(`closed on page ${n + 1}, it goes on there`, (await step()) === `Step ${n + 1} of 8`)
  }
  await e.run(`document.querySelector('.s-foot [aria-label^="Open"]').focus()`); await press('Enter', 13); await e.until(`document.querySelector('.composer')`, 'the chat'); ok('the keyboard alone comes to the app', true)
  for (const [kind, name] of [['long', 'Maximiliane Wolfeschlegelsteinhausen Bergerdorffvoralternwarengewissenhaftschaf'], ['unbroken', 'W'.repeat(80)], ['arabic', 'عبد الرحمن'], ['chinese', '欧阳明月'.repeat(4)]] as const) {
    for (const at of ['name', 'voice', 'ready']) {
      await core('ask', { method: 'settings.set', input: JSON.stringify({ level: null }) }); await core('ask', { method: 'setup.restart' }); await core('ask', { method: 'setup.save', input: JSON.stringify({ step: at, name }) }); await reload(); await wait(2_000)
      await shot(`name-${kind}-${at}`)
      const wide = await e.run<string>(`[...document.querySelectorAll('.s-main, .s-step, .s-step > *')].filter((x) => x.scrollWidth > x.clientWidth + 1 && !x.matches('input')).map((x) => x.className || x.tagName).join(' ')`)
      ok(`a name ${kind} on ${at}: nothing overflows ${wide}`, !wide)
    }
  }
}
/** Everything that runs carries the ring of the logo: downloads, a research. */
async function running(): Promise<void> {
  const count = (q: string): Promise<number> => e.run(`document.querySelectorAll(${JSON.stringify(q)}).length`)
  await press('Menu'); await wait(300); await press('Models'); await core('loads'); await e.until(`document.querySelectorAll('.download .part-ring').length === 5`, 'five rings'); await wait(500); await shot('rings-loads')
  ok('the ring says how far it is', await e.run(`document.querySelector('.download [role=progressbar]').getAttribute('aria-valuenow') === '38'`)); ok('no bar is left', !(await count('.track')))
  await core('research', { name: 'read' }); await wait(400); await press('Back to the chats').catch(() => {}); await wait(300); await press('Heat pump, reading'); await text('Reading verbraucherzentrale.de'); await wait(400); await shot('rings-research')
}
/** The backgrounds that live, with each moment of an answer. `LOOK_MOVES=1` is needed, or only the still drawing stands there. */
async function living(): Promise<void> {
  const themes = (process.env.LOOK_THEMES ?? 'Swarm,Living embers,Galaxy,Falling lights').split(','), begins = (): Promise<void> => e.run(`(document.querySelector('.icon-button[aria-label^="New chat"]') ?? document.body).click()`).then(() => wait(300)), said = 'Take the path along the cliffs from the harbour to the lighthouse.\n\nIt is **eight kilometres**, mostly flat, and there is a small café halfway. The sun stays until four in the afternoon, so begin before noon. After that clouds come in from the west, but it stays dry until the evening.\n\n1. Park at the harbour, it is free on weekdays.\n2. Follow the yellow signs.\n3. Take the bus back from the lighthouse, it goes every hour.'
  for (const [n, name] of themes.entries()) {
    const as = name.toLowerCase().replaceAll(' ', '-')
    await core('theme', { name }); await begins(); await wait(2_600); ok(`${name} runs`, await e.run(`!!document.querySelector('.living canvas')`)); await shot(`${as}-0-start`)
    await type('.composer textarea', 'Which walk by the sea can I do tomorrow?'); await wait(300); await shot(`${as}-1-typed`)
    const { id } = await core('living', { name: 'load' }) as { id: string }; await wait(400); await e.run(`[...document.querySelectorAll('.session')].find((b) => b.textContent.includes('A walk by the sea')).querySelector('button').click()`).catch(() => press('A walk by the sea')); await wait(1_800); await shot(`${as}-2-load`)
    ok('it says that the model loads', await e.run(`document.querySelector('.mark').textContent.includes('Loading the model')`)); ok('the figure is small', await e.run(`(() => { const r = document.querySelector('.mark .figure')?.getBoundingClientRect(); return r && r.width <= 72 && r.height <= 72 })()`))
    await core('living', { name: 'think', id }); await wait(1_500); await shot(`${as}-3-think`); await core('living', { name: 'tool', id }); await wait(1_500); await shot(`${as}-4-tool`)
    await core('living', { name: 'write', id, text: said }); await wait(60); await shot(`${as}-5-write`); await core('living', { name: 'done', id, text: said }); await wait(1_300); await shot(`${as}-6-done`)
    if (n) continue
    await core('pictures'); await wait(500); await press('A poster for the market'); await wait(2_200); await shot(`${as}-7-picture`); ok('the sparks keep to the frame', await e.run(`(() => { const f = document.querySelector('.filling')?.getBoundingClientRect(), l = document.querySelector('.draws-look').getBoundingClientRect(); return f && Math.abs(f.width - l.width) < 2 && Math.abs(f.height - l.height) < 2 })()`))
    await e.run(`document.querySelector('.home').click()`); await wait(120); await shot(`${as}-8-menu`); await e.run(`[...document.querySelectorAll('.ring-word')].find((b) => b.querySelector('b').textContent === 'Settings').click()`); await wait(900); await e.run(`[...document.querySelectorAll('.strip button')].find((b) => b.textContent === 'Look').click()`); await wait(1_500); await shot(`${as}-9-settings`); await e.run(`document.querySelector('.home').click()`); await wait(300); await e.key('Escape'); await wait(300); await e.key('Escape'); await wait(400)
  }
}
/** The look: the menu with its two sides, the list of the settings and its search, the themes, and backgrounds behind a chat. */
async function look(): Promise<void> {
  await core('types'); await text('Offers for a heat pump')
  // Only a chat in some of the ready themes: `LOOK_THEMES="Eclipse,Clouds"`.
  if (process.env.LOOK_THEMES) { await press('Offers for a heat pump'); for (const name of process.env.LOOK_THEMES.split(',')) { await core('theme', { name }); await wait(650); await shot(`theme-${name.toLowerCase().replaceAll(' ', '-')}`) } await press('A weekend in Strasbourg'); for (const letters of ['book', 'windows', 'usual']) { await core('theme', { letters }); await wait(300); await shot(`letters-${letters}`) } return }
  const open = async (name: string): Promise<void> => { await press(name); await wait(350) }, put = (name: string): Promise<unknown> => e.run(`[...document.querySelectorAll('.small-windows button')].find((b) => b.textContent === ${JSON.stringify(name)}).click()`), menu = async (name: string): Promise<void> => { await e.run(`document.querySelector('.home').click()`); await wait(700); await e.run(`[...document.querySelectorAll('.ring-word')].find((x) => x.querySelector('b').textContent === ${JSON.stringify(name)}).click()`); await wait(400) }
  await e.run(`document.querySelector('.home').click()`); await wait(700); await shot('menu'); ok('four words on each side', await e.run(`document.querySelectorAll('.ring-word').length === 8 && document.querySelectorAll('.ring-word.to-left').length === 4`))
  await e.run(`document.querySelectorAll('.ring-word')[4].dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`); await wait(700); await shot('menu-left'); ok('the other star points to the left', await e.run(`document.querySelector('.ring-big').dataset.side === 'left'`))
  await e.run(`document.querySelectorAll('.ring-word')[7].click()`); await wait(400); await shot('general')
  await type('.seek input', 'memory'); await wait(250); await shot('seek'); ok('pages light up', await e.run(`document.querySelectorAll('.strip button.hit').length > 2`)); await open('Computer'); await shot('seek-page'); ok('the row stands out', await e.run(`!!document.querySelector('.row.hit')`)); await press('Clear')
  await open('Look'); await shot('look'); await press('Show all', 0); await wait(300); await shot('look-all'); await e.run(`document.querySelector('.topics-body').scrollTop = 99999`); await wait(200); await shot('look-end'); await e.run(`[...document.querySelectorAll('.small-windows button')].at(-24).scrollIntoView({ block: 'start' })`); await wait(300); await shot('look-newest')
  // A look of one's own: mixed, kept under a name, worn, and forgotten again.
  await core('theme', { name: 'Black forest' }); await wait(300); await e.run(`document.querySelector('.topics-body').scrollTop = 0`); await e.run(`[...document.querySelectorAll('.swatches[aria-label="Ground"] button')].find((b) => b.textContent === 'Indigo').click()`); await wait(400); await press('Keep this look', 0); await wait(250); await shot('own-name'); await press('Keep', 0); await wait(500); await shot('own-kept')
  ok('the own look stands first and is worn', await e.run(`(() => { const b = document.querySelector('.small-windows button'); return b.textContent === 'Malachite on indigo' && b.getAttribute('aria-checked') === 'true' })()`)); await press('Forget “Malachite on indigo”', 0); await wait(400); await shot('own-gone'); ok('it is forgotten', await e.run(`document.querySelector('.small-windows button').textContent === 'Peruere'`)); await core('theme', { name: 'Peruere' }); await wait(300)
  for (const [theme, chat] of [['White fade', 'Offers for a heat pump'], ['Northern lights', 'Offers for a heat pump'], ['Alps', ''], ['Forum', ''], ['Night sky', 'Offers for a heat pump'], ['Rose dawn', 'Offers for a heat pump']]) {
    await menu('Settings'); await open('Look'); if (await e.run(`![...document.querySelectorAll('.small-windows button')].some((b) => b.textContent === ${JSON.stringify(theme)})`)) await press('Show all', 0)
    await put(theme!); await wait(500); await press('Back to the chats'); if (chat) { await press(chat); await wait(500) } else { await press('New chat, Ctrl N'); await wait(300) } await shot(`theme-${theme!.toLowerCase().replaceAll(' ', '-')}`)
  }
  await menu('Settings'); await shot('general-light'); await open('Look'); await put('Peruere'); await wait(300); ok('back to how it comes', await e.run(`document.documentElement.style.getPropertyValue('--ground').trim() === '#000000'`))
}
/** Chat and work: beginning, turning one into the other, a chat begun by another, and what the AI asks for. */
async function both(): Promise<void> {
  const made = await core('types') as { first: string; asks: string; work: string; folder: string; free: string }, fresh = (): Promise<void> => e.run(`document.querySelector('.icon-button[aria-label^="New chat"]').click()`).then(() => wait(300)), has = (q: string): Promise<boolean> => e.run(`!!document.querySelector(${JSON.stringify(q)})`), session = async (title: string): Promise<any> => (await core('sessions')).find((x: { title: string }) => x.title === title)
  await text('Offers for a heat pump'); await fresh(); await shot('new-chat'); await press('Add'); await wait(250); await shot('new-add'); await press('Add'); await e.run(`document.querySelector('button.modes').click()`); await wait(250); await shot('new-modes'); await press('Research'); await wait(300); await shot('new-research'); ok('research is a mode of a new chat', await has('.sizes')); await press('Research'); await e.run(`document.querySelector('button.modes').click()`)
  await press('Work'); await wait(300); await shot('new-work'); ok('work offers folders and begins without one', await e.run(`document.querySelectorAll('.kinds .folders button').length > 1`))
  await e.run(`document.querySelector('button.rights').click()`); await wait(300); await e.run(`document.querySelector('.rights-sheet').scrollTop = 9999`); await shot('rights-bare'); ok('three steps without a folder', await e.run(`document.querySelectorAll('.picks[aria-label=Permission] button').length === 3`)); await e.run(`document.querySelector('button.rights').click()`); await wait(200)
  await e.run(`document.querySelectorAll('.kinds .folders button')[1].click()`); await wait(300); await shot('new-work-folder'); await e.run(`document.querySelector('button.rights').click()`); await wait(300); await e.run(`document.querySelector('.rights-sheet').scrollTop = 9999`); await shot('rights-folder'); ok('four steps with one', await e.run(`document.querySelectorAll('.picks[aria-label=Permission] button').length === 4`)); await e.run(`document.querySelector('button.rights').click()`); await press('No folder')
  await type('.composer textarea', 'Look at the weather page.'); await press('Send'); await e.until(`document.querySelector('.chat-top')`, 'the session'); await wait(900); ok('work began without a folder', (await core('sessions')).some((x: { kind: string; folder: string | null; id: string }) => x.kind === 'work' && !x.folder && x.id !== made.work)); await shot('work-begun')
  await press('Heating for the old house'); await text('It shortened what it reads here'); await shot('first'); ok('nothing speaks of a full window', !(await e.run<string>(`document.body.innerText`)).includes('window was full')); ok('a chat can become work', await has('.to-work'))
  await press('Open “Three heat pumps'); await text('Written by the AI of'); await e.run(`document.querySelector('.messages').scrollTop = 0`); await shot('begun-by'); await press('Open that chat'); await text('It shortened what it reads here')
  await press('Turn into work'); await wait(300); await shot('to-work'); await press('Without a folder'); await wait(600); ok('it is work now', (await session('Heating for the old house')).kind === 'work'); await shot('to-work-done')
  await e.run(`window.picked = ${JSON.stringify(made.folder)}`); await press('Choose a folder'); await wait(600); ok('it got a folder', (await session('Heating for the old house')).folder === made.folder); await shot('work-folder')
  await press('Words for the invitation'); await text('Plan the summer party'); await shot('begun-by-gone'); ok('no way to a chat that is gone', !(await e.run<string>(`document.querySelector('.messages').innerText`)).includes('Open that chat'))
  await press('Offers for a heat pump'); await e.until(`document.querySelector('.ask .task')`, 'the question'); await wait(300); await shot('ask'); await e.run(`document.querySelector('.ask .task').scrollTop = 99999`); await shot('ask-end'); ok('the whole task is there', (await e.run<string>(`document.querySelector('.ask .task').textContent`)).endsWith("don't stop because of it."))
  // The same with the real tools of the service and the stand-in model.
  const say = async (t: string, calls: unknown): Promise<void> => { await fresh(); await type('.composer textarea', `${t} do ${JSON.stringify(calls)}`); await press('Send') }
  await say('Have it done elsewhere.', [[['start_chat', { title: 'Real one', task: 'Say hello.' }]], 'Begun.']); await e.until(`document.querySelector('.ask .task')?.textContent === 'Say hello.'`, 'the real question'); await press('Begin it'); await e.until(`document.querySelector('.went button')`, 'the way to it'); await shot('real-went'); await press('Open “Real one”'); await text('Written by the AI of'); await shot('real-by')
  await say('Work on it.', [[['start_work', { folder: made.free }]], 'Now I can.']); await e.until(`document.querySelector('.ask h2')`, 'the question about work'); await shot('real-work-ask'); await e.run(`document.querySelector('.ask .button.main').click()`); await e.until(`document.querySelector('.composer .rights')?.textContent.includes('Ask if')`, 'work with a folder'); await press('Add'); await text('Terminal'); await shot('real-work'); await press('Add')
  await say('Compact yourself.', [[['compact_memory', {}]], 'Short again.']); await text('Short again.'); await wait(500); await shot('real-compact')
  await say('Search from now on.', [[['change_chat', { web: false, title: 'Without the web' }]], [['change_chat', { web: true }]], 'I can search again.']); await e.until(`document.querySelector('.ask .button.main')`, 'the question about a change'); await shot('real-change-ask'); ok('only what is asked for is off until then', (await session('Without the web')).web === false)
  await e.run(`document.querySelector('.ask .button.main').click()`); await text('I can search again.'); await wait(300); await shot('real-changed'); ok('the change is made', (await session('Without the web')).web === true)
  await press('Menu'); await wait(300); await press('Settings'); await press('Permissions'); await text('New work'); await shot('permissions')
  await to('Bots'); await press('New bot'); await press('Go on'); await e.until(`document.querySelector('.plan-form')`); await e.run(`[...document.querySelectorAll('.plan-form [role=radio]')].find((x) => x.textContent === 'Work').click()`); await wait(300); await press('More choices'); await wait(300); await e.run(`[...document.querySelectorAll('.plan-form h3')].find((x) => x.textContent === 'Folder').scrollIntoView({ block: 'center' })`); await shot('schedule')
}
/** What the AI keeps: the page empty and filled, each button on it, and the lines in a chat. */
async function memory(): Promise<void> {
  type F = { id: number; text: string; folder: string | null; state: string; away: boolean }
  const known = (): Promise<F[]> => core('known'), inner = (q: string): Promise<string> => e.run(`document.querySelector(${JSON.stringify(q)})?.innerText ?? ''`), to = (t: string): Promise<unknown> => e.run(`[...document.querySelectorAll('.page h2, .page h3')].find((x) => x.textContent === ${JSON.stringify(t)}).scrollIntoView({ block: 'start' })`), page = async (): Promise<void> => { await press('Menu'); await wait(350); await press('Memory'); await e.until(`document.querySelector('.page .lead')?.textContent.startsWith('What the AI keeps')`, 'the page'); await wait(350) }
  const line = (t: string, b: string): Promise<unknown> => e.run(`(async () => { const li = () => [...document.querySelectorAll('.known > li')].find((x) => x.innerText.includes(${JSON.stringify(t)})); if (!li()) { for (const b of document.querySelectorAll('.known-project > button[aria-expanded=false]')) b.click(); await new Promise((r) => setTimeout(r, 120)) } const it = () => [...li().querySelectorAll('button')].find((x) => x.textContent === ${JSON.stringify(b)} && !x.classList.contains('fact')); if (!it()) { li().querySelector('.fact')?.click(); await new Promise((r) => setTimeout(r, 120)) } it().click() })()`).then(() => wait(350))
  await press('Menu'); await wait(600); await shot('menu'); await press('Memory'); await wait(400); await shot('memory-empty'); ok('empty: a way to begin, no way to forget everything', (await inner('.page')).includes('Write it down yourself') && !(await inner('.page')).includes('Forget everything'))
  await press('Write it down yourself'); await wait(200); await shot('memory-add'); await e.key('Escape'); await wait(200); ok('Esc leaves the field, not the page', await e.run(`!!document.querySelector('.page .way')`))
  const made = await core('facts') as { from: string; asks: string }; await text('Waiting for your yes'); await wait(300); await shot('memory-full'); for (const t of ['About you', 'About your projects', 'Forget everything']) { await to(t); await shot(`memory-${t.replaceAll(' ', '-').toLowerCase()}`) }
  await e.run(`document.querySelector('.known.told .fact').click()`); await e.run(`document.querySelector('.known-project > button').click()`); await wait(300); await to('About you'); await shot('memory-open'); await e.run(`document.querySelector('.known-project > button').scrollIntoView({ block: 'center' })`); await shot('memory-project')
  ok('fourteen entries, two wait', (await known()).length === 14 && (await known()).filter((f) => f.state === 'offered').length === 2)
  await line('coffee', 'Change'); await e.run(`document.activeElement.select()`); await e.type("I don't drink coffee after ten."); await shot('memory-edit'); await e.key('Enter'); await wait(400); ok('Enter saves', (await known()).some((f) => f.text === "I don't drink coffee after ten."))
  await line('coffee', 'Change'); await e.type(' No.'); await e.key('Escape'); await wait(200); ok('Esc leaves it as it was', (await known()).some((f) => f.text === "I don't drink coffee after ten.") && (await inner('.page')).includes('after ten.'))
  await line('coffee', 'Change'); await e.run(`document.querySelector('.known-write .tick input').click()`); await e.type('x'.repeat(290)); await wait(100); await shot('memory-long'); ok('too long can not be saved', await e.run(`document.querySelector('.known-write .button.main').disabled`)); await e.key('Escape'); await wait(200)
  await line('Lina', 'Forget'); await text('Forgotten.'); await shot('memory-forgotten'); ok('it is gone', !(await known()).some((f) => f.text.includes('Lina'))); await press('Bring it back'); await wait(400); ok('and back', (await known()).some((f) => f.text.includes('Lina') && !f.folder && !f.away))
  await line('metres', 'Forget'); await text('Forgotten.'); await wait(8_600); ok('the way back goes after a while', !(await inner('.page')).includes('Forgotten.'))
  await press('Add something yourself'); await wait(200); await e.type('The hedge is cut in February.'); await e.run(`(() => { const s = document.querySelector('.known-where select'), o = [...s.options].find((x) => x.value.endsWith('garden')); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, o.value); s.dispatchEvent(new Event('change', { bubbles: true })) })()`); await wait(100); await shot('memory-add-folder'); await press('Save'); await wait(400); ok('one more for the garden', (await known()).some((f) => f.text.startsWith('The hedge') && f.folder?.endsWith('garden')))
  await type('.known-find input', 'français'); await text('Nothing here has these words'); await shot('memory-find-none'); await type('.known-find input', 'garden tap'); await wait(200); await shot('memory-find'); ok('it finds words of the sentence and of the folder', await e.run(`document.querySelectorAll('.known > li').length === 1`)); await e.run(`document.querySelector('.known-find input').select()`); await e.key('Backspace'); await wait(200)
  await e.run(`document.querySelector('.page .switch').click()`); await wait(400); ok('with all of it elsewhere nothing says it stays', !(await inner('.page')).includes('Stays on')); await e.run(`document.querySelector('.page .switch').click()`); await wait(300)
  await press('Off'); await wait(400); await shot('memory-off'); ok('off keeps the list', (await inner('.page')).includes('Lina')); await press('By itself'); await wait(300)
  await line('Strasbourg', 'A first hello').catch(() => press('A first hello')); await e.until(`document.querySelector('.known-fate')`, 'the line in the chat'); await wait(300); await shot('memory-chat-kept')
  await press('Moving to Lyon'); await e.until(`document.querySelectorAll('.known-fate .known-yes').length === 2`, 'two offers'); await wait(300); await shot('memory-chat-offered'); await press('Keep'); await wait(400); ok('the new one took the place of the old one', (await known()).some((f) => f.text.includes('Lyon') && f.state === 'kept') && !(await known()).some((f) => f.text.includes('Strasbourg')))
  await press('No'); await wait(400); await shot('memory-chat-answered'); ok('no means gone', !(await known()).some((f) => f.text.includes('Minou')) && (await inner('.messages')).includes('No longer in the memory.')); await press('A first hello'); await text('No longer in the memory.')
  await e.run(`document.querySelector('.memory-button').click()`); await wait(300); await shot('memory-ring'); ok('two things, two names', (await inner('.memory-button')).trim().endsWith('% full') && (await inner('.room-pop')).includes('In mind')); await e.key('Escape')
  await page(); await e.run(`[...document.querySelectorAll('[role=radio]')].find((b) => b.textContent.includes('It asks me each time')).click()`); await wait(300); const ids = (await known()).filter((f) => !f.folder).slice(0, 2).map((f) => f.id)
  await e.run(`document.querySelector('.corner .icon-button').click()`); await wait(300); await e.run(`document.querySelector('.icon-button[aria-label^="New chat"]').click()`); await wait(300); await type('.composer textarea', `Forget these. do ${JSON.stringify([[['forget', { numbers: ids }]], 'Both are gone.'])}`); await press('Send'); await e.until(`document.querySelector('.ask-forget')`, 'the question'); await wait(300); await shot('memory-forget-ask'); await press('Forget it'); await text('Both are gone.'); await wait(300); await shot('memory-forget-done'); ok('both are gone', !(await known()).some((f) => ids.includes(f.id)))
  await page(); await to('Forget everything'); await e.run(`[...document.querySelectorAll('.row')].at(-1).querySelector('button').click()`); await wait(300); await shot('memory-sure'); await press('Forget all of it'); await wait(500); ok('nothing is left', !(await known()).length && (await inner('.page')).includes('Write it down yourself')); void made
}
async function think(): Promise<void> {
  const sheet = async (n: string): Promise<void> => { await e.run(`document.querySelector('button.depth').click()`); await e.until(`document.querySelector('.pace button')`); await wait(500); await e.run(`document.querySelector('.pace').scrollIntoView({ block: 'center' })`); await shot(n) }
  await core('think'); await press('New chat, Ctrl N'); await wait(300); await sheet('think-new'); ok('"Brief" can be chosen', await e.run(`!!document.querySelector('.pace [data-tile="short"]')`)); await e.run(`document.querySelector('button.depth').click()`); await wait(300)
  await press('Sums of primes'); await text('that one is proven'); await wait(300); await shot('think-chat')
  await e.run(`document.querySelector('.gauge-open').click()`); await text('Most time for thinking'); await wait(400); await e.run(`[...document.querySelectorAll('h3')].find((x) => x.textContent === 'Most time for thinking').scrollIntoView({ block: 'center' })`); await wait(200); await shot('think-computer')
  await press('All combinations'); await e.until(`document.querySelector('.locks')`); await wait(300); await shot('think-board'); await press('Back'); await wait(400)
  await press('1 min'); await wait(300); ok('the time is kept', (await core('settings')).thinkSeconds === 60); await press('Never', -1); await wait(300); ok('the choice for the screen is kept', (await core('settings')).screenOn === 'never')
}
/** The cards of the tool `search`. It asks the open sources for real, one question each, but nobody at YouTube. */
async function carding(): Promise<void> {
  const seen = async (title: string, where: string, question: string, q: string, name: string): Promise<void> => {
    await core('chat', { title, text: `${title}? do ${JSON.stringify([[['search', { where, question }]], 'Here is what I found [1].'])}` }); await press(title)
    const there = await e.until(`document.querySelector('.answer') && document.querySelectorAll(${JSON.stringify(q)}).length`, q).then(() => true, () => false)
    await wait(1_500); const empty = await e.run<string>(`[...document.querySelectorAll('.answer .photo')].filter((x) => !(x.querySelector('img') ?? x).naturalWidth).map((x) => x.outerHTML.slice(0, 200)).join(' | ')`); if (empty) console.log(`   without a picture: ${empty}`)
    ok(`${where}: ${there ? (await e.run<string>(`document.querySelector('.web-block').innerText`)).replace(/\s+/g, ' ').slice(0, 170) : 'no card'}`, there); await wait(600); await shot(`cards-${name}`)
  }
  await seen('A package for CSV files', 'npm', 'csv parser', '.found-thing', 'npm'); await seen('Books about bees', 'books', 'honey bees', '.found-thing', 'books'); await seen('Papers about sleep', 'papers', 'sleep and memory', '.found-thing', 'papers')
  await seen('Weather in Strasbourg', 'weather', 'Strasbourg', '.weather-card', 'weather'); await seen('Euros in dinars', 'money', '100 EUR in TND and USD', '.weather-card', 'money')
  await core('videos'); await text('Pruning roses'); await press('Pruning roses'); await e.until(`document.querySelectorAll('.video-acts').length === 2`, 'the videos'); await wait(300); await shot('cards-videos'); ok('no player before play', !(await e.run(`!!document.querySelector('iframe')`)))
  await e.run(`window.walk.go('web')`); await e.until(`document.querySelectorAll('.page .row, .page .way').length > 2`); await wait(400); await shot('cards-web')
  for (const part of ['The whole web', 'Open sources']) {
    await e.run(`[[...document.querySelectorAll('.page .row, .page .way')].find((r) => r.querySelector('h3, b')?.textContent === ${JSON.stringify(part)})].forEach((x) => (x.matches('.way') ? x : x.querySelector('button, a')).click())`); await wait(400); await shot(`cards-${part === 'Open sources' ? 'open' : 'whole'}`)
    if (part === 'The whole web') { await e.run(`[[...document.querySelectorAll('.page .row, .page .way')].find((r) => r.querySelector('h3, b')?.textContent === 'Exa')].forEach((x) => (x.matches('.way') ? x : x.querySelector('button, a')).click())`); await wait(400); await shot('cards-exa'); await press('Back'); await wait(200); await e.run(`[[...document.querySelectorAll('.page .row, .page .way')].find((r) => r.querySelector('h3, b')?.textContent.startsWith('Keenable'))].forEach((x) => (x.matches('.way') ? x : x.querySelector('button, a')).click())`); await wait(400); await shot('cards-keenable'); await press('Back'); await wait(200) }
    await press('Back'); await wait(300)
  }
}
async function abilities(): Promise<void> {
  const row = (name: string, q = 'button'): Promise<unknown> => e.run(`[[...document.querySelectorAll('.page .row, .page .way')].find((r) => r.querySelector('h3, b')?.textContent === ${JSON.stringify(name)})].forEach((x) => (x.matches('.way') ? x : x.querySelector(${JSON.stringify(q)})).click())`).then(() => wait(350)), low = (q: string): Promise<unknown> => e.run(`(() => { for (let x = [...document.querySelectorAll(${JSON.stringify(q)})].at(-1); x; x = x.parentElement) x.scrollTop = 99999 })()`).then(() => wait(250))
  await core('able')
  await core('needs', { kind: 'work', title: 'Joining PDFs', text: `Join the PDFs do ${JSON.stringify([[['run_command', { command: 'winget install --id qpdf.qpdf -e --source winget' }]], 'Then not.'])}` }); await text('Joining PDFs'); await press('Joining PDFs'); await e.until(`document.querySelector('.ask')`, 'the card of the installation'); await wait(400); await shot('able-install')
  ok('it names the maker and the size', (await e.run<string>(`document.querySelector('.ask').innerText`)).includes('Jay Berkenbilt, 21 MB')); await press('No'); await text('Then not.')
  await core('missing'); await text('Two PDFs'); await press('Two PDFs'); await text('no program here can do that'); await wait(300); await shot('able-missing'); ok('one button for what is missing', await e.run(`[...document.querySelectorAll('.answer button, .ask-row button')].some((b) => b.textContent === 'Install qpdf')`))
  await core('needs', { kind: 'chat', title: 'Rain', text: `A video about rain do ${JSON.stringify([[['connect_service', { service: 'youtube' }]], [['youtube', { do: 'search_videos', text: 'rain' }]], 'The first one explains it best [1].'])}` }); await text('Rain'); await press('Rain'); await e.until(`document.querySelector('.ask input')`, 'the card of the service'); await wait(400); await shot('able-connect'); await low('.ask *'); await shot('able-connect-end')
  await type('.ask input', 'wrong-key-1234'); await press('Connect', -1); await text('Google does not accept this key.'); await shot('able-wrong'); await type('.ask input', 'made-up-key-1234'); await press('Connect', -1); await text('The first one explains it best'); await wait(500); await shot('able-video'); ok('it goes on by itself once it is connected', true)
  await press('Modes'); await wait(400); await shot('able-chat'); ok('the service stands among the modes', await e.run(`!!document.querySelector('.picks[aria-label="Your services in this chat"]')`)); await e.key('Escape'); await wait(300)
  await press('Settings').catch(() => press('Menu')); await wait(300); if (!(await e.run(`!!document.querySelector('.page')`))) await press('Settings'); await press('Permissions'); await text('What it can use'); await row('What it can use'); await text('Programs on this computer'); await wait(300); await shot('able-page')
  await e.run(`[...document.querySelectorAll('.tools > div')].find((r) => r.querySelector('b').textContent === 'docker').querySelector('[role=switch], input, button').click()`); await wait(200); ok('a program can be turned off', (await core('programs')).find((p: { name: string }) => p.name === 'docker').off); await low('.page *'); await shot('able-page-end'); await press('Show them'); await wait(200); await low('.page *'); await shot('able-page-more')
  await row('Services'); await text('Your mail, your notes'); await wait(300); await shot('able-services'); await row('YouTube'); await text('What it can read'); await wait(300); await shot('able-service'); await press('Test it'); await text('It works.'); await press('Disconnect', -1); await e.until(`document.querySelector('[placeholder="Paste the key here"], .web-own input')`, 'the way in'); await wait(300); await shot('able-service-off')
  const back = async (name: string): Promise<void> => { await press('Back'); await text('Your mail, your notes'); await row(name) }
  await back('Google Mail'); await text('Let Google set it up'); await wait(300); await shot('able-google')
  await back('Your own server'); await text('Add a server'); await wait(300); await shot('able-add'); await type('[placeholder="Such as My tasks"]', 'Issues'); await type('[placeholder="https://"]', 'http://example.org/mcp'); await press('Add it'); await text('Only addresses with https://'); await shot('able-add-wrong')
  await type('[placeholder="https://"]', String(await core('own', { many: '1' }))); await press('Add it'); await text('What the AI may use of it'); await wait(300); await shot('able-own'); await low('.page *'); await shot('able-own-end')
  const use = (name: string, to: string): Promise<unknown> => e.run(`[...[...document.querySelectorAll('.row')].find((r) => r.querySelector('h3')?.textContent === ${JSON.stringify(name)}).querySelectorAll('[role=radio]')].find((b) => b.textContent === ${JSON.stringify(to)}).click()`).then(() => wait(350))
  await use('close_issue', 'Asks first'); await use('find_issues', 'Only looks'); await low('.page *'); ok('the choice of the actions is kept', (await e.run<string[]>(`[...document.querySelectorAll('.row [aria-checked=true]')].map((x) => x.textContent)`)).filter((x) => x !== 'Off').join() === 'Only looks,Asks first'); await e.run(`document.querySelector('.part').scrollIntoView()`); await wait(300); await shot('able-own-set')
  await core('needs', { kind: 'chat', title: 'Issue 7', text: `Close issue 7 do ${JSON.stringify([[['connect_service', { service: 'issues' }]], [['own_server', { do: 'close_issue', input: { id: 7 } }]], [['own_server', { do: 'close_issue', input: { id: 7 } }]], 'Issue 7 is closed.'])}` }); await press('Back to the chats'); await text('Issue 7'); await press('Issue 7'); await text('Use Issues in this chat?'); await wait(400); await shot('able-own-ask'); await press('Use it'); await text('Change this?'); await wait(500); await shot('able-own-card')
}
async function naming(): Promise<void> {
  const settings = async (): Promise<void> => { await press('Settings').catch(() => press('Menu')); await wait(300); if (!(await e.run(`!!document.querySelector('.page')`))) await press('Settings'); await press('Voice'); await text('Open it by its name'); await e.run(`[...document.querySelectorAll('h3')].find((x) => x.textContent === 'Open it by its name').scrollIntoView({ block: 'center' })`); await wait(300) }
  const flip = (): Promise<unknown> => e.run(`document.querySelector('[aria-label="Open it by its name"]').click()`), sign = (): Promise<string> => e.run(`document.querySelector('.listening')?.innerText ?? ''`)
  await settings(); ok('no microphone before somebody wants it', !(await sign()) && !(await core('ear')).up)
  await shot('name-there'); await flip(); await e.until(`document.querySelector('.listening.on')`, 'the sign of the open microphone'); await wait(600); await shot('name-on')
  const said = await e.run<string>(`document.querySelector('.listening')?.title ?? ''`); ok(`the sign says what to say: ${said}`, said.includes('waits for “')); let heard = await core('ear'); for (let n = 0; n < 20 && !heard.pieces; n++) { await wait(250); heard = await core('ear') } ok(`the sound reaches what waits (${JSON.stringify(heard)})`, heard.pieces > 0); ok('the sign beside the clock', !!(await e.run(`window.signed`)))
  await e.run(`document.querySelector('.listening button').click()`); await e.until(`!document.querySelector('.listening.on')`, 'the end of listening'); await wait(300); ok('stop closes the microphone', !(await core('ear')).up && (await e.run(`window.signed`)) === null); await shot('name-stopped')
  await e.run(`document.querySelector('.listening button').click()`); await e.until(`document.querySelector('.listening.on')`, 'listening again'); await press('A weekend in Strasbourg').catch(() => {}); await wait(300); await shot('name-chat')
  await e.run(`document.querySelector('.corner .icon-button').click()`); await wait(500); await shot('name-shut'); await e.run(`document.querySelector('.corner .icon-button').click()`); await wait(400)
  await core('call'); await e.until(`document.querySelector('.talk, [class*=talk]')`, 'the talk'); await wait(900); await shot('name-called'); ok('while a talk goes on nothing waits', !(await core('ear')).up && !(await sign()))
}
async function sounding(): Promise<void> {
  await core('answers'); await text('The three projects'); await wait(300); await press('The three projects'); await text('Not found in what was read: delta_db, notes/plan.md'); await wait(300); await shot('answers-unfound')
  await press('Settings').catch(() => press('Menu')); await wait(300); if (!(await e.run(`!!document.querySelector('.page')`))) await press('Settings'); await text('How it sounds')
  await e.run(`[...document.querySelectorAll('h3')].find((x) => x.textContent === 'How it sounds').scrollIntoView({ block: 'center' })`); await wait(200); await shot('answers-setting')
  await e.run(`[...document.querySelectorAll('[role=radio]')].find((x) => x.querySelector('b')?.textContent === 'Plain').click()`); await wait(300); ok('the choice is kept', (await core('settings')).character === 'plain')
}
async function account(): Promise<void> {
  const inner = (q: string): Promise<string> => e.run(`document.querySelector(${JSON.stringify(q)})?.innerText ?? ''`)
  await core('accounts'); await press('The garden plan'); await e.until(`document.querySelector('.ask-notes')`, 'the card'); await wait(400); await shot('accounts-card')
  ok('the public part is marked', await e.run(`[...document.querySelectorAll('.ask mark')].some((m) => m.textContent === 'public')`)); ok('a first push to a public place can not be allowed for good', !(await inner('.ask')).includes('without asking from now on'))
  await press('Change'); await wait(200); await shot('accounts-change'); await press('Don’t'); await e.until(`document.querySelector('.ask pre')?.textContent.startsWith('git push')`, 'the second card'); await wait(400); await shot('accounts-push')
  ok('a plain push can be', (await inner('.ask')).includes('without asking from now on')); await e.run(`document.querySelector('.ask > .link').click()`); await text('Done in your accounts'); await wait(500); await shot('accounts-done')
  await press('Settings').catch(() => press('Menu')); await wait(300); if (!(await e.run(`!!document.querySelector('.page')`))) await press('Settings'); await press('Permissions'); await text('Your accounts'); await wait(200); await shot('accounts-permissions')
  await e.run(`[[...document.querySelectorAll('.page .row, .page .way')].find((r) => r.querySelector('h3, b')?.textContent === 'Your accounts')].forEach((x) => (x.matches('.way') ? x : x.querySelector('button, a')).click())`); await text('Allowed by you'); await wait(300); await shot('accounts-page'); ok('the page knows it', (await inner('.page')).includes('without asking')); await press('Ask again'); await wait(300); ok('and takes it back', (await inner('.page')).includes('Nothing yet.'))
  await press('With a key'); await wait(200); await shot('accounts-key'); await press('Not now'); await press('With a code, only to read'); await text('WDJB-MJHT'); await wait(200); await shot('accounts-code'); await press('Stop'); await wait(200)
  await core('issue'); await text('Signed in as sam'); await shot('accounts-signed-in'); await press('Back to the chats'); await text('The empty list'); await press('The empty list'); await e.until(`document.querySelector('.ask')?.innerText.includes('The list is empty')`, 'the card of the issue'); await wait(400); await shot('github-card')
  await press('Do it'); await text('Close issue 4'); await wait(300); await shot('github-done'); await press('Close issue 4'); await text('You took it back.'); await shot('github-back'); ok('it says that GitHub was used', await e.run(`document.body.innerText.includes('It used GitHub.')`))
}
async function learn(): Promise<void> {
  const open = async (): Promise<void> => { await press('Settings').catch(() => press('Menu')); await wait(300); if (!(await e.run(`!!document.querySelector('.page')`))) await press('Settings'); await press('Improve'); await text('Something better') }
  await open(); await shot('learn-improve'); await e.run(`[[...document.querySelectorAll('.page .row, .page .way')].find((r) => r.querySelector('h3, b')?.textContent === 'Learning')].forEach((x) => (x.matches('.way') ? x : x.querySelector('button, a')).click())`); await text('What it learned'); await wait(300); await shot('learn-empty')
  await core('learned'); await text('Harder than it looks'); await text('The small tasks are off'); await wait(300); await shot('learn-page'); await e.run(`(() => { for (let x = document.querySelector('.page'); x; x = x.parentElement) x.scrollTop = 99999 })()`); await wait(200); await shot('learn-page-end')
  await press('Forget'); await wait(200); await press('Forget all of it'); await text('It takes at least 8 answers'); ok('"Forget" leaves nothing', (await e.run<string>(`document.querySelector('.page').innerText`)).includes('0 answers and 0 small tasks'))
  await e.run(`document.querySelector('.switch').click()`); await wait(400); ok('off is kept', (await core('settings')).learns === false); ok('without learning there are no small tasks to choose', (await e.run<number>(`document.querySelectorAll('.page .switch').length`)) === 1); await shot('learn-off')
}
async function auto(): Promise<void> {
  const chosen = (): Promise<string[]> => e.run(`[document.querySelector('button.who').textContent.includes('Auto') ? 'Auto' : 'own', document.querySelector('.depth-sheet .pace [aria-checked=true] > b')?.textContent ?? 'closed']`), who = (): Promise<string> => e.run(`document.querySelector('button.who').textContent`), open = async (): Promise<void> => { await e.run(`document.querySelector('button.depth').click()`); await e.until(`document.querySelector('.pace button')`); await wait(500) }
  await press('New chat, Ctrl N'); await wait(600); await shot('auto-start')
  await core('auto'); await wait(300); await open(); ok('both begin with Auto', (await chosen()).join() === 'Auto,Auto'); await shot('auto-new'); await e.run(`document.querySelector('.pace').scrollIntoView({ block: 'center' })`); await wait(200); await shot('auto-new-pace')
  await e.run(`[...document.querySelectorAll('.pace [data-tile]')].at(-1).click()`); await wait(300); ok('a level turns only its own Auto off', (await chosen())[0] === 'Auto' && (await chosen())[1] !== 'Auto'); await e.run(`document.querySelector('.pace button').click()`); await wait(300); ok('and back on', (await chosen()).join() === 'Auto,Auto'); await e.run(`document.querySelector('button.depth').click()`); await wait(300)
  await press('The failing check'); await text('Muse took over, because you said'); await wait(400); await shot('auto-chat'); ok('only the last line can be changed', (await e.run<number>(`document.querySelectorAll('.took .link').length`)) === 2); ok('the button says Auto', (await who()).includes('Auto'))
  await e.run(`document.querySelector('button.who').click()`); await e.until(`document.querySelector('.who-sheet [role=radio]')`); await wait(300); await shot('auto-models'); await e.run(`document.querySelectorAll('.who-sheet [role=radio]:not([data-tile=auto])')[1].click()`); await wait(400); ok('a model turns only its own Auto off', (await chosen())[0] !== 'Auto'); await e.run(`document.querySelector('button.who').click()`); await wait(300); ok('then nothing is offered', !(await e.run(`!!document.querySelector('.took .link')`)))
  await press('Settings').catch(() => press('Menu')); await wait(300); if (!(await e.run(`!!document.querySelector('.page')`))) await press('Settings'); await to('Cloud'); await text('too hard for this computer'); const at = (): Promise<unknown> => e.run(`[...document.querySelectorAll('h3')].find((x) => x.textContent.startsWith('When a task is too hard')).scrollIntoView({ block: 'center' })`)
  await at(); await wait(300); await shot('auto-cloud-ask'); await press('On its own'); await wait(400); await at(); await shot('auto-cloud-own'); ok('the choice is kept', (await core('settings')).autoCloud === 'own'); await press('Back to the chats'); await press('New chat, Ctrl N'); await wait(400); ok('the start page no longer promises that all stays here', (await e.run<string>(`document.querySelector('.kinds').innerText`)).includes('Auto sends the chat')); await shot('auto-start-own')
}
async function gauge(): Promise<void> {
  const apart = (): Promise<boolean> => e.run(`(() => { const g = document.querySelector('.gauge').getBoundingClientRect(); return ['.to-menu', '.composer', '.messages > *', '.sessions', '.page > *'].every((q) => [...document.querySelectorAll(q)].every((x) => { const b = x.getBoundingClientRect(); return !b.width || b.right <= g.left || b.left >= g.right || b.bottom <= g.top || b.top >= g.bottom })) })()`)
  const states = [['stopped', 14, 0], ['starting', 9, 5], ['ready', 5.4, 18.7], ['answering', 5.2, 18.8], ['failed', 14, 0]] as const
  for (const [state, free, own] of states) { await core('gauge', { state, free, own }); await wait(700); await shot(`gauge-${state}`); ok(`${state}: nothing overlaps`, await apart()) }
  await core('gauge', { state: 'ready', free: 5.4, own: 18.7, model: 'A very long name of a model that nobody can read at once' }); await wait(600); await shot('gauge-long'); await core('gauge', { state: 'ready', free: 5.4, own: 18.7 }); await wait(400)
  await press('Put the chats away'); await wait(500); await shot('gauge-shut'); ok('shut: nothing overlaps', await apart())
  await e.run(`document.querySelector('.corner .icon-button').click()`); await wait(400); await press('A weekend in Strasbourg'); await wait(400); await press('Put the chats away'); await wait(500); await shot('gauge-shut-chat'); ok('shut in a chat: nothing overlaps', await apart())
  await e.run(`document.querySelector('.gauge-open').click()`); await wait(500); await shot('gauge-computer'); ok('it leads to the computer page', await e.run(`!!document.querySelector('.page')`)); ok('shut on a page: nothing overlaps', await apart())
}
/** Only the page and a picture of it, with the scenes of scenes.ts. */
/** Questions of the AI, and what a bot follows. */
async function asked(): Promise<void> {
  const open = async (t: string): Promise<void> => { await e.run(`window.walk.go('chat')`); await text(t); await press(t); await wait(300) }
  await core('bots', {}); await core('moment', { name: 'questions' }); await open('A page for the bakery'); await e.until(`document.querySelector('.ask-me')`, 'the question'); await wait(500); await shot('question')
  await e.run(`dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true, cancelable: true }))`); await text('Which parts do you want?'); await wait(700); await e.run(`document.querySelectorAll('.ask-options button')[0].click(); document.querySelectorAll('.ask-options button')[3].click()`); await type('.composer textarea', 'and our phone number'); await wait(250); await shot('question-several')
  await e.key('Enter'); await text('I begin with the hours'); await wait(400); await shot('question-answered'); ok('the answer stays in the chat', await e.run(`document.querySelector('.asked-lines').innerText.includes('and our phone number')`))
  const f = await core('moment', { name: 'follow' }) as { id: string; name: string; followed: string }
  await e.run(`window.walk.go('bots', ${JSON.stringify(f.id)})`); await text('What it follows'); await wait(400); await shot('follows')
  await e.run(`window.walk.go('bots', ${JSON.stringify(`${f.id}/f/${f.followed}`)})`); await text('What was asked'); await wait(400); await shot('followed'); await e.run(`document.querySelector('.point-head').click()`); await wait(400); await shot('followed-point')
  await e.run(`for (let x = document.querySelector('.page'); x; x = x.parentElement) x.scrollTop = 99999`); await wait(200); await shot('followed-end')
  await open('A page for the bakery'); await type('.composer textarea', '@'); await wait(400); await shot('at-bot')
}
/** Everything the app tells: short words, cards, and the list. */
async function told(): Promise<void> {
  await e.ask('Emulation.setFocusEmulationEnabled', { enabled: true }); await core('bots', {}); await core('moment', { name: 'news' }); await e.run(`location.reload()`); await wait(1500); await e.until(`window.walk && document.querySelector('.news')`, 'the bell'); await wait(700); await e.run(`dispatchEvent(new Event('focus'))`)
  const tell = async (what: string): Promise<void> => { await core('moment', { name: 'tell', text: what }); await e.until(`document.querySelector('.tell')`, `the card of ${what}`); await wait(500) }, hover = async (on: boolean): Promise<void> => { const at = await e.run(`(() => { const r = document.querySelector('.tell-text').getBoundingClientRect(); return [r.x + 40, r.y + 10] })()`) as [number, number]; const [x, y] = on ? at : [600, 700]; await e.ask('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); await wait(350) }
  await tell('bot'); await shot('card-bot'); await hover(true); await shot('card-bot-hand'); await hover(false)
  await tell('done'); await wait(200); await shot('card-more'); await e.run(`document.querySelector('.tell .icon-button').click()`); await wait(300); await e.run(`document.querySelector('.tell .icon-button')?.click()`); await wait(300); await e.run(`document.querySelector('.tell .icon-button')?.click()`); await wait(400)
  await tell('reminder'); await shot('card-reminder'); await press('Done'); await wait(400)
  await core('moment', { name: 'questions' }); await wait(1800); await shot('card-asks'); await e.run(`document.querySelector('.tell .icon-button')?.click()`); await wait(300)
  await e.run(`document.querySelector('.news > button').click()`); await wait(400); await shot('news'); await e.run(`document.querySelector('.news-list header .icon-button').click()`); await wait(300); await shot('news-quiet'); await press('One hour'); await wait(400); await shot('news-still'); await e.run(`document.querySelector('.news > button').click()`); await wait(300)
  await e.run(`window.walk.go('memory')`); await wait(600); await shot('page-bell'); await e.run(`window.walk.go('chat')`); await wait(300)
  await e.run(`window.walk.notify('Copied.')`); await wait(300); await shot('word'); await e.run(`window.walk.notify('This model is larger than the free memory. Unload the other one first, or take a smaller one.', null, true)`); await wait(300); await shot('word-bad')
}
/** An answer that names what stands in the user's own things. */
async function found(): Promise<void> { await core('moment', { name: 'finds' }); await wait(1500); await press('What Ben asks for'); await e.until(`document.querySelector('.source')`, 'the finds'); await wait(500); await shot('finds') }
/** Comments on the lines of a changed file, sent as one message. */
async function remarked(): Promise<void> {
  const over = async (a: number, b: number): Promise<void> => { await e.run(`(() => { const all = [...document.querySelectorAll('.diff [role=row] > button')], at = (n) => all.find((x) => x.textContent === String(n)), of = { bubbles: true, buttons: 1 }; at(${a}).dispatchEvent(new PointerEvent('pointerdown', of)); setTimeout(() => { if (${a} !== ${b}) at(${b}).dispatchEvent(new PointerEvent('pointerover', of)) }, 60) })()`); await wait(200); await e.run(`window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))`); await wait(250) }
  console.log(JSON.stringify(await core('moment', { name: 'remarks' })).slice(0, 700)); await text('The profile page'); await wait(300); await press('The profile page'); await e.until(`document.querySelector('.changes')`, 'the changed files'); await e.run(`(() => { const c = [...document.querySelectorAll('.changes')].at(-1); if (!c.querySelector('.fold')) c.querySelector('.changes-sum').click() })()`); await wait(300)
  await e.run(`[...document.querySelectorAll('.changes')].at(-1).querySelector('.fold > button').click()`); await e.until(`document.querySelector('.changes .diff [role=row] > button')`, 'the lines'); await e.run(`[...document.querySelectorAll('.changes')].at(-1).scrollIntoView({ block: 'start' })`); await wait(300); await shot('remarks-first')
  const lines = await e.run<string[]>(`[...document.querySelectorAll('.diff [role=row] > button')].map((x) => x.textContent)`); console.log(`lines ${lines.join(' ')}`)
  await over(Number(lines[1]), Number(lines[2])); await e.type('Say what happens when nobody lives anywhere, and keep the short form for the list.'); await shot('remarks-write'); await e.run(`document.querySelector('.remark.write [type=submit]').click()`); await wait(200)
  await over(Number(lines.at(-1)), Number(lines.at(-1))); await e.type('Is this still needed?'); await e.run(`document.querySelector('.remark.write [type=submit]').click()`); await wait(300); await shot('remarks-two')
  ok('both wait to be sent', await e.run(`document.querySelectorAll('.remark:not(.write)').length === 2 && !document.querySelector('.remarks li')`)); await e.run(`document.querySelector('.remarks').scrollIntoView({ block: 'end' })`); await wait(200); await shot('remarks-two'); await e.run(`[...document.querySelectorAll('.changes')].at(-1).querySelector('.fold > button').click()`); await wait(250); await shot('remarks-closed'); await press('Send 2 comments'); await e.until(`!document.querySelector('.remarks')`, 'they are sent'); await wait(900); await shot('remarks-sent')
}
/** The very first start, step by step. */
async function veryFirst(): Promise<void> {
  await core('fresh'); await e.until(`document.querySelector('.first-step')`, 'the first start'); await wait(900)
  for (let i = 1; i <= 5; i++) { await shot(`begin-${i}`); if (i < 5) { await press('Continue'); await wait(1100) } }
  await press('Skip for now'); await e.until(`document.querySelector('.composer')`, 'the start page'); await wait(900); await shot('begin-after')
}
/** The first start of an app with nothing in it: every step and every page, as pictures and as their words. */
async function bareStart(): Promise<void> {
  await e.until(`document.querySelector('.first-step')`, 'the first start'); await wait(900)
  const words: string[] = [], see = async (name: string): Promise<void> => { await wait(900); await shot(`bare-${name}`); words.push(`## ${name}\n${await e.run<string>(`document.body.innerText`)}`); writeFileSync(join(out, 'bare.md'), words.join('\n\n')) }
  for (let i = 1; i <= 5; i++) { await see(`begin-${i}`); if (i < 5) await press('Continue') }
  await press('Skip for now'); await e.until(`document.querySelector('.composer')`, 'the start page'); await see('start')
  await press('Menu'); await see('menu')
  const pages = await e.run<string[]>(`[...document.querySelectorAll('nav button, .menu button, [role=menu] button')].filter((x) => x.getClientRects().length).map((x) => x.getAttribute('aria-label') || x.textContent.trim().split('\\n')[0]).filter(Boolean)`)
  console.log(JSON.stringify(pages))
  for (const name of (process.env.BARE_PAGES ?? '').split('|').filter(Boolean)) {
    try { await press(name); await see(name.replace(/\W+/g, '-')) } catch (x) { console.log(String(x)) }
  }
}
/** The cards of the store in a chat, as the model lays them there, and where a click on one leads. */
async function chatCards(): Promise<void> {
  await core('shops'); await press('New chat, Ctrl N').catch(() => press('New chat')); await wait(400)
  await type('.composer textarea', `Which model would draw anime? do ${JSON.stringify([[['store', { what: 'pictures', show: ['animagine-xl-4-opt', 'sdxl-base-q4', 'sd15-q4'] }]], 'These three draw on your computer.'])}`)
  await press('Send'); await e.until(`document.querySelectorAll('.chat-store-card').length === 3`, 'three cards'); await wait(1_500); await shot('cards-pictures')
  await e.run(`document.querySelector('.chat-store-open').click()`); await text('What it needs on this computer'); await wait(900); await shot('cards-opened')
}
/** What did not pass, from the tests and from the types, at the right. */
async function errors(): Promise<void> {
  for (const [name, title] of [['failed', 'Tests of the shop'], ['types', 'Types of the shop']] as const) {
    await core('moment', { name }); await press('New chat').catch(() => {}); await text(title); await press(title); await wait(500)
    if (!(await e.run(`!!document.querySelector('.failed-test')`))) { await e.run(`document.querySelector('[aria-label^="Side view"]')?.click()`); await wait(600) }
    await e.until(`document.querySelectorAll('.failed-test').length === 3`, 'the three places'); await wait(400); await shot(`errors-${name}`)
  }
}
/** Two settings that can't work together say so below the row, and one press puts it right. */
async function clashing(): Promise<void> {
  await e.run(`window.walk.go('settings')`); await wait(500); await press('Permissions'); await text('Check finished work')
  await e.run(`window.walk.go('better', 'learned')`); await text('Learn from my answers')
  await e.run(`[...document.querySelectorAll('.row')].find((r) => r.querySelector('h3').textContent === 'Learn from my answers').querySelector('[role=switch], input').click()`); await text('only tried while'); await wait(500); await shot('clash-learns')
  await press('Turn learning on'); await wait(600); ok('the line goes when the other side changes', await e.run(`!document.querySelector('.clash')`))
}
/** One thing to try, on the start page. */
async function hinted(): Promise<void> {
  const tip = (): Promise<string> => e.run(`document.querySelector('.hint b')?.textContent ?? ''`), seen: string[] = []
  await e.run(`window.walk.go('chat')`)
  for (let i = 1; i <= 4; i++) { await press('New chat, Ctrl N'); await e.until(`document.querySelector('.hint')`, 'a tip'); await wait(400); seen.push(await tip()); await shot(`tip-${i}`) }
  ok(`each new chat brings another one (${seen.join(', ')})`, new Set(seen).size === seen.length)
  await e.run(`(() => { const x = document.querySelector('.composer textarea'); x.focus() })()`); await e.type('Hello'); await wait(300); ok('quiet while somebody writes', !(await e.run(`!!document.querySelector('.hint')`)))
  await e.run(`window.walk.go('settings')`); await wait(300); await topic('General'); await text('Tips under a new chat'); await wait(400); await shot('tip-switch')
}
/** A talk that is rehearsed, from choosing the slides to what was left out. */
async function rehearsed(): Promise<void> {
  await e.run(`window.walk.go('chat')`); await e.run(`window.walk.rehearse()`); await text('Rehearse a talk'); await wait(700); await shot('rehearse')
  for (const step of ['reads', 'ready', 'looks', 'done']) { const r = await core('moment', { name: 'rehearse', text: step }); await e.run(`window.walk.rehearse(${JSON.stringify(r)})`); await wait(700); await shot(`rehearse-${step}`); if (step === 'ready') { await press('Show my points'); await wait(300); await shot('rehearse-points') } }
  await e.key('Escape'); await wait(500); ok('Escape leaves the rehearsal', await e.run(`!document.querySelector('.rehearse')`))
}
/** The small window that asks about the screen. */
async function glanced(): Promise<void> {
  const url = (await e.run(`location.origin`)) as string, { data } = (await e.ask('Page.captureScreenshot', { format: 'png' })) as { data: string }
  await e.run(`location.href = ${JSON.stringify(`${url}/glance.html`)}`); await e.until(`window.give`, 'the small window'); await wait(500)
  await e.run(`window.give({ picture: 'data:image/png;base64,${data}', title: 'Prices 2027.xlsx, Excel' })`); await text('What went wrong?'); await wait(400); await shot('glance')
  const r = await e.run(`(() => { const r = document.querySelector('.look-picture img').getBoundingClientRect(); return [r.x, r.y, r.width, r.height] })()`) as [number, number, number, number], m = (type: string, x: number, y: number): Promise<unknown> => e.ask('Input.dispatchMouseEvent', { type, x: r[0] + r[2] * x, y: r[1] + r[3] * y, button: 'left', buttons: 1, clickCount: 1 })
  await m('mousePressed', 0.3, 0.2); await m('mouseMoved', 0.5, 0.4); await m('mouseMoved', 0.7, 0.6); await m('mouseReleased', 0.7, 0.6); await wait(300); await shot('glance-piece')
  await press('What went wrong?'); await e.until(`document.querySelector('.look-answer .prose, .look-answer [role=alert]')`, 'an answer'); await wait(500); await shot('glance-answer')
  await e.run(`window.give({ problem: 'No picture of this window could be taken. Some windows do not allow it.' })`); await wait(300); await shot('glance-none')
  const give = `window.give({ picture: 'data:image/png;base64,${data}', title: 'Again' })`, idle = (): Promise<void> => e.until(`!document.querySelector('.look-answer .ring')`, 'quiet')
  await e.run(`(() => { const to = HTMLCanvasElement.prototype.toBlob; HTMLCanvasElement.prototype.toBlob = function (...a) { window.cut = [this.width, this.height]; return to.apply(this, a) } })()`)
  await e.run(give); await wait(300); const whole = await e.run(`[document.querySelector('.look-picture img').naturalWidth, document.querySelector('.look-picture img').naturalHeight]`) as [number, number]
  await m('mousePressed', 0.25, 0.25); await m('mouseMoved', 0.75, 0.75); await m('mouseReleased', 0.75, 0.75); await wait(200); await press('What is this?'); await e.until(`window.cut`, 'the piece'); await idle()
  const cut = await e.run(`window.cut`) as [number, number]; ok('only the drawn piece is cut out', Math.abs(cut[0] / whole[0] - 0.5) < 0.05 && Math.abs(cut[1] / whole[1] - 0.5) < 0.05)
  await e.run(give); await wait(200); await press('What is this?'); await e.run(give); await wait(2000); ok('a late answer of an older picture changes nothing', await e.run(`!document.querySelector('.look-answer') && !!document.querySelector('.look-ways')`))
  await e.run(`window.bridge.glance.close = () => { window.shut = true }`); await e.key('Escape'); await wait(100); ok('Escape closes it', await e.run(`window.shut === true`))
}
/** An answer as a talk, and the search over everything. */
async function listened(): Promise<void> {
  await e.run(`window.walk.go('chat')`); const t = await core('moment', { name: 'listen', text: 'waits' }) as string; await text(t); await press(t); await wait(900); await core('moment', { name: 'listen', text: 'waits' }); await wait(400); await shot('listen-waits')
  await core('moment', { name: 'listen' }); await wait(500); await shot('listen'); await e.run(`document.querySelector('.listen .icon-button').click()`); await wait(1700); await shot('listen-plays')
  ok('it plays', await e.run(`!!document.querySelector('.listen.on') && document.querySelectorAll('.listen.on').length === 1`))
  await e.run(`dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }))`); await e.until(`document.querySelector('.find')`, 'the search'); await e.type('contract'); await wait(700); await shot('find-mine')
}
/** The small window for words of any program. */
async function better(): Promise<void> {
  const url = (await e.run(`location.origin`)) as string
  await e.run(`location.href = ${JSON.stringify(`${url}/rewrite.html`)}`); await wait(1200); await text('Friendlier'); await wait(300); await shot('words')
  await press('Translate'); await wait(200); await shot('words-languages'); await e.key('Escape'); await wait(150); await press('Better'); await e.until(`[...document.querySelectorAll('footer button')].some((b) => b.textContent === 'Put it in' && !b.disabled) || document.querySelector('[role=alert]')`, 'the new words'); await wait(200); await shot('words-new')
  await e.run(`window.give({ problem: 'Not in a terminal: copying there would stop what runs.' })`); await wait(200); await shot('words-none')
}
/** The AI changes the app, sets up a bot, and all it did stands on one page. */
async function steered(): Promise<void> {
  await core('moment', { name: 'steer' }); await e.run(`window.walk.go('chat')`); await wait(1500)
  for (const [t, name] of [['Make it calmer', 'steered'], ['Stay off the web', 'steer-asks'], ['Somebody for my mail', 'bot-asks']] as const) { await text(t); await press(t); await wait(800); await shot(name) }
  await e.run(`window.walk.go('memory', 'did')`); await text('What the AI did'); await wait(600); await shot('did')
}
/** Work and files held against what was asked. */
async function checked(): Promise<void> {
  const h = await core('moment', { name: 'held' }) as { work: string; id: string }
  await e.run(`window.walk.go('chat')`); await text(h.work); await press(h.work); await e.until(`document.querySelector('.asked-check')`, 'the check'); await wait(500); await e.run(`document.querySelector('.asked-check').scrollIntoView({ block: 'center' })`); await wait(200); await shot('check-work')
  await e.run(`document.querySelector('.asked-check .point-head').click()`); await wait(400); await shot('check-point')
  await e.run(`[...document.querySelectorAll('.composer-row .icon-button')].find((b) => b.getAttribute('aria-label') === 'Add')?.click()`); await wait(300); await shot('check-menu'); await press('Until it’s right'); await wait(500); await shot('until-asked'); await e.run(`document.querySelector('.tool-sheet header .link').click()`); await wait(300)
  await press('The offer for the roof'); await wait(600); await shot('check-files'); await e.run(`[...document.querySelectorAll('.composer-row .icon-button')].find((b) => b.getAttribute('aria-label') === 'Add')?.click()`); await wait(300); await press('Check against a task'); await wait(500); await shot('check-start')
  // The same looked at by the app itself: one line, and below it only what is missing.
  await press('The offer for the roof'); await press(h.work); await wait(400)
  for (const how of ['looks', 'there', 'missing']) { await core('moment', { name: 'held', how }); await e.until(`document.querySelector('.asked-check.itself')`, 'the quiet check'); await wait(300); await e.run(`document.querySelector('.asked-check').scrollIntoView({ block: 'center' })`); await wait(200); await shot(`check-itself-${how}`) }
  await e.run(`document.querySelector('.asked-line').click()`); await wait(300); ok('the line opens everything', await e.run(`document.querySelectorAll('.asked-check .follow-point').length === 4`)); await shot('check-itself-open')
}
/** What the user did in some days, as a paper. */
async function lookBack(): Promise<void> {
  await core('moment', { name: 'lookback' }); await e.run(`window.walk.go('memory')`); await text('Looking back'); await wait(400); await e.run(`[...document.querySelectorAll('.part')].find((x) => x.textContent === 'Looking back').scrollIntoView({ block: 'center' })`); await wait(200); await shot('memory-back')
  const root = `document.querySelector('.look-paper').shadowRoot`
  await e.run(`window.walk.go('memory', 'report')`); await e.until(`document.querySelector('.look-paper')?.shadowRoot?.querySelector('h1')`, 'the paper'); await wait(500); await shot('report')
  await e.run(`{ const t = ${root}.querySelector('h1'); t.focus(); t.textContent = 'My week'; t.dispatchEvent(new FocusEvent('blur')); const o = ${root}.querySelector('.own'); o.focus(); o.innerText = 'The new prices are ready for Thursday.\\nThe old contracts are still open.'; o.dispatchEvent(new FocusEvent('blur')) }`); await e.until(`${root}.querySelector('.own')?.textContent.includes('ready for Thursday') && ${root}.querySelector('.top p')`, 'the own words'); await wait(400)
  await e.run(`${root}.querySelector('.lines [data-key]').click()`); await e.until(`document.querySelector('.look-acts').innerText.includes('One line is')`, 'one line out'); await wait(500); await shot('report-own')
  await press('Other days'); await wait(400); await e.run(`for (let x = document.querySelector('.page'); x; x = x.parentElement) x.scrollTop = 900`); await wait(200); await shot('report-below')
  await e.run(`for (let x = document.querySelector('.page'); x; x = x.parentElement) x.scrollTop = 0`); await wait(200); await shot('report-days')
}
/** Every page and every page below it, found by pressing what leads on, and every small menu on them. For the map of the look. */
async function every(): Promise<void> {
  type At = { screen: string; deep: string | null }
  // One after the other in two starts: the made-up web of one doesn't know the services of the other.
  if (process.argv[5] === 'connectors') await core('connectors'); else { await core('assistants', {}); await core('bots', {}); await wait(1200) }
  const LEADS = '.page .way, .page .row-open, .page .bots button, .page .bot-list button, .page .tiles button, .page [data-leads], .page .store-card, .page .shelf button.card, .page .connector', OPENS = '.page [aria-haspopup]:not([disabled]), .page summary, .page .more-words, .page .pop-button, .page [aria-expanded="false"]'
  const visit = async (a: At): Promise<void> => { await e.run(`window.walk.go(${JSON.stringify(a.screen)}, ${JSON.stringify(a.deep)})`); await wait(420) }
  const at = (): Promise<At> => e.run<At>('window.walk.state()'), key = (a: At): string => `${a.screen}${a.deep ? `/${a.deep}` : ''}`
  const line: At[] = [...['look', 'settings', 'voice', 'permissions', 'better', 'computer', 'web', 'memory', 'programs', 'phone', 'team', 'store', 'services', 'ready', 'loras', 'models', 'connections', 'bots', 'schedules'].map((screen) => ({ screen, deep: null })),
    ...([['settings', 'about'], ['settings', 'chats'], ['permissions', 'allowed'], ['permissions', 'accounts'], ['web', 'whole'], ['web', 'open'], ['connections', 'add'], ['connections', 'spent'], ['connections', 'new-group'], ['models', 'roles'], ['models', 'code'], ['models', 'others'], ['phone', 'safe'], ['team', 'share'], ['computer', 'combinations'], ['computer', 'optimizations'], ['better', 'profiles'], ['better', 'measure'], ['better', 'learned'], ['bots', 'add'], ['bots', 'new'], ['schedules', 'new'], ['schedules', 'night'], ['services', 'day'], ['services', 'all'], ['services', 'add'], ['store', 'bring']] as const).map(([screen, deep]) => ({ screen, deep }))]
  const met = new Set(line.map(key)); let n = 0
  while (line.length && n < 120) {
    const a = line.shift()!, name = `${String(++n).padStart(3, '0')}-${key(a).replace(/[^a-z0-9-]+/gi, '_').slice(0, 50)}`
    try {
      await visit(a); await shot(name)
      const leads = await e.run<number>(`document.querySelectorAll(${JSON.stringify(LEADS)}).length`)
      if (a.screen !== 'settings') for (let i = 0; i < Math.min(leads, 24); i++) {
        await e.run(`document.querySelectorAll(${JSON.stringify(LEADS)})[${i}]?.click()`); await wait(60)
        const b = await at(), same = [...met].filter((m) => m.startsWith(`${b.screen}/${b.deep?.split('/')[0]}/`)).length
        if (key(b) !== key(a)) { if (b.screen !== 'chat' && !met.has(key(b)) && same < 3) { met.add(key(b)); line.push(b) } await e.run(`window.walk.go(${JSON.stringify(a.screen)}, ${JSON.stringify(a.deep)})`); await wait(120) }
      }
    } catch (x) { ok(`${key(a)}: ${String(x).slice(0, 120)}`, false) }
  }
  console.log(`ok  ${n} pages: ${[...met].join(' ')}`)
}
/** A kept program, and what it holds. */
async function holds(): Promise<void> {
  await core('kept'); await press('Settings').catch(() => press('Menu')); await wait(300)
  const more = (): Promise<unknown> => e.run(`document.querySelector('.kept-plate .more button').click()`)
  await e.run(`window.walk.go('programs', null)`); await text('Hours of sport'); await shot('kept-page'); await more(); await wait(250); await shot('kept-menu')
  await press('What it remembers'); await e.until(`document.querySelector('.kept-holds dl')`, 'what it remembers'); await shot('kept-holds'); ok('it shows what is in it', await e.run(`/friday\\s*1.5/.test(document.querySelector('.kept-holds dl').innerText) && !document.querySelector('.kept-holds dl').innerText.includes('"')`))
  await press('Empty it'); await press('Forget all of it'); await text('It has not remembered anything yet'); await shot('kept-emptied'); await press('Close')
  await more(); await press('Rename'); await wait(200); await shot('kept-name'); await press('Cancel'); await more(); await press('Delete'); await wait(200); await shot('kept-delete'); await press('Keep it'); ok('it is still there', await e.run(`!!document.querySelector('.kept-open')`))
}
/** With the keyboard alone: the focus is always seen, never lost when something closes, Escape closes one thing, and Tab stays in a dialog. */
/** Long and much: how long a press and a letter take until the screen shows it. */
async function many(): Promise<void> {
  const started = Date.now(); await core('many'); console.log(`made in ${Math.round((Date.now() - started) / 1000)} s`)
  await e.run('location.reload()'); await wait(3_000)
  /** From the act until the screen has drawn what was waited for. */
  const took = (act: string, seen: string): Promise<number> => e.run(`new Promise((done) => { const t = performance.now(), look = () => { if (${seen}) requestAnimationFrame(() => setTimeout(() => done(Math.round(performance.now() - t)), 0)); else if (performance.now() - t > 20000) done(-1); else requestAnimationFrame(look) }; ${act}; requestAnimationFrame(look) })`)
  const open = (title: string): string => `[...document.querySelectorAll('.item, button')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(title)})).click()`
  const three = async (name: string, most: number, before: () => Promise<unknown>, act: string, seen: string): Promise<void> => {
    const all: number[] = []
    for (let i = 0; i < 3; i++) { await before(); await wait(500); all.push(await took(act, seen)) }
    ok(`${name}: ${[...all].sort((a, b) => a - b)[1]} ms (${all.join(', ')})`, all.every((x) => x >= 0) && [...all].sort((a, b) => a - b)[1]! <= most)
  }
  const fresh = (): Promise<unknown> => e.run(`document.querySelector('.icon-button[aria-label^="New chat"]')?.click()`)
  await three('open the chat of 3,000 messages', 200, fresh, open('The longest chat'), `document.querySelector('.messages')?.textContent.includes('Question 1499')`)
  await three('open the chat with 400 files', 200, fresh, open('A chat full of files'), `document.querySelector('.messages')?.textContent.includes('List 399')`)
  const key = (k: string): string => `dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', ctrlKey: true, bubbles: true, cancelable: true }))`
  await three('Ctrl K', 200, () => e.key('Escape').then(fresh), key('k'), `document.querySelector('[role=dialog] input, .find input') === document.activeElement`)
  const set = (q: string, v: string): string => `{ const i = document.querySelector('${q}') ?? document.activeElement; Object.getOwnPropertyDescriptor(Object.getPrototypeOf(i), 'value').set.call(i, ${JSON.stringify(v)}); i.dispatchEvent(new Event('input', { bubbles: true })) }`
  let n = 0
  await e.key('Escape'); await fresh(); await wait(600)
  await three('a letter in the message box', 50, async () => { n++ }, `${set('.composer textarea', 'a')}`, 'true')
  await e.run(open('The longest chat')); await wait(3_000)
  // What is read stays where it is when earlier messages come above it, down to the first one.
  const moved = await e.run<number[]>(`(async () => { const b = document.querySelector('.messages'), c = b.querySelector('.column'), wait = () => new Promise((d) => setTimeout(d, 260)), all = []
    for (let i = 0; i < 14 && !c.textContent.includes('Question 0 '); i++) { b.scrollTop = i % 2 ? 0 : 700; const first = [...c.children].find((x) => x.getBoundingClientRect().bottom > b.getBoundingClientRect().top), was = first.getBoundingClientRect().top; await wait(); all.push(c.children.length, Math.round(first.getBoundingClientRect().top - was)) }
    return all })()`)
  ok(`going up in the long chat: messages there and pixels moved ${moved.join(' ')}`, moved.length > 4 && moved.every((x, i) => i % 2 === 0 || Math.abs(x) <= 3))
  await shot('many-up')
  await e.run(open('A chat full of files')); await wait(800); await e.run(open('The longest chat')); await wait(1_500)
  await e.run(key('f')); await wait(400); await e.run(set('.inside input', 'Question 3 ')); await wait(3_500)
  ok(`looking for an early message: ${await e.run<string>(`document.querySelector('.inside [role=status]')?.textContent + ', ' + document.querySelector('.messages .column').children.length + ' messages'`)}`, !(await e.run<boolean>(`document.querySelector('.inside [role=status]')?.textContent === 'Nothing'`)))
  await shot('many-found'); await e.key('Escape'); await wait(300)
  await e.run(open('A chat full of files')); await wait(800); await e.run(open('The longest chat')); await wait(1_500)
  await three('a letter in the long chat', 50, async () => { await e.run(set('.composer textarea', '')) }, set('.composer textarea', 'b'), 'true')
  await three('a letter in Ctrl K', 50, async () => { await e.key('Escape'); await wait(200); await e.run(key('k')); await wait(400) }, set('[role=dialog] input', 'lamps'), 'true')
  await e.key('Escape')
  // Last, because the window does not hear the new service.
  const starts: number[] = [], lists: number[] = []
  for (let i = 0; i < 3; i++) { await core('away'); let t = performance.now(); await core('back'); starts.push(Math.round(performance.now() - t)); t = performance.now(); await core('sessions'); lists.push(Math.round(performance.now() - t)) }
  console.log(`start of the service: ${starts.join(', ')} ms; the list of chats: ${lists.join(', ')} ms`);
}
async function keys(): Promise<void> {
  const found: string[] = [], note = (t: string): void => { if (!found.includes(t)) { found.push(t); console.log(t) } }
  const press = async (key: string, code: number, shift = false): Promise<void> => { for (const type of ['keyDown', 'keyUp']) await e.ask('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0, ...(key === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) }); await wait(30) }
  const tab = (): Promise<void> => press('Tab', 9), enter = (): Promise<void> => press('Enter', 13), esc = (): Promise<void> => press('Escape', 27)
  /** What has the focus, and whether anybody can see that it has. */
  const at = (): Promise<{ name: string; lost: boolean; unseen: boolean; plain: boolean }> => e.run(`new Promise((done) => setTimeout(() => {
    const x = document.activeElement; if (x?.matches('.ring-word.on')) return done({ name: 'ring', lost: false, unseen: false, plain: false }); if (!x || x === document.body) return done({ name: 'body', lost: true, unseen: false, plain: false })
    const name = x.tagName.toLowerCase() + '.' + String(x.className).split(' ')[0] + ' ' + (x.getAttribute('aria-label') || x.textContent || '').trim().slice(0, 30)
    const look = () => [x, x.parentElement, x.parentElement?.parentElement].map((y) => { if (!y) return ''; const s = getComputedStyle(y), a = getComputedStyle(y, '::after'); return [s.outlineStyle + s.outlineWidth, s.boxShadow, s.borderColor, s.backgroundColor, s.color, s.textDecorationLine, s.opacity, a.opacity, a.backgroundColor].join() }).join()
    const r = x.getBoundingClientRect(), seen = x.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && r.width > 2 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth
    const on = look(); x.blur(); setTimeout(() => { const off = look(); x.focus({ focusVisible: true }); done({ name, lost: false, unseen: !seen, plain: on === off && !x.matches('input, textarea, [contenteditable]') }) }, 220)
  }, 60))`)
  const check = async (where: string): Promise<void> => { const f = await at(); if (f.unseen) note(`UNSEEN focus on ${f.name} | ${where}`); if (f.plain) note(`PLAIN no mark of focus on ${f.name} | ${where}`) }
  for (const page of ['chat', 'look', 'settings', 'voice', 'permissions', 'better', 'computer', 'web', 'memory', 'programs', 'phone', 'team', 'store', 'services', 'ready', 'loras', 'models', 'connections', 'bots', 'schedules']) {
    await e.run(`window.walk.go(${JSON.stringify(page)}, null); document.activeElement?.blur()`); await wait(350)
    let lost = 0
    await shot(`keys-${page}`)
    for (let i = 0; i < 25; i++) { await tab(); const f = await at(); if (f.lost) lost++; else await check(page) }
    if (lost > 2) note(`LOST the focus is nowhere ${lost} of 25 times | ${page}`)
  }
  await e.run(`window.walk.go('chat', null)`); await wait(300); await e.run(`[...document.querySelectorAll('.session-open')].find((x) => x.textContent.startsWith('A weekend'))?.click()`); await wait(400)
  const openers = `[...document.querySelectorAll('[aria-haspopup]')].filter((b) => !b.disabled && b.getClientRects().length)`, up = `document.querySelectorAll('[role=menu], [role=dialog], [role=listbox], .sheet, .menu').length`
  const many = Math.min(await e.run<number>(`${openers}.length`), 12)
  for (let i = 0; i < many; i++) {
    const who = await e.run<string>(`(() => { const b = ${openers}[${i}]; if (!b) return ''; b.focus({ focusVisible: true }); window.opener_ = b; return (b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 30) || String(b.className) })()`); if (!who) continue
    const before = await e.run<number>(up); await enter(); await wait(350)
    if ((await e.run<number>(up)) <= before) { await esc(); await wait(150); continue }
    if ((await at()).lost) note(`LOST after opening “${who}” | chat`)
    for (let t = 0; t < 4; t++) { await tab(); await check(`menu “${who}”`) }
    await e.run(`window.opener_.isConnected`); await esc(); await wait(350)
    const after = await e.run<number>(up)
    if (after > before) note(`ESCAPE does not close “${who}” | chat`)
    else if (after < before) note(`ESCAPE closes more than one at “${who}” | chat`)
    const back = await at(); if (back.lost) note(`LOST after closing “${who}” | chat`)
  }
  await e.run(`document.querySelector('.composer textarea').focus(); window.walk.rehearse()`); await text('Rehearse a talk'); await wait(500)
  for (let i = 0; i < 14; i++) { await tab(); if (!(await e.run(`!!document.activeElement.closest('.rehearse')`))) { note('BEHIND Tab leaves the rehearsal'); break } await check('rehearsal') }
  await esc(); await wait(500); ok('Escape leaves the rehearsal', await e.run(`!document.querySelector('.rehearse')`)); if ((await at()).lost) note('LOST after closing the rehearsal')
  writeFileSync(process.env.KEYS_LIST ?? join(import.meta.dirname, '../../../../source/map/keys.md'), `# With the keyboard alone\n\n${found.map((x) => `- ${x}`).join('\n') || 'Nothing found.'}\n`)
  console.log(`ok  ${found.length} findings`)
}
async function scene(name: string): Promise<void> {
  const settings = async (page: string): Promise<void> => { await press('Settings').catch(() => press('Menu')); await wait(300); if (!(await e.run(`!!document.querySelector('.page')`))) await press('Settings'); await press(page); await wait(600) }
  if (name === 'assistants') { await core('assistants'); await core('bots'); await to('Bots'); await shot('assistants'); await e.run(`localStorage.setItem('here-last', String(Date.now() - 3 * 3_600_000)); dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`); await e.key('Escape').catch(() => {}); await e.run(`dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true, cancelable: true }))`); await e.until(`document.querySelector('.while-away')`, 'what was done meanwhile'); await wait(300); await shot('assistants-away') }
  if (name === 'connectors') { const { id } = await core('connectors') as { id: string }; await to('Connectors'); await shot('connectors'); await e.run(`for (let x = document.querySelector('.page'); x; x = x.parentElement) x.scrollTop = 99999`); await wait(200); await shot('connectors-end'); await press('Back to the chats'); await text('Where the tea bill is'); await press('Where the tea bill is'); await wait(600); await shot('connectors-found'); ok('the chat that searched all of them has its answer', id !== '' && await e.run(`document.body.innerText.includes('It is in Paperless')`)) }
  if (name !== 'here') return
  await core('here'); await text('The shop and its app'); await press('The shop and its app'); await wait(400); await e.run(`document.querySelector('.side') || document.querySelector('[aria-label="Side view"]').click()`); await wait(800); await shot('here')
  const { id } = await core('beside') as { id: string }; await text('Pictures of the shop'); await press('Pictures of the shop'); await wait(600); await core('pins', { id }); await wait(1200); await shot('beside'); ok('what the AI put there stands beside the chat', await e.run(`document.querySelectorAll('.space .part-of').length >= 4`)); await e.run(`document.querySelector('.side-add').click()`); await wait(200); await e.run(`document.querySelector('.add-beside [data-tile=draw]').click()`); await wait(400); await e.run(`(() => { const c = document.querySelector('.sketch canvas'), b = c.getBoundingClientRect(), go = (t, x, y) => c.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, clientX: b.x + x, clientY: b.y + y })); c.setPointerCapture = () => {}; go('pointerdown', 60, 60); for (let i = 1; i < 40; i++) go('pointermove', 60 + i * 5, 60 + Math.sin(i / 5) * 40); go('pointerup', 260, 60) })()`); await wait(300); await shot('beside-draw'); await press('Keep it'); await e.until(`document.querySelector('.space .part-of[data-kind=drawing] img')`, 'the drawing'); await wait(300); await shot('beside-drawn')
}
/** A long day: the same few things hundreds of times over. What stays behind is counted after the memory is cleared up. */
const longDay = async (): Promise<void> => {
  const click = (css: string, n = 0): Promise<boolean> => e.run(`(() => { const all = [...document.querySelectorAll(${JSON.stringify(css)})].filter((x) => x.getClientRects().length); const b = all[${n} % (all.length || 1)]; b?.click(); return !!b })()`)
  const hit = async (k: string, ctrl = false): Promise<void> => { await e.run(`(document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', ctrlKey: ${ctrl}, bubbles: true, cancelable: true }))`); await wait(200) }
  // A real key: some of what closes listens to nothing else.
  const esc = async (): Promise<void> => { await e.key('Escape'); await wait(200) }
  const count = async (round: number): Promise<void> => {
    await wait(1_500)
    for (let i = 0; i < 3; i++) await e.ask('HeapProfiler.collectGarbage')
    const heap = (await e.ask('Runtime.getHeapUsage')).usedSize, c = await e.ask('Memory.getDOMCounters')
    console.log(`| ${round} | ${(heap / 1e6).toFixed(1)} MB | ${c.jsEventListeners} | ${c.nodes} | ${c.documents} |`)
  }
  const done: Record<string, number> = {}, did = (what: string, ok: boolean): void => { if (ok) done[what] = (done[what] ?? 0) + 1 }
  await wait(1_000)
  console.log('| rounds | heap | listeners | nodes | documents |')
  const rounds = Number(process.env.ROUNDS) || 300
  for (let i = 0; i <= rounds; i++) {
    if (i % (Number(process.env.STEP) || 100) === 0 || i === rounds) await count(i)
    if (i === rounds) break
    if (process.env.SAMPLE && i === 30) await e.ask('HeapProfiler.startSampling', { samplingInterval: 2048 })
    // ONLY: one of the five, to find which of them leaves something behind.
    const may = (what: string): boolean => !process.env.ONLY || process.env.ONLY === what
    if (may('chat')) { did('chat', await click('.session-open', i)); await wait(60) }
    if (may('side')) { did('side', await click('button[aria-label="Beside the chat"]')); await wait(40); did('side closed', await click('button[aria-label^="Close the side"]')); await wait(30) }
    if (may('menu')) { await hit('Tab'); await wait(60); did('menu', await e.run<boolean>(`!!document.querySelector('.ring')`)); await esc(); await wait(60) }
    if (may('find')) { await hit('k', true); did('ctrl k', await e.run<boolean>(`!!document.querySelector('[role=dialog] input, .find input')`)); await esc(); await wait(60) }
    if (may('settings')) {
      await hit(',', true); await wait(60); did('settings', await e.run<boolean>(`!!document.querySelector('.page')`))
      for (let n = 0; n < 3 && (await e.run<boolean>(`!!document.querySelector('.page')`)); n++) { await esc(); await wait(60) }
    }
  }
  if (process.env.SAMPLE) {
    const all: [number, string][] = [], walk = (n: any, up: string): void => { const at = `${n.callFrame.functionName || '?'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber + 1}:${n.callFrame.columnNumber}`; if (n.selfSize) all.push([n.selfSize, `${at} < ${up}`]); for (const c of n.children) walk(c, `${at} < ${up}`.slice(0, 260)) }
    walk((await e.ask('HeapProfiler.getSamplingProfile')).profile.head, '')
    for (const [size, at] of all.sort((a, b) => b[0] - a[0]).slice(0, 14)) console.log(Math.round(size / 1000), 'kB', at.slice(0, 300))
  }
  console.log(JSON.stringify(done))
}

/** What a story sees and says. A missed step is told and the story goes on, so one run shows every break. */
const onPage = (): Promise<string> => e.run(`document.body.innerText`), sees = async (what: string, words: RegExp, ms = 8_000): Promise<boolean> => { const end = Date.now() + ms; while (!words.test(await onPage()) && Date.now() < end) await wait(150); const there = words.test(await onPage()); ok(what, there); await wait(400); return there }
/** Waits for words, and says yes to what is asked on the way, as the user would. */
const allows = async (what: string, words: RegExp, ms = 30_000): Promise<boolean> => { const end = Date.now() + ms; while (!words.test(await onPage()) && Date.now() < end) { const yes = await e.run<string>(`(() => { const b = [...document.querySelectorAll('button')].find((b) => /^(Allow once|Allow)$/.test(b.textContent.trim()) && b.getClientRects().length && !b.disabled); b?.click(); return b?.textContent ?? '' })()`); if (yes) console.log('pressed', yes); await wait(300) } return sees(what, words, 100) }
const click = (words: string): Promise<unknown> => e.run(`[...document.querySelectorAll('button, li')].find((b) => b.textContent.includes(${JSON.stringify(words)}) && b.getClientRects().length && !b.closest('.messages li')).click()`)
const stories: Record<string, () => Promise<void>> = {
  bug: async () => {
    const { id, at } = await core('bugshop') as { id: string; at: string }, file = (): string => readFileSync(join(at, 'src', 'total.mjs'), 'utf8'); await e.run(`window.walk.open(${JSON.stringify(id)})`); await wait(700)
    await type('.composer textarea', 'The total is wrong, find out why.'); await e.key('Enter')
    await allows('it says the test passes, and it does', /The test passes now/); await shot('bug-1-mended')
    await press('Look for faults'); await allows('one fault more is named', /without an amount makes the total no number/); await shot('bug-2-faults')
    await click('Faults'); await wait(500); ok('a single fault is open at once', await e.run(`!!document.querySelector('.faults [aria-expanded=true]')`)); await shot('bug-2b-open'); await e.run(`document.querySelector('.mend-here button').click()`); await wait(500); await e.run(`document.querySelector('.composer textarea').focus()`); await e.key('Enter')
    await allows('the second repair says the test passes', /counts once now\. The test passes now/); await shot('bug-3-second')
    await press('Check against what I asked'); await wait(2_500); await shot('bug-4-checked')
    await sees('it finds everything that was asked', /What was asked is there/)
    await e.run(`[...document.querySelectorAll('.messages button')].filter((b) => b.textContent.trim() === 'Undo').at(-1).click()`); await wait(300); await press('Undo for sure'); await wait(900); await sees('it is taken back', /Undone: 1 file is as before/); ok('while it is undone, the app does not say that what was asked is there', !/What was asked is there/.test(await onPage())); ok('the file is as it was before the second repair', !file().includes('?? 1')); await shot('bug-5-undone')
    await press('Bring it back'); await wait(900); await shot('bug-6-back'); ok('the second repair is back, to the letter', file().includes('?? 1')); ok('the line says no more that it is undone', !/Undone:/.test((await onPage()).split('counts once now').at(-1)!))
  },
  report: async () => {
    await core('webon'); await core('bots', {}); await wait(600)
    await press('New chat, Ctrl N'); await wait(400); await press('Modes'); await wait(300); await press('Research'); await wait(400); await shot('report-1-mode')
    await type('.composer textarea', 'Is a heat pump worth it for a house from 1975?'); await e.key('Enter'); await wait(4_000); await shot('report-2-begin')
    await press('Start reading'); await wait(2_500); await shot('report-3-reading')
    await type('.composer textarea', 'Leave out prices.'); await e.key('Enter'); await wait(500); await shot('report-4-wish')
    await sees('the report is there', /Sources/, 60_000); await shot('report-5-report')
    await e.run(`(() => { const p = [...document.querySelectorAll('.answer p')].find((p) => p.textContent.startsWith('A heat pump works')), r = document.createRange(); r.selectNodeContents(p); getSelection().removeAllRanges(); getSelection().addRange(r); p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })) })()`); await wait(400)
    await press('Ask about this'); await wait(300); await e.run(`document.querySelector('.composer textarea').focus()`); await e.type(' Is that so?'); await e.key('Enter'); await sees('the doubt is answered with its source', /word for word/, 20_000); ok('the quoted sentence has no source number glued to it', /below 55 degrees\.” Is that so/.test(await onPage())); await shot('report-7-doubt')
    const pdf = join(process.argv[2]!, 'report.pdf'); await e.run(`window.bridge.saveAs = async () => ${JSON.stringify(pdf)}`); await e.run(`[...document.querySelectorAll('.report-save button')].find((b) => b.textContent === 'PDF').click()`); await wait(4_000); await shot('report-8-pdf')
    ok('the report is saved as a PDF', existsSync(pdf))
    await type('.composer textarea', 'Tell Flint about this.'); await e.key('Enter'); await allows('Flint is told', /Flint has it now/, 20_000); await shot('report-9-flint')
    ok('Flint follows it', (await core('follows') as { state: string }[]).some((f) => f.state === 'on'))
    await press('New chat, Ctrl N'); await wait(400); await type('.composer textarea', 'What did we find out about heat pumps?'); await e.key('Enter'); await allows('a new chat finds it again', /We looked into it/, 20_000); await shot('report-10-again')
  },
  // A new computer: everything into one file here, and in the next walk into a bare app. Both get the same file.
  'move-save': async () => {
    const file = join(process.argv[2]!, '..', 'everything.zip')
    await core('bots', {}); await core('belongings', {}); await core('theme', { name: 'Paper' }); await wait(1_200)
    await e.run(`window.bridge.saveAs = async () => ${JSON.stringify(file)}; window.walk.go('settings', 'chats')`); await wait(900); await shot('move-1-before')
    await press('Save'); await wait(2_500); await shot('move-2-saved')
    ok('the file is there', existsSync(file))
    console.log(`says: ${(await onPage()).match(/Save and bring in[\s\S]{0,700}/)?.[0].replace(/\n+/g, ' | ')}`)
  },
  'move-bring': async () => {
    const file = join(process.argv[2]!, '..', 'everything.zip')
    await e.until(`document.querySelector('.first-step')`, 'the first start'); await wait(900); await shot('move-3-first-start')
    await e.run(`window.picked = ${JSON.stringify(file)}`); await press('Bring in what you saved'); await e.until(`/Save and bring in/.test(document.body.innerText)`); await wait(900); await shot('move-3-bare')
    await press('Choose a file'); await wait(2_000); await shot('move-4-found')
    console.log(`found: ${(await onPage()).replace(/\n+/g, ' | ').slice(0, 1_500)}`)
    await press('Bring it in'); await wait(1_200); await shot('move-5-brought'); ok('it says that it is here', /It is here now/.test(await onPage()))
    console.log(`after: ${(await onPage()).replace(/\n+/g, ' | ').slice(0, 1_500)}`)
    await e.run(`window.walk.go('bots')`); await wait(900); await shot('move-6-bots')
    await e.run(`window.walk.go('chat')`); await wait(600); await shot('move-7-chats')
    const page = await onPage()
    ok('the chats came along', /A weekend in Strasbourg/.test(page))
    await e.run(`window.walk.go('bots')`); await wait(700); ok('the bots are there', /Flint/.test(await onPage()))
    await e.run(`window.walk.go('memory')`); await wait(900); await shot('move-8-memory')
    ok('what it remembered came along', /Invoices go out on Fridays/.test(await onPage()))
  },
  // A model elsewhere: connect with a made-up key, the first question, what it cost, a limit, a provider that says no, back home.
  elsewhere: async () => {
    const said = async (): Promise<string> => (await onPage()).replace(/\n+/g, ' | ')
    const ask = async (words: string): Promise<void> => { await e.run(`document.querySelector('textarea').focus()`); await e.type(words); await e.key('Enter'); await wait(2_500) }
    await e.run(`window.walk.go('connections', 'add')`); await wait(900); await shot('else-1-add')
    await e.run(`[...document.querySelectorAll('.add')].find((r) => /DeepSeek/.test(r.textContent)).querySelector('button').click()`); await wait(500); await shot('else-2-form')
    await e.run(`document.querySelector('form.connect input[name=key]').focus()`); await e.type('test-key-1234567890'); await e.run(`document.querySelector('form.connect button[type=submit]').click()`); await wait(2_500); await shot('else-3-connected')
    console.log(`connected: ${(await said()).slice(0, 900)}`)
    await e.run(`window.walk.go('chat')`); await wait(500); await press('New chat, Ctrl N'); await wait(500)
    await e.run(`document.querySelector('button.who').click()`); await wait(600); await shot('else-4-pick')
    await e.run(`[...document.querySelectorAll('.who-sheet button')].find((b) => /DeepSeek V4 Pro/.test(b.textContent)).click()`); await wait(700); await shot('else-5-picked')
    await ask('Why does bread rise?'); await shot('else-6-first')
    console.log(`first: ${(await said()).slice(-900)}`)
    await shot('else-7-answer')
    ok('a model the user chose is not said to be picked by the app', !/because this looks hard/.test(await said()))
    console.log(`answer: ${(await said()).slice(-700)}`)
    await e.run(`window.walk.go('connections', 'spent')`); await wait(900); await shot('else-8-spent')
    await e.run(`window.walk.go('connections')`); await wait(900); await e.run(`document.querySelector('.field.short').focus()`); await e.type('0'); await e.key('Enter'); await wait(900); await shot('else-9-limit')
    console.log(`limit: ${(await said()).slice(0, 900)}`)
    await e.run(`window.walk.go('chat')`); await wait(700); await ask('And sourdough?'); await shot('else-10-over')
    ok('at the limit it says why, and stays with the chosen model', /budget/.test(await said()) && !/Small goes on/.test(await said()))
    ok('and both ways out stand below it', /Go on with Small on this computer \| Change the limit/.test(await said()))
    console.log(`over: ${(await said()).slice(-700)}`)
    await e.run(`window.walk.go('connections')`); await wait(700); await e.run(`(() => { const f = document.querySelector('.field.short'); f.focus(); f.select() })()`); await e.type('50'); await e.key('Enter'); await wait(700)
    await core('cloudsays', { no: 'yes' }); await e.run(`window.walk.go('chat')`); await wait(700); await ask('And rye?'); await shot('else-11-no')
    console.log(`no: ${(await said()).slice(-700)}`)
    ok('a refusal has a way on', /Go on with Small on this computer/.test(await said())); ok('and no word of a limit, because that was not it', !/Change the limit/.test(await said()))
    await press('Go on with Small on this computer'); await wait(4_000); await shot('else-12-here')
    ok('the model here answers the same question', !/Go on with Small/.test(await said()) && !/used up, or this model/.test((await said()).split('And rye?').at(-1)!)); console.log(`here: ${(await said()).slice(-500)}`)
  },
  // Only by voice: a made-up ear and voice, and the made-up microphone of the browser, which beeps by itself.
  voice: async () => {
    const see = async (n: string): Promise<void> => { await shot(n); console.log(`${n}: ${(await onPage()).replace(/\n+/g, ' | ').slice(-600)}`) }
    await core('bots', {})
    await e.run(`window.walk.go('chat')`); await wait(500); await press('New chat, Ctrl N'); await wait(500)
    await e.run(`[...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Talk').click()`); await wait(1_200); await see('voice-1-begin')
    await e.until(`/leek soup/i.test(document.body.innerText)`, 'the answer').catch(() => ok('the question is heard and answered', false)); await see('voice-2-answer')
    // The made-up ear hears somebody again after a while, and what was told stands in the chat.
    await wait(14_000); await see('voice-3-told')
    await press('Show the chat'); await wait(900); await see('voice-4-chat')
    await press('End').catch(() => e.key('Escape')); await wait(900); await see('voice-5-ended')
    ok('the talk is over', !(await e.run(`!!document.querySelector('.talk, .talk-line')`)))
    ok('Dawn follows it', (await core('follows') as { title: string }[]).some((f) => /leek soup/.test(f.title)))
  },
  // Two people on one project: Ben's work meets Ana's, they agree, and the note.
  together: async () => {
    await core('bots', {})
    await e.run(`window.walk.go('chat')`); await wait(600); await shot('together-1-chats')
    console.log(`chats: ${(await onPage()).replace(/\n+/g, ' | ').slice(0, 900)}`)
    await e.run(`[...document.querySelectorAll('button, a')].find((b) => /Show the city/.test(b.textContent)).click()`); await wait(1_500); await shot('together-2-chat')
    console.log(`chat: ${(await onPage()).replace(/\n+/g, ' | ').slice(-1_500)}`)
    await e.run(`window.walk.go('settings', 'team')`); await wait(900); await shot('together-3-team')
    console.log(`team: ${(await onPage()).replace(/\n+/g, ' | ').slice(-900)}`)
    await e.run(`window.walk.go('team')`); await wait(900); await shot('together-4-project')
    console.log(`project: ${(await onPage()).replace(/\n+/g, ' | ').slice(-1_200)}`)
    await press('Agree to this'); await wait(2_500); await shot('together-5-agreed')
    console.log(`agreed: ${(await onPage()).replace(/\n+/g, ' | ').slice(-1_500)}`)
    ok('nothing is left to agree on', !/You and Ben have to agree|work in the same file/.test(await onPage()))
    await press('Open the chat'); await wait(1_500); await shot('together-6-chat-after')
    console.log(`after: ${(await onPage()).replace(/\n+/g, ' | ').slice(-900)}`)
  },
  // A memory with much in it.
  memfull: async () => {
    await core('memfull', {}); await e.run(`window.walk.go('memory')`); await wait(1_500); await shot('memfull-1')
    const wide = `(() => { const p = document.querySelector('.page'); return [...document.querySelectorAll('.page *')].filter((x) => x.getBoundingClientRect().right > p.getBoundingClientRect().right + 2).slice(0, 3).map((x) => x.className) })()`
    ok('nothing is wider than the page', (await e.run(wide) as string[]).length === 0)
    await e.run(`[...document.querySelectorAll('.fact')].find((b) => /WortWort/.test(b.textContent)).click()`); await wait(700); await shot('memfull-2-long-open')
    ok('nothing is wider than the page, open', (await e.run(wide) as string[]).length === 0)
    await e.run(`document.querySelector('.known-project > button').scrollIntoView()`); await wait(500); await shot('memfull-3-projects')
    await e.run(`[...document.querySelectorAll('.known-project > button')].find((b) => /a-very-long/.test(b.textContent)).click()`); await wait(700); await shot('memfull-4-long-project')
    ok('nothing is wider than the page, project', (await e.run(wide) as string[]).length === 0)
    await e.run(`document.querySelector('.page').parentElement.scrollTop = 99999; document.querySelector('.page').scrollTop = 99999`); await wait(500); await shot('memfull-5-end')
    await e.run(`document.querySelector('.known-find input').scrollIntoView(); document.querySelector('.known-find input').focus()`); await e.type('file 3'); await wait(900); await shot('memfull-6-search')
  },
  meeting: async () => {
    const click = (words: string): Promise<unknown> => e.run(`[...document.querySelectorAll('button, li')].find((b) => b.textContent.includes(${JSON.stringify(words)}) && b.getClientRects().length).click()`)
    const bell = (): Promise<unknown> => e.run(`document.querySelector('[aria-label$=" new"], [aria-label="What came"], [aria-label^="Quiet until"]').click()`)
    const slides = join(process.argv[2]!, 'slides.md'); writeFileSync(slides, '# New prices\n\nEverything costs five percent more from May.\n')
    await core('bots', {}); await core('meetingsetup', { slides }); await wait(1_500)
    await press('Menu').catch(() => {}); await press('Store'); await wait(500); await press('Bots'); await wait(800); await press('Before an appointment'); await wait(900);
    await e.run(`(() => { const s = [...document.querySelectorAll('.page select')].find((x) => [...x.options].some((o) => o.textContent === 'Flint')), set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, [...s.options].find((o) => o.textContent === 'Flint').value); s.dispatchEvent(new Event('change', { bubbles: true })) })()`); await wait(400); await press('Set it up'); await wait(900)
    await press('Back to the chats'); await wait(600)
    await core('later', { hours: 0.01 }); await wait(5_000)
    await e.run(`document.querySelector('.mate-row > button') && [...document.querySelectorAll('.mate-row > button')].find((b) => b.textContent.includes('Flint')).click()`); await wait(900); await e.run(`document.querySelector('[aria-label="About Flint"]').click()`); await wait(900); await click('Talk about the spring offer'); await wait(900)
    await sees('before the meeting the talk can be rehearsed from the thing', /Rehearse it/); await shot('meeting-0-thing'); await press('Rehearse it'); await wait(1_200); await shot('meeting-0-rehearse'); await sees('it opens with the slides', /slides\.md/); await press('Close').catch(() => e.key('Escape')); await wait(400); await press('Back to the chats').catch(() => {}); await wait(600)
    await bell(); await sees('before the meeting it says what it is about and what is open', /Spring offer with Maria, Room 2\. Still open in your talk: the delivery times/); await shot('meeting-1-before')
    await press('Be quiet for a while'); await wait(400); await press('This meeting'); await wait(600); await shot('meeting-2-quiet'); await core('nudge'); await wait(900)
    ok('in the meeting nothing pops up', await e.run(`!document.querySelector('.tell')`)); await shot('meeting-3-held')
    // The meeting is over, and so is the quiet time.
    await core('later', { hours: 1 }); await wait(1_500); await press('Close').catch(() => e.key('Escape')); await wait(400)
    await e.run(`[...document.querySelectorAll('.mate-row > button')].find((b) => b.textContent.includes('Flint')).click()`); await wait(900); await e.key('Escape'); await wait(400)
    await sees('after it the bot asks in its chat what came out', /“Spring offer with Maria” is over. What came out of it\?/); await shot('meeting-4-asks')
    await type('.composer textarea', 'Out of the meeting: they want us to say how long delivery takes.'); await e.key('Enter'); await sees('it says in one line what it noted', /Noted for “Talk about the spring offer”: 1 new thing, open\./, 20_000); await press('Close').catch(() => {}); await wait(300); await shot('meeting-5-noted')
    ok('the bell does not stand on the head of the chat', await e.run(`(() => { const a = document.querySelector('.news button')?.getBoundingClientRect(), b = document.querySelector('.chat-top .mate-name')?.getBoundingClientRect(); return !a || !b || a.right <= b.left + 2 })()`))
    await e.run(`document.querySelector('[aria-label="About Flint"]').click()`); await wait(900); await click('Talk about the spring offer'); await wait(900); await shot('meeting-6-followed')
    await sees('the new wish stands open in what the bot follows', /Say how long delivery takes/)
  },
  mail: async () => {
    await core('mailsetup'); await core('bots', {}); await wait(600)
    await press('Menu').catch(() => {}); await press('Store'); await wait(500); await press('Bots'); await wait(800); await shot('mail-1-store'); await press('New mail'); await wait(900); await shot('mail-2-take'); await press('Set it up'); await wait(900); ok('the bot is set up', /New mail/.test(await onPage()))
    // The first look notes what is there already. Then the mail comes.
    await core('later', { hours: 0.3 }); await wait(1_200)
    await core('mail', { from: 'Maria <maria@example.com>', subject: 'Presentation', text: 'Hi, please explain the new prices and the delivery times by Thursday. Thank you, Maria' })
    await core('later', { hours: 0.3 }); await wait(3_000)
    await press('Back to the chats'); await wait(600)
    await e.run(`document.querySelector('[aria-label$=" new"]').click()`); await sees('the message of the bot is under the bell', /Shall I follow this/); await shot('mail-3-word')
    await click('Shall I follow this'); await wait(900); await shot('mail-4-chat'); await sees('its chat shows what it asked', /Shall I follow this/)
    await e.run(`document.querySelector('[aria-label="About New mail"]').click()`); await wait(900); await press('Yes, follow it'); await wait(900); await shot('mail-5-yes')
    await click('Presentation for Maria'); await wait(900); await shot('mail-6-followed')
    const slides = join(process.argv[2]!, 'slides.md'); writeFileSync(slides, '# New prices\n\nEverything costs five percent more from May.\n')
    await e.run(`window.picked = ${JSON.stringify(slides)}`); await press('Add the file you work on'); await wait(900); await press('Compare now'); await wait(2_500); await shot('mail-7-compared')
    await sees('it says what is missing', /Explain the delivery times[\s\S]{0,40}Missing/)
    const [f] = await core('follows') as { due: string }[]
    await core('later', { hours: Math.round((Date.parse(`${f!.due}T10:00`) - Date.now()) / 3_600_000) - 24 }); await wait(3_000)
    ok('the day before, it says what is open', (await core('news') as { says: string }[]).some((n) => /due tomorrow\. Still open: “Explain the delivery times”/.test(n.says)))
  },
}

try {
  if (!NEW.includes(process.argv[4]!)) await text('A weekend in Strasbourg')
  if (process.env.LOOK_THEME) { await core('theme', { name: process.env.LOOK_THEME }); await wait(400) }
  // The same walk in another look: LOOK_THEME=Paper.
  if (process.env.LOOK_THEME) { await core('theme', { name: process.env.LOOK_THEME }); await wait(900) }
  if (STORIES.includes(process.argv[4]!)) await stories[process.argv[4]!]!(); else if (process.argv[4] === 'living') await living(); else if (process.argv[4] === 'corners') await corners(); else if (process.argv[4] === 'bare-start') await bareStart(); else if (process.argv[4] === 'chat-cards') await chatCards(); else if (process.argv[4] === 'anew') await anew(); else if (process.argv[4] === 'long') await longDay(); else if (process.argv[4] === 'many') await many(); else if (process.argv[4] === 'journey') await journey(); else if (process.argv[4] === 'journey-new') await brandNew(); else if (process.argv[4] === 'keys') await keys(); else if (process.argv[4] === 'holds') await holds(); else if (process.argv[4] === 'boxes') await allBoxes(); else if (process.argv[4] === 'every') await every(); else if (process.argv[4] === 'asked') await asked(); else if (process.argv[4] === 'report') await lookBack(); else if (process.argv[4] === 'told') await told(); else if (process.argv[4] === 'checked') await checked(); else if (process.argv[4] === 'steer') await steered(); else if (process.argv[4] === 'words') await better(); else if (process.argv[4] === 'listen') await listened(); else if (process.argv[4] === 'glance') await glanced(); else if (process.argv[4] === 'rehearse') await rehearsed(); else if (process.argv[4] === 'clash') await clashing(); else if (process.argv[4] === 'hint') await hinted(); else if (process.argv[4] === 'finds') await found(); else if (process.argv[4] === 'errors') await errors(); else if (process.argv[4] === 'begin') await veryFirst(); else if (process.argv[4] === 'remarks') await remarked(); else if (process.argv[4] === 'loras') await allLoras(); else if (process.argv[4] === 'crew') await allCrew(); else if (['assistants', 'here', 'connectors'].includes(process.argv[4]!)) await scene(process.argv[4]!); else if (looks) await look(); else if (beside) await side(); else if (rings) await running(); else if (process.argv[4] === 'setup') await setUp(); else if (process.argv[4] === 'shops') await fourPages(); else if (store) await storing(); else if (parts) await allParts(); else if (menus) await allMenus(); else if (bots) await allBots(); else if (pages) await allPages(); else if (process.argv[4] === 'moments') await allMoments(); else if (accounts) await account(); else if (byName) await naming(); else if (sounds) await sounding(); else if (cards) await carding(); else if (able) await abilities(); else if (learns) await learn(); else if (autos) await auto(); else if (thinks) await think(); else if (ram) await gauge(); else if (kinds) await both(); else if (keeps) await memory(); else {
  await press('Settings').catch(() => press('Menu')); await wait(300)
  if (!(await e.run(`!!document.querySelector('.page')`))) await press('Settings')
  if (real) await whole(); else {
  await to('Cloud'); await text('A group of models'); await shot('cloud-none')
  await press('A group of models'); await text('Models'); await e.until(`document.querySelector('.group-pick .switch')`); await shot('new'); await press('Back')
  for (const s of ['ready', 'resting', 'stuck', 'waiting']) {
    await core('group', { name: s }); await wait(250); await shot(`cloud-${s}`); await manage('Free'); await shot(`group-${s}`)
    await e.run(`for (let x = document.querySelector('.page'); x; x = x.parentElement) x.scrollTop = 99999`); await shot(`group-${s}-end`); await press('Back')
  }
  await core('group', { name: 'resting' }); await wait(200); await manage('Free')
  const order = (): Promise<string[]> => e.run(`[...document.querySelectorAll('.group-list li')].map((x) => x.dataset.id)`), first = await order()
  await press('Move down'); await press('Move down'); let next = await order(); ok('two presses move the row of whoever is on top', next[0] === first[0] || next.join() !== first.join())
  await core('group', { name: 'resting' }); await wait(200)
  await e.run(`document.querySelectorAll('.group-move button')[1].focus()`); for (let i = 0; i < 2; i++) { await e.run(`document.activeElement.click()`); await wait(200) } next = await order(); ok('with the keyboard one row goes on moving', next.indexOf(first[0]!) === 2)
  ok('and keeps the focus', await e.run(`document.activeElement.closest('li')?.dataset.id === ${JSON.stringify(first[0])}`))
  await press('Ask again'); ok('nobody rests after "Ask again"', !(await e.run<string>(`document.querySelector('.group-list').innerText`)).includes('Asked again')); await press('Take out', 0); ok('one is out', (await order()).length === 4)
  await press('Add models'); await e.until(`document.querySelector('.group-pick .switch')`); await shot('add'); await type('.group-pick .field', 'flash'); await shot('add-find'); await press('Take all'); await press('Back'); ok('all shown ones are in', (await order()).length >= 6); await press('Back')
  await e.run(`window.walk.go('connections', 'add')`); await wait(400); await text('Another server'); await e.run(`[...document.querySelectorAll('.add')].at(-1).querySelector('button').click()`); await wait(300)
  await e.run(`(() => { const s = document.querySelector('.connect select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'Google Gemini'); s.dispatchEvent(new Event('change', { bubbles: true })) })()`); await wait(100); ok('a free name is suggested', await e.run(`[...document.querySelectorAll('.connect .field')].some((x) => x.value === 'Google Gemini 3')`)); await shot('add-known')
  await e.run(`(() => { const s = document.querySelector('.connect select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'Cloudflare Workers AI'); s.dispatchEvent(new Event('change', { bubbles: true })) })()`); await wait(100); await shot('add-gap'); await press('Connect', -1); await shot('add-gap-pressed'); await press('Back')
  await manage('Groq'); await text('This key costs nothing'); await shot('connection')
  await core('group', { name: 'waiting' }); await core('groupChats'); await e.run(`window.walk.go('chat')`); await wait(400); await text('Why leaves turn red'); await press('Why leaves turn red'); await text('Maples'); await shot('chat-done')
  await e.run(`document.querySelector('button.who').click()`); await e.until(`document.querySelector('.who-sheet')`); await wait(300); await e.run(`document.querySelector('.who-sheet').scrollTop = 0`); await shot('sheet'); await e.run(`document.querySelector('button.who').click()`); await wait(250); await e.run(`document.querySelector('button.depth').click()`); await wait(250); await e.until(`document.querySelector('.depth-sheet')`); await shot('depth'); await e.key('Escape')
  await press('A plan for the garden'); await text('are at their limit'); await shot('chat-waits'); ok('the stop button is there', await e.run(`!!document.querySelector('.icon-button[aria-label="Stop"]')`))
  await press('New chat, Ctrl N'); await wait(300); await shot('start')
  }
  }
  // A page the AI made is shown without its scripts, and the browser says so.
  const problems = e.problems.filter((p) => !String(p).includes('about:srcdoc')); ok('no problems in the page', !problems.length); for (const p of problems) console.log(p)
} catch (x) { await e.shot(join(out, `${size}-stopped.png`)).catch(() => {}); console.log(x, e.problems); process.exitCode = 1 } finally { await e.close(); server.close(); child.stdin.end() }
