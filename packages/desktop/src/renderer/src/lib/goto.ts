import { client } from './client.ts'
import { go, useApp } from './store.ts'
import { useTalk } from '../talk/state.ts'

/** The app was asked to open one of its pages. Only the one where it was asked does it: the window, or the phone that has that chat open. */
export function followPages(me: 'window' | 'phone'): void {
  client.on('app.go', ({ page, sessionId, by, talk }) => {
    if (talk ? useTalk.getState().live?.id !== talk : by !== me) return
    if (me === 'phone' && useApp.getState().open !== sessionId) return
    go(page)
  })
}
