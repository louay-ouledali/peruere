// Stands in for llama-server in the tests: same addresses, same answers, no model.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
let read = 0, stood = false
const arg = (n) => process.argv[process.argv.indexOf(n) + 1]
const mode = process.env.FAKE_MODE ?? 'ok'
// A file that plays a story: `play(body)` gives a text, a list of calls, or null for the usual answers.
const story = process.env.FAKE_PLAY ? (await import(process.env.FAKE_PLAY)).play : () => null
if (mode === 'no-memory') { console.error('ggml_backend_alloc: failed to allocate buffer, out of memory'); process.exit(1) }
if (mode === 'no-bits' && process.argv.includes('-ctv')) { console.error('0.00.000 E llama_init_from_model: quantized V cache was requested, but this requires Flash Attention'); process.exit(1) }
const key = `Bearer ${process.env.LLAMA_API_KEY}`
const words = (t) => t.split(/\s+/).filter(Boolean).length
createServer(async (req, res) => {
  if (req.url === '/health') return res.end('{"status":"ok"}')
  if (req.url === '/slots') return res.end(JSON.stringify(stood ? [{ id: 0, is_processing: true, id_task: 1, n_prompt_tokens_processed: 5, next_token: [{ n_decoded: stood === 'moves' ? Date.now() : 1 }] }] : [{ id: 0, is_processing: false }]))
  if (req.headers.authorization !== key) { res.writeHead(401); return res.end('{"error":{"message":"bad key"}}') }
  let raw = ''
  for await (const c of req) raw += c
  const body = JSON.parse(raw)
  if (process.argv.includes('--record-start') && ['/apply-template', '/v1/chat/completions/input_tokens', '/v1/chat/completions'].includes(req.url)) {
    console.error('START', JSON.stringify({ path: req.url, system: body.messages[0], tools: body.tools }))
  }
  // A message with pictures is a list. The pictures become words, so a test can see them.
  for (const m of body.messages ?? []) if (Array.isArray(m.content)) m.content = m.content.map((c) => c.text ?? `<picture ${c.image_url.url.slice(0, 22)}>`).join(' ')
  // What the engine has read, kept and taken back. A token is a number made from a word.
  const json = (o) => res.end(JSON.stringify(o))
  if (req.url === '/apply-template') return json({ prompt: JSON.stringify(body.tools ?? '') + body.messages.map((m) => ` <${m.role}> ${m.content} `).join('') })
  if (req.url === '/tokenize') return json({ tokens: body.content.split(/\s+/).filter(Boolean).map((w) => [...w].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 100_003, 7)) })
  if (req.url === '/completion') { read = body.prompt.length; console.error('READ', read); return json({ content: '' }) }
  if (req.url.startsWith('/slots/0?action=')) {
    const file = arg('--slot-save-path') + '/' + body.filename
    if (req.url.endsWith('save')) { writeFileSync(file, String(read)); console.error('SAVED', read); return json({ n_saved: read }) }
    read = Number(readFileSync(file, 'utf8')); console.error('RESTORED', read)
    return json({ n_restored: read })
  }
  const n = body.messages.reduce((s, m) => s + words(m.content ?? '') + (m.tool_calls ?? []).reduce((k, c) => k + words(c.function.arguments), 0), 0)
  if (req.url.endsWith('/input_tokens')) { console.error('COUNTED', n); return res.end(JSON.stringify({ input_tokens: n })) }
  console.error('LIMIT', body.max_tokens)
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  // What the app tells next to a message stands before it. A stand-in answers what the person wrote.
  const last = body.messages.at(-1).content.replace(/^(?:(?:Services the user could connect|While longer work goes on)[^\n]*\n\n)+/, '').replace(/^\(Today is [\d-]+\.\)\n/, '')
  const send = (o) => { const s = `data: ${JSON.stringify(o)}\r\n\r\n`; const b = Buffer.from(s); res.write(b.subarray(0, 9)); res.write(b.subarray(9)) }   // cut in two, as a network would
  const pause = (ms) => new Promise((r) => setTimeout(r, ms))
  // "do [step, step]" plays a script: a list of calls is one step, a text is the last word. The place in it follows from the steps already taken.
  const asked = body.messages.findLastIndex((m) => m.role === 'user' && m.content.includes('do ['))
  if (last.startsWith('Below is a chat')) { console.error('NOTES FOR', JSON.stringify(last)); if (last.includes('slow notes')) await pause(3_000); if (last.includes('notes crash')) process.exit(3); send({ choices: [{ delta: { content: last.includes('empty notes') ? '' : last.includes('endless notes') ? 'more '.repeat(5_000) : 'NOTES: keep going.' } }] }); send({ choices: [{ delta: {}, finish_reason: 'stop' }], timings: { prompt_n: n, predicted_n: 3 } }); return res.end('data: [DONE]\n\n') }
  // A few words in French, so a picture of a translation can be looked at.
  if (last.startsWith('Translate the text between')) {
    const FR = [['Two easy days, everything **on foot** from the station.', 'Deux jours tranquilles, tout **à pied** depuis la gare.'], ['## Saturday', '## Samedi'], ['Petite France in the morning, before the groups arrive.', 'La Petite France le matin, avant l’arrivée des groupes.'], ['Lunch at the market hall.', 'Déjeuner aux halles.'], ['The cathedral. The platform has 330 steps.', 'La cathédrale. La plate-forme a 330 marches.'], ['| What | Price |', '| Quoi | Prix |'], ['| Platform |', '| Plate-forme |'], ['| Boat |', '| Bateau |'], ['The light show runs in summer only, see', 'Le spectacle de lumière n’a lieu qu’en été, voir']]
    const from = /\n<text>\n([\s\S]*)\n<\/text>$/.exec(last)[1]; await pause(from.includes('slow') ? 3_000 : 30)
    send({ choices: [{ delta: { content: FR.reduce((t, [a, b]) => t.replace(a, b), from) } }] }); send({ choices: [{ delta: {}, finish_reason: 'stop' }], timings: { prompt_n: n, predicted_n: 5 } }); return res.end('data: [DONE]\n\n')
  }
  // An engine that stands still after its first sign of life, until it is started anew. The file tells that this has happened once.
  if (last.startsWith('stand still')) {
    const mark = arg('--slot-save-path') + '/stood'
    if (last.includes('always') || !existsSync(mark)) { writeFileSync(mark, ''); stood = last.includes('moves') ? 'moves' : true; send({ choices: [{ delta: { role: 'assistant', content: last.includes('late') ? 'Half a' : null } }] }); return }
  }
  // A model that never ends its call.
  if (last.startsWith('go round') && (last.includes('always') || !last.includes('over and over'))) {
    send({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'x', type: 'function', function: { name: 'make_pictures', arguments: '{"wish":"' } }] } }] })
    while (!res.destroyed) { send({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'a spy in the rain, fighting an army, ' } }] } }] }); await pause(1) }
    return
  }
  const told = story(body)
  // An answer that comes slowly, or one with thinking first: `{ text, think, every }`.
  if (told && typeof told === 'object' && !Array.isArray(told)) {
    for (const [kind, words] of [['reasoning_content', told.think ?? ''], ['content', told.text]]) for (const w of words.match(/\S+\s*/g) ?? []) {
      if (res.destroyed) return
      send({ choices: [{ delta: { [kind]: w } }] }); await pause(told.every ?? 0)
    }
    send({ choices: [{ delta: {}, finish_reason: 'stop' }], timings: { prompt_n: n, predicted_n: 5 } }); return res.end('data: [DONE]\n\n')
  }
  if (told) {
    if (typeof told === 'string') send({ choices: [{ delta: { content: told } }] }); else send({ choices: [{ delta: { tool_calls: told.map(([name, input], index) => ({ index, id: `x${index}`, type: 'function', function: { name, arguments: JSON.stringify(input) } })) } }] })
    send({ choices: [{ delta: {}, finish_reason: typeof told === 'string' ? 'stop' : 'tool_calls' }], timings: { prompt_n: n, predicted_n: 5 } }); return res.end('data: [DONE]\n\n')
  }
  if (asked >= 0 && !last.startsWith('Stop using tools')) {
    const text = body.messages[asked].content
    // Something may stand after the script, as in a piece of work that is tried again.
    const script = ((t) => { for (let end = t.lastIndexOf(']'); ; end = t.lastIndexOf(']', end - 1)) try { return JSON.parse(t.slice(0, end + 1)) } catch (e) { if (end <= 0) throw e } })(text.slice(text.indexOf('do [') + 3))
    const step = script[body.messages.slice(asked).filter((m) => m.tool_calls).length] ?? 'Done.'
    const results = body.messages.slice(asked).filter((m) => m.role === 'tool').map((m) => m.content)
    if (Array.isArray(step) && body.tools) {
      send({ choices: [{ delta: { reasoning_content: 'I will use a tool.' } }] })
      for (const [i, [name, input]] of step.entries()) {
        const args = typeof input === 'string' ? input : JSON.stringify(input)
        send({ choices: [{ delta: { tool_calls: [{ index: i, id: 'x', type: 'function', function: { name, arguments: '' } }] } }] })
        for (let k = 0; k < args.length; k += 7) send({ choices: [{ delta: { tool_calls: [{ index: i, function: { arguments: args.slice(k, k + 7) } }] } }] })
      }
      send({ choices: [{ delta: {}, finish_reason: 'tool_calls' }], timings: { prompt_n: n, predicted_n: 5 } })
    } else {
      send({ choices: [{ delta: { content: step === 'RESULTS' ? JSON.stringify(results) : String(step) } }] })
      send({ choices: [{ delta: {}, finish_reason: 'stop' }], timings: { prompt_n: n, predicted_n: 5 } })
    }
    return res.end('data: [DONE]\n\n')
  }
  if (body.chat_template_kwargs?.enable_thinking) send({ choices: [{ delta: { reasoning_content: 'Hmm. ' } }] })
  // Thinks without an end, until nobody listens any more.
  if (last.includes('ponder') && body.chat_template_kwargs?.enable_thinking) while (!res.destroyed) { send({ choices: [{ delta: { reasoning_content: 'Hmm, or maybe not. ' } }] }); await pause(10) }
  const out = /\blong\b/.test(last) ? Array.from({ length: Number(/\blong (\d+)/.exec(last)?.[1] ?? process.env.FAKE_WORDS ?? 400) }, (_, i) => `w${i} `) : ['You ', 'said: ', last, ` (${body.messages.length} messages, effort ${body.reasoning_effort ?? 'unset'}, é🙂)`]
  for (const w of out) {
    if (res.destroyed) return
    send({ choices: [{ delta: { content: w } }] })
    if (last.includes('crash')) process.exit(3)
    if (out.length > 10) await pause(5)
  }
  send({ choices: [{ delta: {}, finish_reason: 'stop' }], timings: { prompt_n: n, cache_n: 0, predicted_n: out.length, prompt_per_second: 1000, predicted_per_second: 50 } })
  res.end('data: [DONE]\n\n')
}).listen(Number(arg('--port')), '127.0.0.1')
