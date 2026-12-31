import { beforeAll, expect, it, vi } from 'vitest'
import { dayOf, timeOf, type Live } from '@app/shared'
import type { Thing } from '../src/renderer/src/lib/shelf.ts'

let shelf: typeof import('../src/renderer/src/lib/shelf.ts')
let live: typeof import('../src/renderer/src/lib/live.ts')
let side: typeof import('../src/renderer/src/lib/side.ts')
let app: typeof import('../src/renderer/src/lib/store.ts')
let board: typeof import('../src/renderer/src/lib/board.ts')
let client: typeof import('../src/renderer/src/lib/client.ts')['client']

const old: Thing = { id: 'old', place: 'side', is: { kind: 'text', text: 'Kept before live parts' } }
const doc = Object.assign(new EventTarget(), { visibilityState: 'visible', documentElement: { dataset: {} } })
const until = new Date(2030, 0, 1, 12, 30)
const countdown = (scheduleId: string): Live => ({ kind: 'countdown', scheduleId, from: new Date(2030, 0, 1, 12).toISOString(), until: until.toISOString() })
const thing = (id: string, value: Live, name = id): Thing => ({ id, place: 'side', is: { kind: 'live', live: value }, by: 'ai', name })
const heat = (id: string, warnAt?: number): Thing => thing(id, { kind: 'values', show: ['card_heat'], ...(warnAt === undefined ? {} : { warnAt }) })
const ids = (chat: string | null): string[] => shelf.thingsOf(chat).map((t) => t.id)

beforeAll(async () => {
  vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'shelf' ? JSON.stringify({ oldChat: [old] }) : null, setItem: () => {} })
  vi.stubGlobal('window', { bridge: { side: {} }, addEventListener: () => {} })
  vi.stubGlobal('addEventListener', () => {})
  vi.stubGlobal('document', doc)
  shelf = await import('../src/renderer/src/lib/shelf.ts')
  live = await import('../src/renderer/src/lib/live.ts')
  side = await import('../src/renderer/src/lib/side.ts')
  app = await import('../src/renderer/src/lib/store.ts')
  board = await import('../src/renderer/src/lib/board.ts')
  client = (await import('../src/renderer/src/lib/client.ts')).client
})

it('loads a saved shelf from before live parts', () => {
  expect(shelf.useShelf.getState()).toEqual({ oldChat: [old] })
})

it('replaces values in place and keeps one countdown per schedule across chats', () => {
  shelf.useShelf.setState({ first: [old] }, true)
  shelf.pinned('first', heat('heat'))
  shelf.moveThing('second', 'heat', 'middle')
  shelf.pinned('first', thing('ram', { kind: 'values', show: ['ram'] }))
  shelf.pinned('second', heat('hotter', 70))
  expect(ids('first')).toEqual(['ram', 'hotter', 'old'])
  expect(ids('second')).toEqual(['ram', 'hotter'])
  expect(shelf.thingsOf(null)[1]).toMatchObject({ place: 'middle', is: { live: { warnAt: 70 } } })

  shelf.pinned('first', thing('timer', countdown('one')))
  shelf.pinned('second', thing('same-timer', countdown('one')))
  shelf.pinned('second', thing('other-timer', countdown('two')))
  expect(ids('first')).toEqual(['other-timer', 'same-timer', 'ram', 'hotter', 'old'])
  expect(ids(null)).toEqual(ids('second'))
  const timer = shelf.thingsOf('second')[1]!
  expect(board.partsOf(timer, null)).toEqual([{ id: timer.id, kind: 'live', name: timer.name, live: countdown('one') }])
  shelf.unpinned('third', 'other-timer')
  expect(ids('first')).toEqual(['same-timer', 'ram', 'hotter', 'old'])
})

it('keeps sixty chats in addition to the live shelf', () => {
  shelf.useShelf.setState({}, true)
  shelf.pinned('unused', heat('heat'))
  for (let i = 0; i < 61; i++) shelf.pinned(`chat-${i}`, { ...old, by: 'ai' })
  expect(Object.keys(shelf.useShelf.getState())).toHaveLength(61)
  expect(ids('chat-0')).toEqual(['heat'])
  expect(ids('chat-1')).toEqual(['heat', 'old'])
  shelf.moveThing('chat-60', 'heat', 'middle')
  expect(Object.keys(shelf.useShelf.getState())).toHaveLength(61)
})

it('takes live values away and puts them back in every chat', async () => {
  shelf.useShelf.setState({}, true)
  shelf.pinned('first', heat('heat'))
  await shelf.takeAway('second', 'heat')
  expect(ids('first')).toEqual([])
  app.useApp.getState().offer?.run()
  expect(ids('third')).toEqual(['heat'])
})

it('keeps the countdown on cancellation failure and can restore the same reminder after cancellation', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2030, 0, 1, 12))
  shelf.useShelf.setState({}, true)
  const ask = vi.spyOn(client, 'ask').mockRejectedValueOnce(new Error('Could not remove')).mockResolvedValueOnce(undefined).mockResolvedValueOnce({ id: 'new-schedule' })
  try {
    shelf.pinned('first', thing('timer', countdown('schedule'), 'Make tea'))
    await shelf.takeAway('second', 'timer')
    expect(ids('first')).toEqual(['timer'])
    expect(app.useApp.getState().notice).toBe("The reminder couldn't be removed.")
    await shelf.takeAway('second', 'timer')
    expect(ask).toHaveBeenLastCalledWith('schedules.remove', { id: 'schedule' })
    expect(ids('first')).toEqual([])
    app.useApp.getState().offer?.run()
    await vi.advanceTimersByTimeAsync(0)
    expect(ask).toHaveBeenLastCalledWith('schedules.add', expect.objectContaining({ task: 'Make tea', remind: true, when: { kind: 'once', day: dayOf(until), time: timeOf(until) } }))
    expect(shelf.thingsOf('third')[0]).toMatchObject({ name: 'Make tea', is: { live: { scheduleId: 'new-schedule', until: until.toISOString() } } })
  } finally { ask.mockRestore(); vi.useRealTimers() }
})

it('puts a timer back to the second', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2030, 0, 1, 12))
  shelf.useShelf.setState({}, true)
  const ends = new Date(2030, 0, 1, 12, 4, 40), ask = vi.spyOn(client, 'ask').mockResolvedValueOnce(undefined).mockResolvedValueOnce({ id: 'again' })
  try {
    shelf.pinned('first', thing('timer', { kind: 'countdown', scheduleId: 'schedule', from: new Date().toISOString(), until: ends.toISOString() }, 'Eggs'))
    await shelf.takeAway('first', 'timer')
    app.useApp.getState().offer?.run()
    await vi.advanceTimersByTimeAsync(0)
    expect(ask).toHaveBeenLastCalledWith('schedules.add', expect.objectContaining({ when: { kind: 'once', day: dayOf(ends), time: '12:04', second: 40 } }))
  } finally { ask.mockRestore(); vi.useRealTimers() }
})

it('rounds up whole seconds and brings nothing back after its deadline', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(until.getTime() - 1_001)
  shelf.useShelf.setState({}, true)
  const value = countdown('schedule'), ask = vi.spyOn(client, 'ask').mockResolvedValue(undefined)
  try {
    expect(live.secondsLeft(value)).toBe(2)
    shelf.pinned('first', thing('timer', value))
    await shelf.takeAway('second', 'timer')
    vi.setSystemTime(until)
    expect(live.secondsLeft(value)).toBe(0)
    app.useApp.getState().offer?.run()
    await vi.advanceTimersByTimeAsync(0)
    expect(ids('third')).toEqual([])
    expect(app.useApp.getState().notice).toBe('This timer is already over.')
    expect(ask).toHaveBeenCalledTimes(1)
  } finally { ask.mockRestore(); vi.useRealTimers() }
})

it('asks for visible values, keeps warning values wanted, and sends again on reconnect', async () => {
  shelf.useShelf.setState({}, true)
  const ask = vi.spyOn(client, 'ask').mockResolvedValue(undefined)
  const wanted = async (...ids: string[]): Promise<void> => {
    await Promise.resolve()
    expect(ask.mock.lastCall?.[0]).toBe('live.want')
    expect((ask.mock.lastCall?.[1] as { parts: { id: string }[] }).parts.map((p) => p.id)).toEqual(ids)
  }
  const value: Live = { kind: 'values', show: ['card_heat'] }
  const el = { closest: () => null } as unknown as HTMLElement
  const stop = live.showLiveBody('heat', value, el)
  shelf.pinned('one', heat('heat'))
  app.useApp.setState({ connected: true, screen: 'chat' })
  live.followLive()
  await wanted()
  side.openSide(null)
  await wanted('heat')
  stop()
  await wanted()
  const unfold = live.showLiveBody('heat', value, el)
  await wanted('heat')
  side.openSide('terminal')
  await wanted()
  side.openSide(null)
  await wanted('heat')
  side.closeSide()
  await wanted()
  side.openSide(null)
  await wanted('heat')
  doc.visibilityState = 'hidden'
  doc.dispatchEvent(new Event('visibilitychange'))
  await wanted()
  shelf.pinned('two', heat('warn', 70))
  await wanted('warn')
  expect(ask).toHaveBeenLastCalledWith('live.want', { parts: [{ id: 'warn', name: 'warn', show: ['card_heat'], warnAt: 70 }] })
  ask.mockClear()
  app.useApp.setState({ connected: false })
  app.useApp.setState({ connected: true })
  await wanted('warn')
  app.useApp.setState({ connected: false })
  unfold()
  await Promise.resolve()
  ask.mockRestore()
})

it('keeps one history point per ten seconds and drops history once it is ten minutes old', () => {
  vi.useFakeTimers()
  try {
    const start = Date.now()
    const sample = (value: number): void => live.hearLive({ at: new Date().toISOString(), readings: { card_heat: { value, unit: 'celsius' } } })
    for (let i = 0; i <= 350; i++) {
      vi.setSystemTime(start + i * 2_000)
      sample(i)
      expect(live.useLive.getState().history.card_heat!.length).toBeLessThanOrEqual(60)
    }
    const { at, readings, history } = live.useLive.getState()
    expect(at).toBe(new Date(start + 700_000).toISOString())
    expect(readings.card_heat?.value).toBe(350)
    expect(history.card_heat).toHaveLength(60)
    expect(history.card_heat![1]!.at - history.card_heat![0]!.at).toBe(10_000)
    vi.advanceTimersByTime(600_000)
    expect(live.useLive.getState().history.card_heat).toEqual([])
  } finally { vi.useRealTimers() }
})

it('follows its reminder when that is changed, has rung, is paused or removed', () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2030, 0, 1, 12))
  const ask = vi.spyOn(client, 'ask').mockResolvedValue(undefined)
  const job = (more: object): void => { app.useApp.setState({ schedules: [{ id: 'schedule', task: 'Tea', on: true, when: { kind: 'once', day: '2030-01-01', time: '12:30' }, next: until.toISOString(), ...more }] as never }) }
  const again = (): void => { shelf.useShelf.setState({}, true); shelf.pinned('first', thing('timer', countdown('schedule'), 'Tea')) }
  try {
    again(); board.followBoard()
    job({}); expect(ids('second')).toEqual(['timer'])
    const later = new Date(2030, 0, 1, 13).toISOString()
    job({ next: later, task: 'Green tea' })
    expect(shelf.thingsOf('second')[0]).toMatchObject({ id: 'timer', name: 'Green tea', is: { live: { scheduleId: 'schedule', until: later } } })
    job({ on: false, next: null }); expect(ids('second')).toEqual([])
    again(); job({ next: new Date(2030, 0, 4, 12).toISOString() }); expect(ids('second')).toEqual([])
    again(); vi.setSystemTime(until.getTime() + 20); job({ on: false, next: null }); expect(ids('second')).toEqual(['timer'])
    app.useApp.setState({ schedules: [] }); expect(ids('second')).toEqual([])
  } finally { ask.mockRestore(); vi.useRealTimers() }
})

const GB = 2 ** 30
it('shows a figure with its unit, and of a disk what is left', () => {
  expect(live.figureOf('card_heat', { value: 54.4, unit: 'celsius' })).toEqual({ number: '54', unit: '\u00b0C' })
  expect(live.figureOf('battery', { value: 18, unit: 'percent' })).toEqual({ number: '18', unit: '%' })
  expect(live.figureOf('ram', { value: 12.3 * GB, of: 32 * GB, unit: 'bytes' })).toEqual({ number: '12', unit: 'GB', of: 'In use, of 32 GB' })
  expect(live.figureOf('disk', { value: 460 * GB, of: 500 * GB, unit: 'bytes' })).toEqual({ number: '40', unit: 'GB', of: 'Free, of 500 GB' })
  expect(live.readingText('disk', { value: 460 * GB, of: 500 * GB, unit: 'bytes' })).toBe('40 GB left of 500 GB')
  expect([live.figureOf('ram', undefined), live.figureOf('processor_heat', { value: null, unit: 'celsius', why: 'No.' })]).toEqual([null, null])
})

it('draws ten minutes with the present at the right end, and leaves a hole where nobody looked', () => {
  const at = (seconds: number, value: number | null) => ({ at: 1_000_000 + seconds * 1_000, reading: { value, unit: 'celsius' as const } })
  expect(live.curveOf('card_heat', [])).toBe('')
  expect(live.curveOf('card_heat', [at(0, 50)])).toBe('')
  // Two degrees more are a small step and not a cliff: the height stands for at least 22.
  expect(live.curveOf('card_heat', [at(0, 50), at(10, 52)])).toBe('M239.9 39.7L244.0 35.5')
  expect(live.curveOf('card_heat', [at(0, 50), at(10, 50), at(300, 50), at(310, 50)]).replace(/[\d. ]+/g, '')).toBe('MLML')
  expect(live.curveOf('card_heat', [at(0, 50), at(10, null), at(20, 50)]).replace(/[\d. ]+/g, '')).toBe('ML')
  // Nothing older than ten minutes stands outside at the left.
  expect(live.curveOf('card_heat', [at(0, 50), at(600, 50), at(610, 50)])).toMatch(/^M239\.9 /)
})

it('says when it warns, and for how long a limit is passed', () => {
  const values = (key: string, warnAt?: number) => ({ kind: 'values', show: [key], ...(warnAt === undefined ? {} : { warnAt }) }) as Extract<Live, { kind: 'values' }>
  const heat = (value: number) => ({ value, unit: 'celsius' as const }), now = 10_000_000, points = [70, 81, 82, 83, 84, 84, 85, 86].map((v, i) => ({ at: now - (7 - i) * 10_000, reading: heat(v) }))
  expect(live.limitOf(values('card_heat'), heat(90), [])).toBeNull()
  expect(live.limitOf(values('card_heat', 80), heat(79), points, now)).toEqual({ now: false, says: 'Warns above 80 \u00b0C' })
  expect(live.limitOf(values('card_heat', 80), heat(86), points, now)).toEqual({ now: true, says: 'Above 80 \u00b0C for 1 minute' })
  expect(live.limitOf(values('card_heat', 80), heat(86), [], now)).toEqual({ now: true, says: 'Above 80 \u00b0C' })
  expect(live.limitOf(values('battery', 18), { value: 40, unit: 'percent' }, [])).toEqual({ now: false, says: 'Warns below 18%' })
  expect(live.limitOf(values('battery', 18), { value: 17, unit: 'percent' }, [])).toEqual({ now: true, says: 'Below 18%' })
  expect(live.limitOf(values('disk', 5), { value: 494 * GB, of: 500 * GB, unit: 'bytes' }, [])).toEqual({ now: false, says: 'Warns below 5 GB' })
  expect(live.limitOf(values('disk', 5), { value: 496 * GB, of: 500 * GB, unit: 'bytes' }, [])).toEqual({ now: true, says: 'Below 5 GB' })
})

it('counts the last half hour, and before that says when it rings', () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2030, 0, 1, 12))
  try {
    const timer = countdown('schedule') as Extract<Live, { kind: 'countdown' }>
    expect(live.timerOf(timer, 192)).toMatchObject({ big: '3:12', part: 192 / 1_800, now: false })
    expect(live.timerOf(timer, 1_800)).toMatchObject({ big: '30:00', part: 1 })
    expect(live.timerOf(timer, 0)).toMatchObject({ big: 'Time is up', part: 0, now: true })
    expect(live.timerOf(timer, 45 * 60)).toMatchObject({ says: 'Rings in 45 minutes', part: null })
    expect(live.timerOf(timer, 61 * 60)).toMatchObject({ says: 'Rings in 1 hour 1 minute' })
    expect(live.timerOf({ ...timer, until: new Date(2030, 0, 2, 6, 40).toISOString() }, 18 * 3_600)).toMatchObject({ says: 'Rings tomorrow, in 18 hours' })
  } finally { vi.useRealTimers() }
})

it('gives a timer that rang five more minutes where it stands', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(until.getTime() + 2_300)
  shelf.useShelf.setState({}, true)
  const task = 'Take the  **bread** out'
  const ask = vi.spyOn(client, 'ask').mockResolvedValueOnce([{ id: 'schedule', task }] as never).mockResolvedValueOnce({ id: 'again' })
  try {
    shelf.pinned('first', thing('timer', countdown('schedule'), 'Take the bread out'))
    shelf.pinned('first', thing('other', countdown('other schedule'), 'Take the bread out'))
    expect(shelf.rung(undefined)).toBeUndefined()
    expect(shelf.rung('schedule')?.id).toBe('timer')
    expect(await shelf.moreTime(shelf.rung('schedule')!, 5)).toBe(true)
    expect(ask).toHaveBeenCalledWith('schedules.add', expect.objectContaining({ task, remind: true, when: { kind: 'once', day: dayOf(until), time: '12:35', second: 2 } }))
    expect(shelf.thingsOf('second')).toMatchObject([
      { id: 'other', is: { live: { scheduleId: 'other schedule' } } },
      { id: 'timer', is: { live: { scheduleId: 'again', until: new Date(until.getTime() + 302_000).toISOString() } } },
    ])
    expect(shelf.rung('schedule')).toBeUndefined()
  } finally { ask.mockRestore(); vi.useRealTimers() }
})

it('adds time once and removes the new reminder if the card goes away', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(until.getTime() + 1_000)
  shelf.useShelf.setState({}, true)
  let added!: (result: { id: string }) => void
  const add = new Promise<{ id: string }>((resolve) => { added = resolve })
  const ask = vi.spyOn(client, 'ask').mockResolvedValueOnce([{ id: 'schedule', task: 'Tea' }] as never).mockReturnValueOnce(add).mockResolvedValueOnce(undefined)
  try {
    shelf.pinned('first', thing('timer', countdown('schedule')))
    const timer = shelf.rung('schedule')!, first = shelf.moreTime(timer, 5)
    expect(await shelf.moreTime(timer, 5)).toBe(false)
    expect(ask.mock.calls.map(([method]) => method)).toEqual(['schedules.list', 'schedules.add'])
    await shelf.takeAway('first', timer.id)
    added({ id: 'again' })
    expect(await first).toBe(false)
    expect(ask).toHaveBeenLastCalledWith('schedules.remove', { id: 'again' })
    expect(shelf.thingsOf('first')).toEqual([])
  } finally { ask.mockRestore(); vi.useRealTimers() }
})

it('reports why a reminder could not be set and allows another press', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(until.getTime() + 1_000)
  shelf.useShelf.setState({}, true)
  const ask = vi.spyOn(client, 'ask').mockResolvedValueOnce([{ id: 'schedule', task: 'Tea' }] as never).mockRejectedValueOnce(new Error('The service is offline.'))
    .mockResolvedValueOnce([{ id: 'schedule', task: 'Tea' }] as never).mockResolvedValueOnce({ id: 'again' })
  try {
    shelf.pinned('first', thing('timer', countdown('schedule')))
    const timer = shelf.rung('schedule')!
    expect(await app.attempt(() => shelf.moreTime(timer, 5))).toBeUndefined()
    expect(app.useApp.getState().notice).toBe('The service is offline.')
    expect(shelf.rung('schedule')).toBe(timer)
    expect(await shelf.moreTime(timer, 5)).toBe(true)
  } finally { ask.mockRestore(); vi.useRealTimers() }
})

it('waits for the next visible countdown change', () => {
  expect(live.nextCount(3_600_250)).toBe(250)
  expect(live.nextCount(1_860_000)).toBe(60_000)
  expect(live.nextCount(1_800_001)).toBe(1)
  expect(live.nextCount(1_800_000)).toBe(1_000)
  expect(live.nextCount(1_799_250)).toBe(250)
  expect(live.nextCount(250)).toBe(250)
})

it('uses the date when a timer rings after tomorrow', () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2030, 0, 1, 23, 45))
  try {
    const date = new Date(2030, 0, 3, 0, 15)
    const timer = { kind: 'countdown' as const, scheduleId: 'schedule', from: new Date().toISOString(), until: date.toISOString() }
    expect(live.timerOf(timer, 24.5 * 3_600).says).toBe(`Rings ${date.toLocaleDateString()}, in 24 hours 30 minutes`)
  } finally { vi.useRealTimers() }
})
