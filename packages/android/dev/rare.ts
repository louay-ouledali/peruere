/**
 * Every page of the window in the rare cases, as pictures and as a list. `node packages/android/dev/rare.ts <folder> [1440x900] [page]`
 * Needs a build of the window with VITE_LOOK=1, its place in LOOK_OUT when it isn't the usual one. One browser and one core at a time.
 * The list goes to `source/map/rare.md` beside the project, or to the file in RARE_LIST.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, extname, join, relative } from 'node:path'
import { createInterface } from 'node:readline'
import { eyes, faults, type Eyes } from './eyes.ts'

const [out = 'rare', size = '1440x900', only] = process.argv.slice(2), [width, height] = size.split('x').map(Number) as [number, number]
const ROOT = join(import.meta.dirname, '../../..'), SOURCE = join(ROOT, 'packages/desktop/src/renderer/src')
const WWW = process.env.LOOK_OUT ? join(process.env.LOOK_OUT, 'renderer') : join(ROOT, 'packages/desktop/out/renderer'), LIST = process.env.RARE_LIST ?? join(ROOT, '../source/map/rare.md')
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' }
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
mkdirSync(out, { recursive: true }); mkdirSync(dirname(LIST), { recursive: true })

type State = 'usual' | 'empty' | 'much' | 'gone' | 'fails' | 'slow' | 'rtl' | 'large' | 'small'
const STATES: State[] = (process.env.RARE_STATES?.split(',') as State[] | undefined) ?? ['usual', 'empty', 'much', 'gone', 'fails', 'slow', 'rtl', 'large', 'small']
const PAGES: [string, string | null][] = [
  ...['chat', 'look', 'settings', 'voice', 'permissions', 'better', 'computer', 'web', 'memory', 'programs', 'phone', 'team', 'store', 'services', 'ready', 'loras', 'models', 'connections', 'bots', 'schedules'].map((s) => [s, null] as [string, null]),
  ['settings', 'about'], ['settings', 'chats'], ['permissions', 'allowed'], ['permissions', 'accounts'], ['web', 'whole'], ['web', 'open'], ['connections', 'add'], ['connections', 'spent'], ['connections', 'new-group'],
  ['models', 'roles'], ['models', 'code'], ['models', 'others'], ['phone', 'safe'], ['team', 'share'], ['computer', 'combinations'], ['computer', 'optimizations'], ['better', 'profiles'], ['better', 'measure'], ['better', 'learned'], ['bots', 'add'], ['bots', 'new'],
]

/** The pages' own requests can be made to fail or to take long. It stands in front of every script. */
const SPOIL = `(()=>{const send=WebSocket.prototype.send;WebSocket.prototype.send=function(d){let m;try{m=JSON.parse(d)}catch{}window.__sent=(window.__sent||0)+1;if(m&&m.method&&window.__fail){setTimeout(()=>this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({id:m.id,ok:false,error:'This did not work. Try again.'})})),10);return}if(m&&m.method&&window.__slow){setTimeout(()=>send.call(this,d),3000);return}send.call(this,d)}})();`

/** Two things that look wrong to a person: something that seems to be a button and is none, and a button that seems to be text. */
function looks(): string[] {
  const out: string[] = [], says = (x: Element): string => `“${(x.textContent ?? '').trim().slice(0, 40)}” ${x.tagName.toLowerCase()}.${String(x.className).split(' ')[0]}`
  const seen = (x: Element): boolean => x.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && x.getBoundingClientRect().width > 4
  const filled = (s: CSSStyleDeclaration): boolean => s.backgroundColor !== 'rgba(0, 0, 0, 0)' || s.backgroundImage !== 'none'
  for (const x of document.querySelectorAll('.page span, .page em, .page small, .page b, .page strong, .page p')) {
    if (x.children.length || !x.textContent!.trim() || x.textContent!.trim().length > 30 || !seen(x) || x.closest('button, a, label, summary, [role], pre, code')) continue
    const s = getComputedStyle(x), r = x.getBoundingClientRect()
    if ((s.textDecorationLine.includes('underline') || (filled(s) && parseFloat(s.borderRadius) > 0)) && r.height <= 44) out.push(`SEEMS A BUTTON ${says(x)}`)
  }
  for (const x of document.querySelectorAll('.page button')) {
    if (!x.textContent!.trim() || !seen(x) || x.querySelector('svg, img') || x.getAttribute('role') || x.closest('li, nav, [role=tablist], [role=menu], [role=listbox], .strip, .place-head')) continue
    const s = getComputedStyle(x)
    if (!filled(s) && !s.textDecorationLine.includes('underline') && parseFloat(s.borderTopWidth) === 0 && s.boxShadow === 'none' && s.color === getComputedStyle(x.parentElement!).color) out.push(`SEEMS TEXT ${says(x)}`)
  }
  return out
}

/** Where a finding comes from: the file and line with these words, else with this class. */
const files: { path: string; lines: string[] }[] = []
const walk = (folder: string): void => { for (const f of readdirSync(folder, { withFileTypes: true })) if (f.isDirectory()) walk(join(folder, f.name)); else if (f.name.endsWith('.tsx')) files.push({ path: relative(ROOT, join(folder, f.name)).replaceAll('\\', '/'), lines: readFileSync(join(folder, f.name), 'utf8').split('\n') }) }
walk(SOURCE)
function from(finding: string): string {
  const words = /“([^”]{3,})”/.exec(finding)?.[1]?.split('\n')[0], cls = /\.([a-z][\w-]*)/.exec(finding)?.[1]
  for (const look of [words, cls && `"${cls}`, cls]) {
    if (!look) continue
    for (const f of files) { const n = f.lines.findIndex((l) => l.includes(look)); if (n >= 0) return `${f.path}:${n + 1}` }
  }
  return 'not found'
}

/** finding -> where it was seen */
const found = new Map<string, Set<string>>()
const note = (finding: string, page: string, state: State): void => { const key = finding.replace(/\d+x\d+ /, ''); (found.get(key) ?? found.set(key, new Set()).get(key)!).add(`${page} (${state})`) }
const write = (): void => writeFileSync(LIST, `# The rare cases, ${size}\n\nOne line per finding: what is wrong, where in the code, and on which page in which state. LOOK: it is about the look.\n\n${[...found].sort().map(([f, at]) => `- ${/^(CUT|COVERED|OUTSIDE|SEEMS|SMALL|WIDER)/.test(f) ? 'LOOK ' : ''}${f} | ${from(f)} | ${[...at].slice(0, 4).join(', ')}${at.size > 4 ? ` and ${at.size - 4} more` : ''}`).join('\n')}\n`)

async function run(state: State): Promise<void> {
  const child = spawn(process.execPath, [join(import.meta.dirname, 'core.ts'), ...(state === 'empty' ? [] : ['seed'])], { stdio: ['pipe', 'pipe', 'inherit'] }), answers: ((a: any) => void)[] = [], begun = new Promise((r) => answers.push(r))
  createInterface({ input: child.stdout }).on('line', (l) => { if (l.startsWith('{')) answers.shift()?.(JSON.parse(l)) })
  const core = (what: string, more: object = {}): Promise<any> => new Promise((ok, no) => { answers.push((a) => (a.error ? no(new Error(a.error)) : ok(a.result))); child.stdin.write(`${JSON.stringify({ do: what, ...more })}\n`) })
  const ask = (method: string, input?: unknown): Promise<any> => core('ask', { method, ...(input === undefined ? {} : { input: JSON.stringify(input) }) })
  let e: Eyes | null = null
  let bridge = ''
  const server = createServer((q, r) => {
    if (q.url === '/bridge.js') return void r.writeHead(200, { 'content-type': 'text/javascript' }).end(bridge)
    const at = q.url === '/' ? 'index.html' : q.url!.slice(1).split('?')[0]!, f = join(WWW, at)
    if (at.includes('..') || !existsSync(f)) return void r.writeHead(404).end()
    r.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' }).end(at === 'index.html' ? readFileSync(f, 'utf8').replace('<head>', '<head><script src="/bridge.js"></script>') : readFileSync(f))
  })
  try {
    await begun
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`, door = await core('window', { origin })
    bridge = `${SPOIL}window.bridge={look:()=>{},service:async()=>(${JSON.stringify(door)}),pick:async()=>null,saveAs:async()=>null,openFile:async()=>'',loading(){},name:{sign(){},called(){},onAway(){},onStop(){}},onServiceRestart(){},side:{pages:async()=>({tabs:[],on:null,shown:0}),open:async()=>true,place(){},press(){},point:async()=>null,onSeek(){},onFound:()=>()=>{},find(){},onPages:()=>()=>{}}}`
    if (state === 'much') {
      for (let i = 0; i < 200; i++) await ask('sessions.create', { kind: 'chat' })
      for (let i = 0; i < 40; i++) await ask('notes.write', { text: `Note ${i}\n${'A line of it. '.repeat(20)}` })
      const [first] = await ask('sessions.list'); await ask('sessions.update', { id: first.id, title: 'x'.repeat(200) })
      await ask('bots.add', { name: 'Bartholomew the very thorough helper 40x', line: 'Reads all of it' }).catch((x: unknown) => console.log('no long bot:', String(x).slice(0, 100)))
    }
    if (state === 'rtl') { const all = await ask('sessions.list'); for (const [i, s] of (all as { id: string }[]).slice(0, 12).entries()) await ask('sessions.update', { id: s.id, title: `رحلة إلى مدينة ستراسبورغ في نهاية الأسبوع ${i + 1}` }) }
    if (state === 'large') await core('theme', { letters: 'book' })
    e = await eyes(origin, ...(state === 'small' ? [720, 600] as const : [width, height] as const), false, [], false)
    await e.until(`window.walk && !document.querySelector('.loading')`, 'the window')
    await wait(800)
    const go = (screen: string, deep: string | null): Promise<unknown> => e!.run(`window.walk.go(${JSON.stringify(screen)}, ${JSON.stringify(deep)})`)
    if (state === 'gone') { await go('chat', null); await core('away') }
    if (state === 'fails' || state === 'slow') await e.run(`window.__${state === 'fails' ? 'fail' : 'slow'} = true`)
    for (const [screen, deep] of PAGES) {
      const page = deep ? `${screen}/${deep}` : screen
      if (only && screen !== only && page !== only) continue
      try {
        await go(screen, deep); await wait(Number(process.env.RARE_WAIT) || (state === 'usual' ? 350 : 250))
        await e.shot(join(out, `${state}-${page.replace('/', '_')}.png`))
        for (const f of await e.run<string[]>(`(${faults.toString()})()`)) note(f, page, state)
        for (const f of await e.run<string[]>(`(${looks.toString()})()`)) note(f, page, state)
        if (await e.run<boolean>(`document.documentElement.scrollWidth > innerWidth`)) note('WIDER than the window', page, state)
        if (await e.run<boolean>(`!document.querySelector('#root')?.firstElementChild`)) { note('CRASHED: nothing is left of the window', page, state); break }
        if (state === 'usual') await dead(e, page, () => go(screen, deep), state)
      } catch (x) { note(`STOPPED “${String(x).split('\n')[0]!.slice(0, 120)}”`, page, state) }
    }
    for (const p of e.problems) note(`ERROR in the page: ${p.split('\n')[0]!.slice(0, 160)}`, 'somewhere', state)
  } finally {
    write()
    await e?.close(); server.closeAllConnections(); server.close()
    child.stdin.end(); await new Promise((r) => { child.on('exit', r); setTimeout(() => { child.kill(); r(0) }, 5_000).unref() })
  }
}

/** A button that does nothing: no change on the page, no request, no other place for the keyboard. Those that delete or leave are not pressed. */
async function dead(e: Eyes, page: string, back: () => Promise<unknown>, state: State): Promise<void> {
  const all = `[...document.querySelectorAll('.page button')].filter((b) => !b.disabled && b.getClientRects().length && !b.closest('.strip, .place-head') && !/delete|remove|forget|empty|stop|sign|quit|restart|send/i.test(b.textContent + (b.getAttribute('aria-label') ?? '')) && b.getAttribute('aria-pressed') !== 'true' && b.getAttribute('aria-selected') !== 'true' && b.getAttribute('aria-checked') !== 'true')`
  const many = Math.min(await e.run<number>(`${all}.length`), 20)
  for (let i = 0; i < many; i++) {
    await back(); await wait(120)
    const what = await e.run<string | null>(`new Promise((done) => { const b = ${all}[${i}]; if (!b) return done(null); let changed = 0; const o = new MutationObserver((l) => { changed += l.length }); o.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true }); const sent = window.__sent ?? 0, focus = document.activeElement, scroll = document.querySelector('.page')?.scrollTop; b.click(); setTimeout(() => { o.disconnect(); done(changed || (window.__sent ?? 0) !== sent || (document.activeElement !== focus && document.activeElement !== b) || document.querySelector('.page')?.scrollTop !== scroll ? null : '“' + (b.textContent.trim() || b.getAttribute('aria-label') || '').slice(0, 40) + '” button.' + String(b.className).split(' ')[0]) }, 250) })`)
    if (what) note(`DEAD ${what}`, page, state)
    await e.key('Escape')
  }
}

for (const state of STATES) { console.log(state); await run(state).catch((x: unknown) => { note(`STOPPED “${String(x).split('\n')[0]!.slice(0, 120)}”`, 'the whole walk', state); write(); console.log(String(x)) }) }
console.log(`${found.size} findings in ${LIST}`)
