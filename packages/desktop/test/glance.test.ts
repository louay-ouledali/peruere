import { describe, expect, it, vi } from 'vitest'
import type { Eyes } from '../src/main/glance.ts'

vi.mock('electron', () => ({ BrowserWindow: class {}, desktopCapturer: {}, globalShortcut: {}, ipcMain: { handle: () => {}, on: () => {} }, screen: {} }))
const { look } = await import('../src/main/glance.ts')

const eyes = (pid: number, picture = 'data:image/png;base64,AA'): Eyes & { taken: number } => {
  const e = { taken: 0, front: async () => ({ handle: '42', pid }), shots: async () => { e.taken++; return [{ id: 'window:7:0', name: 'Other', picture: 'x' }, { id: 'window:42:0', name: 'Invoice', picture }] } }
  return e
}

describe('asking about what is on the screen', () => {
  it('takes the picture of the window in front and no other', async () => {
    expect(await look(eyes(5), 9)).toEqual({ picture: 'data:image/png;base64,AA', title: 'Invoice' })
  })
  it('takes none while a window of this app is in front', async () => {
    const e = eyes(9)
    expect((await look(e, 9)).problem).toContain('this app'); expect(e.taken).toBe(0)
  })
  it('says when the window gives no picture', async () => {
    expect((await look(eyes(5, ''), 9)).problem).toContain('No picture')
  })
})
