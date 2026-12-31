import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { Door } from '../src/door.ts'
import { Events, unavailable, type Backend } from '../src/engine.ts'
import { MAX_BODY } from '../src/http.ts'
import { TEN_MINUTES } from '../src/line.ts'
import { People } from '../src/people.ts'
import { identity, settings } from '../src/settings.ts'
import { Usage } from '../src/usage.ts'

const rawSettings = {
  listen: { host: '127.0.0.1', port: 8443 }, names: ['company.test', '127.0.0.1', '::1'],
  engine: { kind: 'other', address: 'http://127.0.0.1:8080' },
  perPerson: { atOnce: 1, waiting: 1 }, longest: { tokens: 16, minutes: 30 },
}

const words = 'zilpondaravex192'
const answer = 'data: {"choices":[{"delta":{"content":"\u00e9"}}]}\r\n\r\n' +
  'data: {"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":4}}\n\ndata: [DONE]\n\n'

async function until(check: () => boolean): Promise<void> {
  const finish = Date.now() + 2000
  while (!check()) {
    assert.ok(Date.now() < finish, 'Expected state did not arrive')
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

async function fixture(t: TestContext, waiting = 1) {
  let now = Date.UTC(2026, 0, 1)
  let offline = false
  let hold = true
  const chats: { payload: Record<string, unknown>; signal: AbortSignal; finish: () => void; fail: () => void }[] = []
  const backend: Backend = {
    async probe() {
      if (offline) throw new Error(words)
      return { slots: 1, models: ['madeup'], about: { madeup: { context: 4096, sees: true } } }
    },
    chat(payload, _salt, signal) {
      return new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        const finish = () => {
          if (payload.stream === true) {
            const bytes = Buffer.from(answer)
            const at = bytes.indexOf(Buffer.from('\u00e9')) + 1
            const body = new ReadableStream<Uint8Array>({
              start(controller) {
                controller.enqueue(bytes.subarray(0, at))
                controller.enqueue(bytes.subarray(at))
                controller.close()
              },
            })
            resolve(new Response(body, { headers: { 'content-type': 'text/event-stream' } }))
          } else {
            resolve(Response.json({
              choices: [{ message: { role: 'assistant', content: words } }],
              usage: { prompt_tokens: 10, completion_tokens: 3 },
            }))
          }
        }
        chats.push({ payload, signal, finish, fail: () => reject(unavailable()) })
        if (!hold) finish()
      })
    },
  }
  const folder = mkdtempSync(join(tmpdir(), 'company-server-'))
  const logs: string[] = []
  writeFileSync(join(folder, 'server.json'), JSON.stringify(rawSettings))
  const config = settings({ ...rawSettings, perPerson: { ...rawSettings.perPerson, waiting } })
  const keys = identity(folder, config)
  const people = new People(join(folder, 'people.json'), () => now)
  const usage = new Usage(join(folder, 'usage.sqlite'), () => now)
  const door = new Door(config, keys.server, backend, people, usage, message => logs.push(message), () => now)
  await door.check()
  const server = createServer((req, res) => { void door.handle(req, res) })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const base = 'http://127.0.0.1:' + address.port
  t.after(async () => {
    door.stop()
    const closed = new Promise<void>(resolve => server.close(() => resolve()))
    server.closeAllConnections()
    await closed
    usage.close()
    rmSync(folder, { recursive: true, force: true })
  })
  const postJoin = (code: string) => fetch(base + '/join', { method: 'POST', body: JSON.stringify({ code, device: 'Laptop' }) })
  async function key(name: string) {
    const joined = await postJoin(people.invite(name))
    assert.equal(joined.status, 200)
    const result = await joined.json() as { key: string }
    return result.key
  }
  const chat = (key: string, fields: Record<string, unknown> = {}, signal?: AbortSignal, bot = false) =>
    fetch(base + '/v1/chat/completions', {
      method: 'POST', headers: { authorization: 'Bearer ' + key, 'x-peruere-by': bot ? 'bot' : 'person' }, signal,
      body: JSON.stringify({ model: 'madeup', messages: [{ role: 'user', content: words }], ...fields }),
    })
  return {
    base, door, people, chats, postJoin, key, chat, logs, folder, usage,
    advance: (delta: number) => { now += delta },
    allow: () => { hold = false },
    offline: () => { offline = true },
  }
}

test('Twenty people and a bot share a fake engine without draining one backlog first', async t => {
  const app = await fixture(t, 10)
  const keys = await Promise.all(Array.from({ length: 20 }, (_, i) => app.key('Person ' + i)))
  const label = (name: string) => ({ messages: [{ role: 'user', content: name }] })
  const seen = (index: number) => (app.chats[index]!.payload.messages as { content: string }[])[0]!.content
  const requests = [app.chat(keys[0]!, label('First'))]
  await until(() => app.chats.length === 1)
  requests.push(app.chat(keys[0]!, label('Bot'), undefined, true))
  await until(() => app.door.state().waiting === 1)
  for (let n = 0; n < 9; n++) requests.push(app.chat(keys[0]!, label('Backlog')))
  await until(() => app.door.state().waiting === 10)
  for (let n = 1; n < 20; n++) {
    app.advance(1)
    requests.push(app.chat(keys[n]!, label('Person ' + n)))
    await until(() => app.door.state().waiting === 10 + n)
  }
  app.chats[0]!.finish()
  for (let n = 1; n < 20; n++) {
    await until(() => app.chats.length > n)
    assert.equal(seen(n), 'Person ' + n)
    app.chats[n]!.finish()
  }
  await until(() => app.chats.length === 21)
  assert.equal(seen(20), 'Backlog')
  app.advance(TEN_MINUTES)
  app.allow()
  app.chats[20]!.finish()
  for (const reply of await Promise.all(requests)) assert.equal(reply.status, 200)
  assert.equal(seen(21), 'Bot')
})

test('Invitations expire, are used once, and survive a pause', async t => {
  const app = await fixture(t)
  const old = app.people.invite('Old')
  app.advance(3 * 86_400_000)
  assert.equal((await app.postJoin(old)).status, 403)
  const first = app.people.invite('Ben')
  assert.equal((await app.postJoin(first)).status, 200)
  assert.equal((await app.postJoin(first)).status, 403)
  const second = app.people.invite('Ben')
  for (let i = 0; i < 17; i++) assert.equal((await app.postJoin('wrong')).status, 403)
  assert.equal((await app.postJoin('wrong')).status, 429)
  assert.equal((await app.postJoin(second)).status, 429)
  app.advance(TEN_MINUTES)
  assert.equal((await app.postJoin(second)).status, 200)
  assert.equal(app.people.list()[0]?.devices.length, 2)
})

test('Payloads are checked and words stay out of all saved data and logs', async t => {
  const app = await fixture(t)
  app.allow()
  const key = await app.key('Ben')
  const valid = await app.chat(key, { cache_prompt: true, id_slot: 0, priority: 2, lora: [], max_tokens: 900 })
  assert.equal(valid.status, 200)
  await valid.text()
  assert.deepEqual(Object.keys(app.chats[0]!.payload).sort(), ['max_tokens', 'messages', 'model'])
  assert.equal(app.chats[0]!.payload.max_tokens, 16)
  for (const url of ['http://127.0.0.1/file', 'file:///local']) {
    const picture = await app.chat(key, { messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url } }] }] })
    assert.equal(picture.status, 400)
  }
  const large = await app.chat(key, { messages: [{ role: 'user', content: 'a'.repeat(MAX_BODY) }] })
  assert.equal(large.status, 413)
  assert.equal(app.chats.length, 1)
  assert.equal(app.usage.report(1)[0]?.tokens_read, 10)
  for (const file of readdirSync(app.folder)) assert.ok(!readFileSync(join(app.folder, file)).includes(words), file)
  assert.ok(!app.logs.join('\n').includes(words))
})

test('Waiting comments precede an exact answer and extra requests get 429', async t => {
  const app = await fixture(t)
  const key = await app.key('Ben')
  const first = app.chat(key)
  await until(() => app.chats.length === 1)
  const queued = await app.chat(key, { stream: true })
  assert.equal(queued.status, 200)
  const reader = queued.body!.getReader()
  let left = Buffer.alloc(0)
  // A comment may come in pieces, or two at once.
  const comment = async () => {
    while (left.indexOf('\n\n') < 0) {
      const { done, value } = await reader.read()
      assert.ok(!done, 'The stream ended before the comment')
      left = Buffer.concat([left, value])
    }
    const end = left.indexOf('\n\n') + 2, text = left.subarray(0, end).toString()
    left = left.subarray(end)
    return text
  }
  assert.equal(await comment(), ': waiting 1\n\n')
  const otherKey = await app.key('Rae')
  const cancel = new AbortController()
  const ahead = app.chat(otherKey, {}, cancel.signal)
  const aheadEnded = assert.rejects(ahead)
  assert.equal(await comment(), ': waiting 2\n\n')
  const excess = await app.chat(key)
  assert.equal(excess.status, 429)
  assert.equal(excess.headers.get('retry-after'), '15')
  cancel.abort()
  await aheadEnded
  assert.equal(await comment(), ': waiting 1\n\n')
  app.chats[0]!.finish()
  await (await first).text()
  await until(() => app.chats.length === 2)
  app.chats[1]!.finish()
  const chunks: Uint8Array[] = [left]
  for (;;) {
    const next = await reader.read()
    if (next.done) break
    chunks.push(next.value)
  }
  assert.deepEqual(Buffer.concat(chunks), Buffer.from(answer))
})

test('Disconnects and revocation immediately free waiting and running places', async t => {
  const app = await fixture(t)
  const key = await app.key('Ben')
  const first = new AbortController()
  const running = app.chat(key, {}, first.signal)
  const runningEnded = assert.rejects(running)
  await until(() => app.chats.length === 1)
  const second = new AbortController()
  const waiting = app.chat(key, {}, second.signal)
  const waitingEnded = assert.rejects(waiting)
  await until(() => app.door.state().waiting === 1)
  second.abort()
  await waitingEnded
  await until(() => app.door.state().waiting === 0)
  first.abort()
  await runningEnded
  await until(() => app.chats[0]!.signal.aborted && app.door.state().running === 0)
  const next = app.chat(key)
  await until(() => app.chats.length === 2)
  app.people.removeDevice(app.people.list()[0]!.devices[0]!.id)
  assert.equal(app.chats[1]!.signal.aborted, true)
  assert.equal(app.door.state().running, 0)
  assert.equal((await next).status, 401)
  assert.equal((await app.chat(key)).status, 401)
})

test('Words may hold web addresses, and a description may point into itself but not elsewhere', async t => {
  const app = await fixture(t)
  app.allow()
  const key = await app.key('Ben')
  const link = 'Read https://example.test/a and file:///b'
  const tool = (ref: string) => ({ type: 'function', function: { name: 'look', parameters: { type: 'object', properties: { a: { $ref: ref } }, $defs: { a: { type: 'string' } } } } })
  const asked = await app.chat(key, {
    messages: [
      { role: 'user', content: [{ type: 'text', text: link }] },
      { role: 'assistant', content: null, reasoning_content: 'Hm.', tool_calls: [{ id: '1', type: 'function', function: { name: 'look', arguments: JSON.stringify({ a: link }) } }] },
      { role: 'tool', tool_call_id: '1', content: link },
    ],
    tools: [tool('#/$defs/a')],
  })
  assert.equal(asked.status, 200)
  assert.equal((app.chats[0]!.payload.messages as { content: unknown }[])[2]!.content, link)
  assert.equal(app.chats[0]!.payload.max_tokens, undefined)
  assert.equal((await app.chat(key, { tools: [tool('https://example.test/a.json')] })).status, 400)
})

test('The model list says how much a model reads and writes', async t => {
  const app = await fixture(t)
  const reply = await fetch(app.base + '/v1/models', { headers: { authorization: 'Bearer ' + await app.key('Ben') } })
  assert.deepEqual(((await reply.json()) as { data: unknown[] }).data, [{
    id: 'madeup', object: 'model', owned_by: 'company', max_completion_tokens: 16, max_model_len: 4096, capabilities: { vision: true },
  }])
})

test('One broken answer ends the others only when the engine is really gone', async t => {
  const app = await fixture(t)
  app.door.line.slots = 2
  const [ben, rae] = [await app.key('Ben'), await app.key('Rae')]
  const first = app.chat(ben)
  await until(() => app.chats.length === 1)
  const second = app.chat(rae)
  await until(() => app.chats.length === 2)
  app.chats[0]!.fail()
  assert.equal((await first).status, 503)
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(app.chats[1]!.signal.aborted, false)
  const third = app.chat(ben)
  await until(() => app.chats.length === 3)
  app.offline()
  app.chats[2]!.fail()
  assert.equal((await third).status, 503)
  assert.equal((await second).status, 503)
  assert.equal(app.door.state().engine, null)
})

test('Wrong codes from one place keep nobody else from joining', async t => {
  const app = await fixture(t)
  const code = app.people.invite('Ben')
  for (let i = 0; i < 20; i++) assert.throws(() => app.people.join('wrong', 'Laptop', '10.0.0.7'))
  assert.throws(() => app.people.join(code, 'Laptop', '10.0.0.7'), /paused/)
  assert.equal(app.people.join(code, 'Laptop', '10.0.0.8').person, 'Ben')
})

test('An idle check clears the line when the engine is gone', async t => {
  const app = await fixture(t)
  const key = await app.key('Ben')
  app.door.line.slots = 0
  const queued = app.chat(key)
  await until(() => app.door.state().waiting === 1)
  app.offline()
  await app.door.check()
  const reply = await queued
  assert.equal(reply.status, 503)
  assert.deepEqual(await reply.json(), { error: { message: "The model on the company's server isn't running." } })
  assert.equal(app.door.state().waiting, 0)
  assert.equal((await app.chat(key)).status, 503)
  assert.deepEqual(app.logs, ['Engine there.', 'Joined.', 'Engine gone.'])
})

test('An answer only counts as whole when the engine says so', () => {
  const read = (words: string) => {
    const events = new Events({ read: 0, written: 0 })
    for (const _ of events.feed(Buffer.from(words))) { /* Only the end matters. */ }
    events.finish()
    return events.whole
  }
  assert.equal(read('data: {"choices":[{"delta":{"content":"half"}}]}\n\n'), false)
  assert.equal(read('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n'), true)
  assert.equal(read(answer), true)
})

test('A damaged people file stops the start with a sentence', t => {
  const folder = mkdtempSync(join(tmpdir(), 'company-server-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  for (const words of ['{}', '[]', '{"people":[{}],"invites":[]}', 'half a fi']) {
    writeFileSync(join(folder, 'people.json'), words)
    assert.throws(() => new People(join(folder, 'people.json')), /The people file could not be read/)
  }
})
