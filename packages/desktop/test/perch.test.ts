import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { around, BOX, FACE, faceAt, place, screenOf, snap, type Area, type Display } from '../src/main/perch-place.ts'

/** Nothing of this opens a window: all of the desktop is made up. */
const made: { options: Record<string, unknown>; sent: unknown[][]; through: boolean[]; shown: number }[] = [], handles = new Map<string, (...a: any[]) => unknown>(), keys = new Set<string>()
const areas = [{ id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }]
vi.mock('electron', () => ({
  BrowserWindow: class {
    me = { options: {} as Record<string, unknown>, sent: [] as unknown[][], through: [] as boolean[], shown: 0 }
    webContents = { send: (...a: unknown[]) => this.me.sent.push(a), setWindowOpenHandler: () => {}, on: () => {} }
    constructor(options: Record<string, unknown>) { this.me.options = options; made.push(this.me) }
    once(_: string, run: () => void) { run() } on() {} loadFile() {} loadURL() {} setBounds() {} destroy() {} isVisible() { return true } hide() {} showInactive() { this.me.shown++ }
    setIgnoreMouseEvents(on: boolean) { this.me.through.push(on) }
  },
  globalShortcut: { register: (k: string) => { keys.add(k); return true }, unregister: (k: string) => keys.delete(k) },
  ipcMain: { handle: (n: string, run: (...a: any[]) => unknown) => handles.set(n, run), on: (n: string, run: (...a: any[]) => unknown) => handles.set(n, run) },
  screen: { getPrimaryDisplay: () => areas[0], getAllDisplays: () => areas, getCursorScreenPoint: () => ({ x: 10, y: 10 }), on: () => {}, removeListener: () => {} },
}))
vi.mock('@app/core/still', () => ({ still: async () => ({ idleMs: () => 0, plugged: () => true, full: () => false, pressed: () => false }) }))
const { Perch } = await import('../src/main/perch.ts')

const inside = (p: { x: number; y: number }, a: Area, w = FACE, h = FACE): boolean => p.x >= a.x && p.y >= a.y && p.x + w <= a.x + a.width && p.y + h <= a.y + a.height
// 1920x1080 at 100, 125 and 150 %, as the desktop counts them, without the task bar.
const SCALED: Area[] = [{ x: 0, y: 0, width: 1920, height: 1040 }, { x: 0, y: 0, width: 1536, height: 824 }, { x: 0, y: 0, width: 1280, height: 672 }]
const two: Display[] = [{ id: 1, area: SCALED[0]! }, { id: 2, area: { x: -1536, y: 100, width: 1536, height: 824 } }]

describe('where the bot stands', () => {
  it('snaps to the nearest edge and never lies outside, at any scaling', () => {
    for (const a of SCALED) {
      for (const p of [{ x: -500, y: 300 }, { x: a.width + 500, y: 300 }, { x: 400, y: -200 }, { x: 400, y: 5_000 }, { x: a.width / 2, y: 30 }]) expect(inside(faceAt(snap(p, a), a), a)).toBe(true)
      expect(snap({ x: 12, y: 300 }, a).edge).toBe('left'); expect(snap({ x: a.width - 90, y: 300 }, a).edge).toBe('right'); expect(snap({ x: 600, y: 20 }, a).edge).toBe('top'); expect(snap({ x: 600, y: a.height - 80 }, a).edge).toBe('bottom')
    }
  })
  it('keeps its place on an edge when the scaling changes', () => {
    const spot = snap({ x: 1900, y: 1040 - FACE }, SCALED[0]!)
    for (const a of SCALED) expect(faceAt(spot, a).y + FACE).toBe(a.height)
  })
  it('remembers a place for each screen, and moves to one that is there', () => {
    const kept = { screen: 2, spots: { 1: { edge: 'top' as const, at: 0 }, 2: { edge: 'left' as const, at: 1 } } }
    expect(place(kept, two).face).toEqual({ x: -1536, y: 100 + 824 - FACE })
    expect(place(kept, [two[0]!]).face).toEqual({ x: 0, y: 0 })
    expect(screenOf({ x: -100, y: 500 }, two).id).toBe(2); expect(screenOf({ x: 9_000, y: 500 }, two).id).toBe(1)
  })
  it('opens towards the middle, with the whole window on the screen', () => {
    for (const a of SCALED) for (const spot of (['left', 'right', 'top', 'bottom'] as const).flatMap((edge) => [0, 0.5, 1].map((at) => ({ edge, at })))) {
      const face = faceAt(spot, a), got = around(face, a)
      expect(inside(got.window, a, got.window.width, got.window.height)).toBe(true)
      expect({ x: got.window.x + got.face.x, y: got.window.y + got.face.y }).toEqual(face)
      expect(got.window.width).toBeLessThanOrEqual(BOX.width)
    }
    expect(around({ x: 0, y: 0 }, SCALED[0]!)).toMatchObject({ side: 'left', up: false })
    expect(around({ x: 1848, y: 968 }, SCALED[0]!)).toMatchObject({ side: 'right', up: true })
  })
})

describe('the window and what may reach it', () => {
  let folder: string
  const app = { webContents: { send: () => {} } }, shown = vi.fn()
  const start = () => new Perch({ window: () => app as never, show: shown, look: () => ({ colours: {} }), file: join(folder, 'perch.json') })
  beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'perch-')); made.length = 0; handles.clear(); keys.clear(); shown.mockClear() })
  afterEach(() => rmSync(folder, { recursive: true, force: true }))
  const fromApp = { sender: app.webContents }, stranger = { sender: {} }

  it('is off until the app’s own window asks, and comes back only when it was out', () => {
    let p = start(); p.begin(); expect(made).toHaveLength(0)
    handles.get('perch-out')!(stranger, 'first'); handles.get('perch-out')!(fromApp, '../x'); expect(made).toHaveLength(0)
    handles.get('perch-out')!(fromApp, 'first'); expect(made).toHaveLength(1); p.end()
    p = start(); p.begin(); expect(made).toHaveLength(2)
    handles.get('perch-back')!(fromApp); p.end()
    p = start(); p.begin(); expect(made).toHaveLength(2); p.end()
  })
  it('never takes the focus, lies above and outside the task bar, and lets clicks through', () => {
    const p = start(); p.out('first')
    expect(made[0]!.options).toMatchObject({ focusable: false, alwaysOnTop: true, skipTaskbar: true, transparent: true, frame: false, show: false })
    expect(made[0]!.through).toEqual([true]); expect(made[0]!.shown).toBe(1)
    p.end()
  })
  it('only answers its own window, and holds Escape only while something is open', () => {
    const p = start(); p.out('first')
    expect(handles.get('perch-told')!(stranger)).toBeNull(); expect(handles.get('perch-told')!(fromApp)).toBeNull()
    handles.get('perch-home')!(fromApp); handles.get('perch-app')!(stranger, 'chat', 'x'); expect(shown).not.toHaveBeenCalled(); expect(handles.get('perch-state')!(fromApp)).toBe('first')
    handles.get('perch-opened')!(stranger, true); expect(keys.size).toBe(0)
    p.end()
  })
})
