import { fileURLToPath } from 'node:url'
import { createElement as h, type FunctionComponent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// A list that is still being read is not an empty one. Each of these screens is drawn as it looks before the answer is there.
vi.hoisted(() => {
  const nothing = (): void => {}
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: nothing, removeItem: nothing })
  vi.stubGlobal('window', { bridge: { side: {}, service: async () => ({}) }, phone: { postMessage: nothing, onmessage: null }, addEventListener: nothing, matchMedia: () => ({ matches: false, addEventListener: nothing }), localStorage: globalThis.localStorage })
})
// A sheet of the phone lays itself over the page, which there is no page for here. None is open anyway.
vi.mock('../../android/web/src/ui.tsx', async (whole) => ({ ...((await whole()) as object), Sheet: () => null }))
const { useApp } = await import('../src/renderer/src/lib/store.ts')

/** Drawn without a browser, a store shows what it began with. So that is what gets changed. */
const state = useApp.getInitialState() as unknown as Record<string, unknown>
const before = { ...state }
beforeEach(() => { Object.assign(state, before, { connected: true, settings: { level: 'vibe', asks: {}, roles: {} } }) })
// Loaded by a name in a variable: the phone's screens are checked with their own settings, not with the window's.
const screen = async (file: string, name: string): Promise<FunctionComponent<Record<string, unknown>>> => ((await import(/* @vite-ignore */ file)) as Record<string, FunctionComponent<Record<string, unknown>>>)[name]!
const WINDOW = '../src/renderer/src', PHONE = fileURLToPath(new URL('../../android/web/src', import.meta.url)).replaceAll('\\', '/')
const drawn = async (file: string, name: string, props: Record<string, unknown> = {}): Promise<string> => renderToStaticMarkup(h(await screen(file, name), props))

const bot = { id: 'b', name: 'Ash', tools: ['services'] }
const connection = { id: 'c', kind: 'openai', name: 'Far', state: 'ok', shown: 0, models: 0, month: { calls: 0 } }

describe('nothing is called empty before it was read', () => {
  const ALL: [what: string, file: string, name: string, props: Record<string, unknown>, says: string][] = [
    ['the small programs that are kept', `${WINDOW}/work/Kept.tsx`, 'KeptList', {}, 'Nothing is kept yet'],
    ['the collections in the menu of a chat', `${WINDOW}/work/Collections.tsx`, 'CollectionPick', { sessionId: 's', onDone: () => {} }, 'Chats in a collection'],
    ['the models of a connection', `${WINDOW}/screens/Connections.tsx`, 'Picker', { c: connection }, 'offers no model'],
    ['what a bot follows', `${WINDOW}/work/Follow.tsx`, 'Follows', { b: bot }, 'Something you work on'],
    ['what a bot may read alone', `${WINDOW}/screens/Bots.tsx`, 'Reads', { b: bot }, 'Nothing is connected yet']
  ]
  it.each(ALL)('%s', async (_, file, name, props, says) => { expect(await drawn(file, name, props)).not.toContain(says) })

  it('what is always allowed, on its page and on the card that leads there', async () => {
    expect(await drawn(`${WINDOW}/screens/Settings.tsx`, 'Permissions')).not.toContain('Nothing yet')
    state['deep'] = 'allowed'
    expect(await drawn(`${WINDOW}/screens/Settings.tsx`, 'Permissions')).not.toContain('Nothing yet')
  })
  it('the commands of a chat', async () => {
    state['open'] = 's'
    expect(await drawn(`${WINDOW}/ui/Runs.tsx`, 'Runs', { of: null })).not.toContain('shows here')
    state['messages'] = { s: [] }
    expect(await drawn(`${WINDOW}/ui/Runs.tsx`, 'Runs', { of: null })).toContain('shows here')
  })
  it('the chats on the phone', async () => {
    const chats = (): Promise<string> => drawn(`${PHONE}/Chats.tsx`, 'Chats')
    expect(await chats()).not.toContain('No chats yet')
    state['ready'] = true
    expect(await chats()).toContain('No chats yet')
    state['ready'] = false; state['connected'] = false
    expect(await chats()).toContain('when the computer answers')
  })
})
