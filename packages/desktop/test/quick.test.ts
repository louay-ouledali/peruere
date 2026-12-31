import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ BrowserWindow: class {}, globalShortcut: {}, ipcMain: {}, screen: {} }))
const { isKey } = await import('../src/main/quick.ts')
describe('the key for a quick question', () => {
  it('needs more than a letter, and nothing twice', () => {
    for (const good of ['Control+Shift+Space', 'Alt+Space', 'Super+K', 'Control+F12']) expect(isKey(good)).toBe(true)
    for (const bad of ['A', 'Shift+A', 'Space', 'Control+', 'Control+Control+A', 'Control+Delete', 'Control+a', '']) expect(isKey(bad)).toBe(false)
  })
})
