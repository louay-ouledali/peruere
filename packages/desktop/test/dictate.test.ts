import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ on: new Map<string, (e: unknown, x: unknown) => unknown>(), keys: new Map<string, () => void>(), typed: [] as string[], copied: '', can: true }))
vi.mock('electron', () => {
  class BrowserWindow { webContents = { send: () => {}, on: () => {}, setWindowOpenHandler: () => {} }; on(): void {} loadFile(): Promise<void> { return Promise.resolve() } setAlwaysOnTop(): void {} setIgnoreMouseEvents(): void {} setPosition(): void {} showInactive(): void {} hide(): void {} destroy(): void {} }
  return { BrowserWindow, clipboard: { writeText: (t: string) => { m.copied = t } }, globalShortcut: { register: (k: string, run: () => void) => { if (m.keys.has(k)) return false; m.keys.set(k, run); return true }, unregister: (k: string) => { m.keys.delete(k) } }, ipcMain: { handle: (n: string, f: never) => { m.on.set(n, f) }, on: (n: string, f: never) => { m.on.set(n, f) } }, screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1000, height: 800 } }) } }
})
vi.mock('@app/core/typing', () => ({ typeText: async (t: string) => { m.typed.push(t); return m.can } }))
const { Dictate } = await import('../src/main/dictate.ts')

describe('dictation in any program', () => {
  const heard = new Map<string, () => void>(), page = { send: (_: string, what: string) => { told.push(what) }, on: (n: string, run: () => void) => { heard.set(n, run) } }, say = (n: string, x: unknown, sender: unknown = page): unknown => m.on.get(n)!({ sender }, x)
  let told: string[] = [], d: InstanceType<typeof Dictate>
  beforeEach(() => { told = []; m.on.clear(); m.keys.clear(); m.typed = []; m.copied = ''; m.can = true; d = new Dictate({ window: () => ({ webContents: page }) as never, look: () => ({ colours: {} }) }); expect(say('dictate-key', 'Control+Alt+D')).toBe('') })
  const press = (k = 'Control+Alt+D'): void => m.keys.get(k)!()

  it('begins and ends with the same key, and writes the words where the cursor is', async () => {
    press(); say('dictate-now', { state: 'listening' }); expect(m.keys.has('Escape')).toBe(true)
    press(); say('dictate-now', { state: 'writing' }); expect(told).toEqual(['start', 'finish']); expect(m.keys.has('Escape')).toBe(false)
    press(); expect(told).toHaveLength(2)
    say('dictate-put', 'Hello. '); await vi.waitFor(() => expect(m.typed).toEqual(['Hello. '])); await Promise.resolve(); press(); expect(told.at(-1)).toBe('start')
  })
  it('takes Esc only while the microphone is on', () => { press(); say('dictate-now', { state: 'listening' }); press('Escape'); expect(told.at(-1)).toBe('drop'); say('dictate-now', { state: 'idle' }); expect([...m.keys.keys()]).toEqual(['Control+Alt+D']) })
  it('copies the words when they can’t be written there', async () => { m.can = false; press(); say('dictate-now', { state: 'listening' }); say('dictate-now', { state: 'writing' }); say('dictate-put', 'Hello.'); await vi.waitFor(() => expect(m.copied).toBe('Hello.')) })
  it('writes nothing that nobody dictated, and hears only the page of the app', () => { say('dictate-put', 'x'); say('dictate-now', { state: 'writing' }, {}); say('dictate-put', 'x', {}); expect(m.typed).toEqual([]) })
  it('stops listening when its page loads anew or breaks, so Esc is free again', () => { for (const n of ['did-navigate', 'render-process-gone']) { press(); say('dictate-now', { state: 'listening' }); expect(m.keys.has('Escape')).toBe(true); heard.get(n)!(); expect(m.keys.has('Escape')).toBe(false); press(); expect(told.at(-1)).toBe('start') } })
  it('gives all keys back', () => { press(); say('dictate-now', { state: 'listening' }); d.end(); expect(m.keys.size).toBe(0) })
})
