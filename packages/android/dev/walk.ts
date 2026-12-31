/** Pairs, chats, loses the computer and finds it again, through the real screens and a real core. Ends with 1 when something is wrong. With a folder it also takes pictures. */
import { eyes } from './eyes.ts'
import { stand } from './stand.ts'

const s = await stand({ paired: false, seed: false }), e = await eyes(s.url, 360, 800, true)
const says = (t: string): Promise<void> => e.until(`document.body.innerText.includes(${JSON.stringify(t)})`, `“${t}” on the screen`)
const write = async (t: string): Promise<void> => { await e.run(`document.querySelector('.write textarea').focus()`); await e.type(t); await e.tap('Send') }
const is = (ok: unknown, what: string): void => { if (!ok) throw new Error(what); console.log('ok:', what) }
let bad = false
const out = process.argv[2], shot = async (name: string): Promise<void> => { if (out) await e.shot(`${out}/360x800-${name}.png`) }
try {
  await says('in your hand'); await shot('begin'); await e.tap('Scan the code'); await says('Your computer was found'); await shot('found'); await e.tap('Pair this phone')
  await says('Say yes on your computer')
  const asking = await s.core('asking') as { number: string }
  await says(asking.number); is(true, 'both sides show the same number')
  await shot('number'); await s.core('admit'); await e.tap('New chat'); await e.tap('Chat')
  await e.until(`document.querySelector('.write textarea')`); await write('Hello there'); await e.until(`document.querySelector('.answer .prose')`, 'an answer'); is(true, 'an answer comes')
  await s.core('away'); await says('Your computer doesn’t answer')
  await e.tap('Add pictures and documents'); await e.tap('Files'); await e.until(`document.body.innerText.includes('Goes with the message')`)
  await write('Written while away'); await says('Waits for your computer.'); is(true, 'a message waits on the phone'); await shot('waits')
  is((await e.run<string>(`document.body.innerText`)).includes('Hello there'), 'the chat can be read while the computer is away')
  await s.core('back')
  await e.until(`document.querySelectorAll('.answer .prose').length === 2 && !document.querySelector('.later')`, 'the second answer')
  const [chat] = await s.core('sessions') as { id: string }[], said = (await s.core('messages', { id: chat!.id }) as { role: string; text: string }[]).filter((m) => m.role === 'user').map((m) => m.text)
  is(JSON.stringify(said) === JSON.stringify(['Hello there', 'Written while away']), 'it arrived once, in order')
  is((await s.core('messages', { id: chat!.id }) as { files?: { name: string }[] }[]).some((m) => m.files?.[0]?.name === 'Notes.txt'), 'with the file that was added while away')
  // Going back, coming back, writing a message anew, and a new chat from here.
  const words = (): Promise<string[]> => e.run(`[...document.querySelectorAll('.messages .mine')].map((x) => x.textContent)`), press = (n: number, tip: string): Promise<unknown> => e.run(`(() => { const x = document.querySelectorAll('.sent')[${n}]; if (!x.querySelector('.under')) x.querySelector('.mine').click(); return new Promise((ok, no) => setTimeout(() => { const b = x.querySelector('.icon-button[aria-label="${tip}"]'); if (!b) return no(new Error('no ${tip}')); b.click(); ok() }, 120)) })()`)
  await e.run(`document.querySelectorAll('.sent .mine')[1].click()`); await shot('message'); await e.run(`document.querySelectorAll('.sent .mine')[1].click()`)
  await press(1, 'Go back to here'); await e.until(`document.querySelectorAll('.sent').length === 1 && document.querySelector('.write textarea').value === 'Written while away' && document.querySelector('.drafts')?.textContent.includes('Notes.txt')`, 'the words and the file in the message box'); is(true, 'going back brings the words and the file into the message box'); await shot('back')
  await e.tap('Bring the rest back'); await e.until(`document.querySelectorAll('.sent').length === 2 && document.querySelector('.write textarea').value === '' && !document.querySelector('.drafts')`, 'everything again'); is(true, 'and all of it can come back')
  await press(1, 'Edit'); await e.until(`document.querySelector('.sent.edit textarea')`); await e.type(', and changed'); await shot('edit'); await e.run(`document.querySelector('.sent.edit [type=submit]').click()`)
  await e.until(`document.querySelectorAll('.answer .prose').length === 2 && document.querySelectorAll('.messages .mine')[1]?.textContent === 'Written while away, and changed'`, 'the answer to the changed message'); is((await words()).length === 2, 'a changed message is answered in its place')
  await press(1, 'New chat from here'); await e.until(`document.querySelector('.head').textContent.includes('Written while away (2)') && document.querySelector('.write textarea').value === 'Written while away, and changed'`, 'the new chat'); is((await words()).length === 1 && s.fingers.length === 0, 'a new chat from here, without a finger'); await shot('fork')
  // The finger: refused, given, for one command, for a folder and a terminal.
  const { id } = await s.core('code') as { id: string }
  await s.core('say', { id, text: 'do [[["run_command",{"command":"npm publish"}]],[["run_command",{"command":"npm publish"}]],"Published."]' })
  s.say('go', { session: id }); await e.until(`document.querySelector('.ask')`, 'the question')
  s.set.finger = false; await e.tap('Do it'); await says('Not confirmed'); await e.until(`document.querySelector('.ask')`); is(s.fingers.length === 1 && s.fingers[0]!.startsWith('tools.answer'), 'without the finger nothing runs, and the question stays'); await e.tap('Close', '.whisper button')
  await e.tap('Don’t'); await says('Published.'); is(s.fingers.length === 1, 'a no needs no finger')
  s.set.finger = true; await e.tap('Back'); await e.tap('Computer'); await e.tap('Terminal'); await e.tap('Open a terminal')
  await e.until(`document.querySelectorAll('.folders .item').length`, 'the folders'); await e.tap(await e.run(`document.querySelector('.folders .item').textContent`)); await e.tap('Use this folder')
  await e.until(`document.querySelector('.term .xterm-rows')?.textContent.trim()`, 'the terminal'); await e.run(`document.querySelector('.term textarea').focus()`); await e.type('echo one-two'); await e.until(`document.querySelector('.term .xterm-rows').textContent.includes('one-two')`, 'the typed words')
  is(s.fingers.slice(1).map((f) => f.split(' ')[0]).join() === 'pocket.folders,terminals.open', 'one finger for the folders, one for the terminal, none for typing'); await shot('typing')
  await e.tap('End'); await e.tap('Back')
  is(await e.run(`fetch('https://example.com').then(() => false, () => true)`), 'the page can’t reach the network')
  is(await e.run(`new Promise((r) => { window.evil = 0; const x = document.createElement('script'); x.textContent = 'window.evil = 1'; document.head.append(x); setTimeout(() => r(window.evil === 0), 50) })`), 'code put into the page doesn’t run')
} catch (x) { bad = true; console.log('WRONG:', (x as Error).message); console.log((await e.run<string>('document.body.innerText').catch(() => '')).slice(0, 600)); await e.shot('walk-wrong.png') } finally {
  for (const p of new Set(e.problems)) if (!/example\.com|inline script/.test(p)) { bad = true; console.log('problem:', p.slice(0, 400)) }
  await e.close(); await s.close()
}
process.exit(bad ? 1 : 0)
