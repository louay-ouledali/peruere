// Stands in for llama-server with a speech model: same address, same key, same form. It "hears" how long and how loud the sound was.
import { createServer } from 'node:http'
const arg = (n) => process.argv[process.argv.indexOf(n) + 1]
const mode = process.env.FAKE_SPEECH ?? 'ok'
if (mode === 'no-memory') { console.error('failed to allocate buffer, out of memory'); process.exit(1) }
let count = 0
createServer(async (req, res) => {
  if (req.url === '/health') return res.end('{"status":"ok"}')
  if (req.headers.authorization !== `Bearer ${process.env.LLAMA_API_KEY}`) { res.writeHead(401); return res.end('{}') }
  if (req.url !== '/v1/audio/transcriptions' || mode === 'old') { res.writeHead(404); return res.end('{}') }
  const parts = []
  for await (const c of req) parts.push(c)
  const form = await new Response(Buffer.concat(parts), { headers: { 'content-type': req.headers['content-type'] } }).formData()
  const b = Buffer.from(await form.get('file').arrayBuffer())
  if (b.toString('latin1', 0, 4) !== 'RIFF' || b.readUInt32LE(24) !== 16000 || b.readUInt16LE(22) !== 1 || b.readUInt32LE(40) !== b.length - 44) { res.writeHead(400); return res.end('not a sound file') }
  if (mode === 'crash') process.exit(3)
  if (mode === 'slow') await new Promise((r) => setTimeout(r, 30_000))
  const text = mode === 'named' ? 'language English<asr_text>Hello there.' : `[${++count}: ${((b.length - 44) / 32000).toFixed(1)} s, ${form.get('language') ?? 'auto'}, ${form.get('prompt') ?? 'no words'}]`
  res.end(JSON.stringify({ type: 'transcript.text.done', text }))
}).listen(Number(arg('--port')), '127.0.0.1')
