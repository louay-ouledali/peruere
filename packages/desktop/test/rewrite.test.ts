import { describe, expect, it, vi } from 'vitest'
import type { Board, Keys } from '../src/main/rewrite.ts'

vi.mock('electron', () => ({ BrowserWindow: class {}, clipboard: {}, globalShortcut: {}, ipcMain: { handle: () => {}, on: () => {} }, screen: {} }))
const { plainly, putBack, takeMarked } = await import('../src/main/rewrite.ts')

const now = async (): Promise<void> => {}
/** A clipboard and a keyboard that are only in memory. `marked` is what Ctrl C copies. */
function desk(marked: string, kind = 'Notepad') {
  let held: Record<string, string> = { text: 'old', html: '<b>old</b>' }, front = { handle: '1', pid: 7, kind }, lost = false
  const typed: string[] = [], pasted: string[] = [], chords: string[] = []
  const board: Board = { keep: async () => { if (lost) return null; const was = { ...held }; return async () => { held = was } }, text: async () => held['text'] ?? '', write: async (t) => { held = { text: t } }, clear: async () => { held = {} } }
  const keys: Keys = { front: async () => front, chord: async (l) => { chords.push(l); if (l === 'c' && marked) held = { text: marked }; if (l === 'v') pasted.push(held['text']!); return true }, type: async (t) => { typed.push(t); return true } }
  return { board, keys, typed, pasted, chords, held: () => held, goElsewhere: () => { front = { ...front, handle: '2' } }, cannotKeep: () => { lost = true } }
}

describe('help with words in any program', () => {
  it('types no sign that would act as a key in the other program', () => {
    expect(plainly('a\u001b[2J\u0008b\tc\nd\u007f')).toBe('a[2Jb\tc\nd')
  })
  it('takes what is marked and leaves the clipboard as it was', async () => {
    const d = desk('Some words')
    expect(await takeMarked(d.keys, d.board, 99, now)).toEqual({ text: 'Some words', handle: '1' })
    expect(d.held()).toEqual({ text: 'old', html: '<b>old</b>' })
  })
  it('says when nothing is marked', async () => {
    const d = desk('')
    expect((await takeMarked(d.keys, d.board, 99, now)).problem).toBe('Mark some words first.'); expect(d.held()['text']).toBe('old')
  })
  it('never presses a key in a terminal, in this app, or over a clipboard it could not put back', async () => {
    const terminal = desk('x', 'CASCADIA_HOSTING_WINDOW_CLASS'), own = desk('x'), full = desk('x')
    full.cannotKeep()
    for (const [d, app] of [[terminal, 99], [own, 7], [full, 99]] as const) {
      expect((await takeMarked(d.keys, d.board, app, now)).problem).toBeTruthy(); expect(d.chords).toEqual([])
    }
  })
  it('writes into the same window only, pastes more than one line, and else copies', async () => {
    const d = desk('')
    expect(await putBack(d.keys, d.board, '1', 'New words', now)).toEqual({}); expect(d.typed).toEqual(['New words'])
    expect(await putBack(d.keys, d.board, '1', 'Two\nlines', now)).toEqual({}); expect(d.pasted).toEqual(['Two\nlines']); expect(d.held()['text']).toBe('old')
    d.goElsewhere()
    expect((await putBack(d.keys, d.board, '1', 'Elsewhere', now)).problem).toContain('Ctrl V'); expect(d.held()).toEqual({ text: 'Elsewhere' }); expect(d.typed).toHaveLength(1)
  })
})
