import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Line, TEN_MINUTES } from '../src/line.ts'

test('Twenty people get a turn before the first large backlog can drain', () => {
  let now = 0
  const line = new Line(2, { atOnce: 2, waiting: 10 }, () => now)
  const order: string[] = []
  const pending = new Map<string, () => void>()
  const put = (id: string, person: string, bot = false) => {
    const release = line.add(person, bot, () => order.push(id), () => {})
    assert.ok(release)
    pending.set(id, release)
  }
  const done = (id: string) => {
    pending.get(id)!()
    pending.delete(id)
  }
  line.available = true
  put('first', 'Person 0')
  put('second', 'Person 0')
  for (let n = 0; n < 10; n++) put('long ' + n, 'Person 0')
  assert.equal(line.add('Person 0', false, () => assert.fail(), () => assert.fail()), null)
  put('bot', 'Robot', true)
  for (let n = 1; n < 20; n++) {
    now++
    put('short ' + n, 'Person ' + n)
  }
  done('second')
  for (let n = 1; n < 20; n++) {
    assert.equal(order[n + 1], 'short ' + n)
    done('short ' + n)
  }
  assert.equal(order[21], 'long 0')
  line.charge('Person 0', 2, 4)
  done('long 0')
  assert.equal(order[22], 'long 1')
  now += TEN_MINUTES
  done('long 1')
  assert.equal(order[23], 'bot')
  done('bot')
  done('first')
  for (const id of pending.keys()) done(id)
  assert.equal(line.running.size, 0)
  assert.equal(line.waiting.length, 0)
})

test('Weighted token usage halves every ten minutes', () => {
  let now = 0
  const line = new Line(1, { atOnce: 1, waiting: 10 }, () => now)
  line.charge('writer', 0, 3)
  now += TEN_MINUTES
  line.charge('reader', 7, 0)
  const order: string[] = []
  line.add('reader', false, () => order.push('reader'), () => {})
  line.add('writer', false, () => order.push('writer'), () => {})
  line.available = true
  line.tick()
  assert.deepEqual(order, ['writer'])
})
