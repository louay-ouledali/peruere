// Stands in for llama-server while something is measured. The number of threads says what it is like: 4 writes faster, 5 is dumber, 3 dies while it answers, 2 is slow, 7 never gets ready.
import { createServer } from 'node:http'
const arg = (n) => process.argv[process.argv.indexOf(n) + 1], t = process.argv.includes('-t') ? Number(arg('-t')) : 8
if (process.argv.includes('--help')) { console.log(process.env.FAKE_HELP ?? '-m -c -np --jinja --host --port --no-webui --offline -cram -ctxcp -cms -b -ub --slot-save-path -t -ctk -ctv -lm mmap -ngl -fa on -fit -ncmoe --spec-type --spec-draft-n-max --webui --ctx-checkpoints --reasoning-budget-message --api-key-file'); process.exit(0) }
const answers = [[/On which shelf is box number (\d+)/, (m, all) => new RegExp(`box number ${m[1]} is on shelf (\\d+)`).exec(all)[1]], [/What colour is box number (\d+)/, (m, all) => new RegExp(`the (\\w+) box number ${m[1]} `).exec(all)[1]],
  [/17 times 23/, () => (t === 5 ? 'It is 401.' : 'It is 391.')], [/with JSON only/, () => '```json\n{"name":"Anna Berg","year":1984,"city":"Oslo"}\n```'], [/youngest/, () => 'Cleo.'], [/Python/, () => (t === 5 ? '55' : '35')], [/French/, () => 'Mercredi']]
createServer(async (req, res) => {
  if (req.url === '/health') { if (t === 7) res.writeHead(503); return res.end('{}') }
  let raw = ''
  for await (const c of req) raw += c
  const body = JSON.parse(raw)
  if (req.url === '/tokenize') return res.end(JSON.stringify({ tokens: body.content.split(/\s+/).map((_, i) => i) }))
  // The start of a chat is read ahead here, and nothing is written.
  if (req.url === '/completion') return res.end(JSON.stringify({ timings: { prompt_n: body.prompt.length } }))
  const all = body.messages.map((m) => m.content).join('\n'), n = all.split(/\s+/).length
  if (req.url === '/apply-template') return res.end(JSON.stringify({ prompt: all }))
  if (req.url.endsWith('/input_tokens')) return res.end(JSON.stringify({ input_tokens: n }))
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  const send = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`)
  if (/short story/.test(all) && t === 3) process.exit(5)
  if (t === 2) await new Promise((r) => setTimeout(r, 400))
  const found = answers.find(([q]) => q.test(all))
  if (/a long one/.test(all)) for (let i = 0; i < 20; i++) { send({ choices: [{ delta: { content: `w${i} ` } }] }); await new Promise((r) => setTimeout(r, 10)) }
  if (body.tools?.some((x) => x.function.name === 'set_timer')) send({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'x', function: { name: 'set_timer', arguments: '{"minutes":12,"label":"tea"}' } }] } }] })
  else send({ choices: [{ delta: { content: found ? found[1](found[0].exec(all), all) : 'Some words.' } }] })
  send({ choices: [{ delta: {}, finish_reason: 'stop' }], timings: { prompt_n: n, predicted_n: 80, prompt_per_second: 1000, predicted_per_second: t === 4 ? 80 : 50 } })
  res.end('data: [DONE]\n\n')
}).listen(Number(arg('--port')), '127.0.0.1')
