/**
 * The phone's screens in the rare cases, as pictures and as a list. `node packages/android/dev/narrow.ts <folder> [360x800] [state]`
 * Needs `npm run build -w packages/android`. One browser and one core at a time.
 * The list goes to `source/map/rare-phone.md` beside the project, or to the file in RARE_LIST.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { eyes, faults, type Eyes } from './eyes.ts'
import { stand } from './stand.ts'

const [out = 'narrow', sizes = '360x800,320x640,412x915', only] = process.argv.slice(2)
const LIST = process.env.RARE_LIST ?? join(import.meta.dirname, '../../../../source/map/rare-phone.md')
const STATES = ['usual', 'empty', 'much', 'gone', 'fails', 'slow', 'rtl', 'large'].filter((s) => !only || only.split(',').includes(s))
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
mkdirSync(out, { recursive: true }); mkdirSync(dirname(LIST), { recursive: true })

/** The page's own requests can be made to fail or to take long. */
const SPOIL = `(()=>{const send=WebSocket.prototype.send;WebSocket.prototype.send=function(d){let m,f;try{m=JSON.parse(d);f=m.do==='send'?JSON.parse(m.text):null}catch{}if(f&&f.method&&window.__fail){setTimeout(()=>this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({say:'frame',text:JSON.stringify({id:f.id,ok:false,error:'It failed for the test.'})})})),30);if(m.id)this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({id:m.id,ok:true,result:null})}));return}if(f&&f.method&&window.__slow)return void setTimeout(()=>send.call(this,d),60000);return send.call(this,d)}})()`
/** Letters as large as a phone set to 130 % shows them. */
const LARGE = `(()=>{const all=[...document.querySelectorAll('body, body *')].filter((x)=>!x.dataset.larger&&!x.closest('svg')),to=all.map((x)=>parseFloat(getComputedStyle(x).fontSize)*1.3);all.forEach((x,i)=>{x.dataset.larger='1';x.style.fontSize=to[i]+'px'})})()`
/** Lower than a finger, or wider than the screen. */
function touch(): string[] {
  const out: string[] = [], over = document.querySelector('.up, dialog[open]') ?? document.querySelector('.page-of-stack:last-child') ?? document.body
  if (document.documentElement.scrollWidth > innerWidth) out.push('WIDER than the screen')
  for (const x of [...over.querySelectorAll('button, select, input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file])'), ...document.querySelectorAll('.tabbar button')]) {
    const r = x.getBoundingClientRect()
    if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight || x.closest('p, li > span, [inert], [aria-hidden=true], .unseen') || !x.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    // What a press on the row around it does as well.
    // Also where an unseen part around it, or the whole row, takes the press.
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2, takes = (y: number): boolean => { const hit = document.elementFromPoint(cx, y); return !!hit && (hit === x || x.contains(hit)) }
    if (r.height < 43.5 && !x.closest('label') && !(takes(cy - 21) && takes(cy + 21))) out.push(`LOW ${Math.round(r.height)} “${(x.textContent!.trim() || x.getAttribute('aria-label') || x.getAttribute('placeholder') || '').slice(0, 30)}” ${x.tagName.toLowerCase()}.${String(x.className).split(' ')[0]}`)
  }
  return out
}

/** finding -> where it was seen */
const found = new Map<string, Set<string>>()
const note = (finding: string, where: string): void => { const key = finding.replace(/\d+x\d+ /, ''); (found.get(key) ?? found.set(key, new Set()).get(key)!).add(where) }
const write = (): void => writeFileSync(LIST, `# The phone in the rare cases\n\nOne line per finding, with the screen, state and size. \n\n${[...found].sort().map(([f, at]) => `- ${f} — ${[...at].slice(0, 4).join(', ')}${at.size > 4 ? ` and ${at.size - 4} more` : ''}`).join('\n')}\n`)

async function run(state: string, size: string): Promise<void> {
  const [w, h] = size.split('x').map(Number) as [number, number], s = await stand({ seed: state !== 'empty' })
  let e: Eyes | null = null
  const ask = (method: string, input?: unknown): Promise<any> => s.core('ask', { method, ...(input === undefined ? {} : { input: JSON.stringify(input) }) })
  try {
    if (state === 'much') {
      for (let i = 0; i < 200; i++) await ask('sessions.create', { kind: 'chat' })
      const [first] = await ask('sessions.list'); await ask('sessions.update', { id: first.id, title: 'x'.repeat(200) })
      for (let i = 0; i < 12; i++) await ask('bots.add', { name: i ? `Helper number ${i}` : 'Bartholomew the very thorough helper 40x', line: 'Reads all of it and says what it found', character: 'Brief.', modelId: null, effort: null, speed: null, tools: [], memory: 'shared', permission: 'ask-risky', quiet: null, reads: [] }).catch((x: unknown) => console.log('no bot:', String(x).slice(0, 100)))
    }
    if (state === 'rtl') for (const [i, x] of ((await ask('sessions.list')) as { id: string }[]).slice(0, 12).entries()) await ask('sessions.update', { id: x.id, title: `رحلة إلى مدينة ستراسبورغ في نهاية الأسبوع ${i}` })
    e = await eyes(s.url, w, h)
    await e.ask('Page.addScriptToEvaluateOnNewDocument', { source: SPOIL }); await e.run('location.reload()'); await wait(600)
    await e.until(`document.querySelector('.tabbar') && !document.querySelector('.away')`, 'the app')
    await wait(500)
    if (state === 'rtl') await e.run(`document.documentElement.dir = 'rtl'`)
    if (state === 'gone') s.say('state', { state: 'trying' })
    if (state === 'fails' || state === 'slow') await e.run(`window.__${state === 'fails' ? 'fail' : 'slow'} = true`)
    const look = async (name: string): Promise<void> => {
      await wait(350); if (state === 'large') { await e!.run(LARGE); await wait(80) }
      await e!.shot(join(out, `${size}-${state}-${name.replace(/\W+/g, '_')}.png`))
      const where = `${name} (${state}, ${size})`
      for (const f of [...await e!.run<string[]>(`(${faults.toString()})()`), ...await e!.run<string[]>(`(${touch.toString()})()`)]) if (!f.startsWith('SMALL')) note(f, where)
      if (await e!.run<boolean>(`!document.querySelector('#root')?.firstElementChild`)) note('CRASHED: nothing is left of the app', where)
    }
    /** A touch by the page itself: a row may lie below the edge. Whether something was there. */
    const press = async (code: string): Promise<boolean> => { const ok = await e!.run<boolean>(`(() => { const x = ${code}; if (!x || x.disabled) return false; x.scrollIntoView({ block: 'center' }); x.click(); return true })()`); await wait(450); return ok }
    const home = async (tab: string): Promise<void> => {
      for (let i = 0; i < 4; i++) if (!await press(`document.querySelector('.up') ? document.querySelector('.scrim') ?? [...document.querySelectorAll('.up button')].find((b) => b.textContent === 'Close') : [...document.querySelectorAll('button[aria-label=Back]')].at(-1)`)) break
      await press(`[...document.querySelectorAll('.tabbar button')].find((b) => b.textContent.startsWith(${JSON.stringify(tab)}))`)
    }
    const step = async (name: string, go: () => Promise<boolean>): Promise<void> => { try { if (await go()) await look(name) } catch (x) { note(`STOPPED “${String(x).split('\n')[0]!.slice(0, 100)}”`, `${name} (${state}, ${size})`) } }
    for (const tab of ['Chats', 'Computer', 'Models', 'Settings']) await step(`tab ${tab}`, async () => { await home(tab); return true })
    await home('Settings')
    const rows = await e.run<string[]>(`[...document.querySelectorAll('.scroll.list .item b, .scroll.list .item h3')].map((x) => x.textContent)`)
    for (const row of rows) await step(`settings ${row}`, async () => { await home('Settings'); return press(`[...document.querySelectorAll('.scroll.list .item')].find((x) => x.querySelector('b, h3')?.textContent === ${JSON.stringify(row)})`) })
    await step('a chat', async () => { await home('Chats'); return press(`document.querySelector('.list .item')`) })
    await step('a chat, the model', () => press(`document.querySelector('.mind')`))
    await step('a chat, more', async () => { await home('Chats'); await press(`document.querySelector('.list .item')`); return press(`document.querySelector('button[aria-label=More]')`) })
    await step('new chat', async () => { await home('Chats'); return press(`[...document.querySelectorAll('button')].find((b) => b.textContent === 'New chat' || b.getAttribute('aria-label') === 'New chat')`) })
    await step('a bot, long press', async () => { await home('Chats'); return e!.run<boolean>(`(() => { const x = document.querySelector('.mates button'); if (!x) return false; x.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); return true })()`) })
    await step('a chat with a bot', async () => { await home('Chats'); return press(`document.querySelector('.mates button')`) })
    await step('news', async () => { await home('Chats'); return press(`document.querySelector('button[aria-label^="News"], button[aria-label^="What came"], .bell')`) })
    for (const p of e.problems) note(`ERROR in the page: ${p.split('\n')[0]!.slice(0, 160)}`, `somewhere (${state}, ${size})`)
  } finally {
    write()
    await e?.close(); await s.close()
  }
}

for (const size of sizes.split(',')) for (const state of STATES) { console.log(size, state); await run(state, size).catch((x: unknown) => { note(`STOPPED “${String(x).split('\n')[0]!.slice(0, 120)}”`, `the whole walk (${state}, ${size})`); write(); console.log(String(x)) }) }
console.log(`${found.size} findings in ${LIST}`)
