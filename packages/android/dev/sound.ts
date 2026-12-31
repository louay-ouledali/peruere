/** Tries the sound of a talk in a real browser with a made-up microphone (a beep each second) and no loudspeaker. The service is a stand-in. `node packages/android/dev/sound.ts` */
import { join } from 'node:path'
import { createServer } from 'vite'
import { eyes } from './eyes.ts'

const desk = join(import.meta.dirname, '../../desktop/src/renderer/src')
const vite = await createServer({ configFile: false, root: desk, logLevel: 'error', server: { port: 0, host: '127.0.0.1' }, optimizeDeps: { noDiscovery: true }, plugins: [{ name: 'page', configureServer: (s) => { s.middlewares.use((q, r, next) => { if (q.url !== '/try') return next(); r.setHeader('content-type', 'text/html'); r.end('<!doctype html><title>try</title>') }) } }] })
await vite.listen()
const e = await eyes(`${vite.resolvedUrls!.local[0] ?? vite.resolvedUrls!.network[0]}try`, 400, 400, true, ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--mute-audio'])
let bad = 0
const check = (what: string, ok: boolean, more: unknown = ''): void => { if (!ok) bad++; console.log(ok ? 'ok ' : 'BAD', what, more) }
try {
  await e.until('document.title === "try"')
  const r = await e.run<Record<string, any>>(`(async () => {
    const { client } = await import('/lib/client.ts'), { openTalkSound } = await import('/talk/sound.ts')
    const asked = [], pieces = [], wait = (ms) => new Promise((r) => setTimeout(r, ms)), t0 = performance.now()
    let on; client.carrier = async (o) => { on = o; return { send: (t) => { const m = JSON.parse(t); asked.push({ ...m, at: performance.now() }); o.text(JSON.stringify({ id: m.id, ok: true, result: null })) }, close() {} } }
    const push = (topic, data) => on.text(JSON.stringify({ topic, data })), sounds = () => asked.filter((m) => m.method === 'talk.sound'), played = () => asked.filter((m) => m.method === 'talk.played')
    const tone = (ms) => { const s = Int16Array.from({ length: 24 * ms }, (_, i) => 12000 * Math.sin(i / 10)); let t = ''; for (const b of new Uint8Array(s.buffer)) t += String.fromCharCode(b); return btoa(t) }
    const s = await openTalkSound({ id: 't', microphone: null, onLost() {}, onPiece: (p) => pieces.push([p && p.n, performance.now()]) })
    let person = 0; for (let i = 0; i < 120; i++) { await wait(16); person = Math.max(person, s.loud().person) }
    const first = sounds(), size = atob(first[3].params.sound).length, every = (first.at(-1).at - first[0].at) / (first.length - 1)
    const start = performance.now(); for (let n = 0; n < 3; n++) push('talk.piece', { id: 't', n, sound: tone(300), text: 'x' })
    push('talk.piece', { id: 'other', n: 9, sound: tone(300), text: 'x' })
    await wait(150); const during = s.playing()?.n, voice = s.loud().voice; await wait(1100)
    const three = played().map((m) => [m.params.n, m.at - start]), after = s.playing()
    for (let n = 3; n < 6; n++) push('talk.piece', { id: 't', n, sound: tone(1000), text: 'x' })
    await wait(300); for (let i = 0; i < 8; i++) { s.loud(); await wait(16) } const before = s.loud().voice
    push('talk.quiet', { id: 't', upTo: 6 }); const quiet = s.playing(); push('talk.piece', { id: 't', n: 6, sound: tone(300), text: 'late' }); push('talk.piece', { id: 't', n: 7, sound: tone(200), text: 'new' }); const next = s.playing()?.n
    await wait(500); const all = played().map((m) => m.params.n); for (let i = 0; i < 20; i++) { s.loud(); await wait(16) } const still = s.loud().voice
    const c0 = sounds().length; s.mute(true); await wait(300); const c1 = sounds().length, hush = s.loud().person; s.mute(false); await wait(300); const c2 = sounds().length
    s.end(); s.end(); await wait(100); const c3 = sounds().length; await wait(200)
    return { person, size, every, during, voice, three, after, before, quiet, next, all, still, muted: c1 - c0, hush, again: c2 - c1, late: sounds().length - c3, pieces: pieces.map((p) => p[0]) }
  })()`)
  check('sends 64 ms at once', r.size === 2_048 && Math.abs(r.every - 64) < 8, r.every); check('hears the microphone', r.person > 0.05, r.person)
  check('plays the three pieces without gaps', r.three.length === 3 && r.three[2][1] - r.three[0][1] > 560 && r.three[2][1] - r.three[0][1] < 680, r.three); check('knows what is played, and how loud', r.during === 0 && r.voice > 0.3 && r.after === null, [r.during, r.voice])
  check('stops at once, and what was cut never counts as heard', r.before > 0.5 && r.quiet === null && r.next === 7 && String(r.all) === '0,1,2,7', r.all); check('is quiet afterwards', r.still < 0.05, r.still)
  check('sends nothing while muted', r.muted <= 1 && r.hush === 0 && r.again > 2, [r.muted, r.again]); check('lets go of the microphone', r.late === 0); check('tells each change', String(r.pieces) === '0,1,2,,3,,7,', r.pieces); check('no problems in the page', !e.problems.length, e.problems)
} finally { await e.close(); await vite.close() }
process.exit(bad ? 1 : 0)
