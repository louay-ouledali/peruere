import type { ReactNode } from 'react'
import { localPlace } from '@app/shared'
import { dropCaptures, follow, useChanging, type Sight } from '../lib/changing.ts'
import { client } from '../lib/client.ts'
import { useApp } from '../lib/store.ts'
import { Compare } from './Compare.tsx'
import './changing.css'

// Pictures are taken from the start of the app on, whether or not the side is open. The phone has no pages beside the chat.
const pages = window.bridge?.side
if (pages) {
  const sight: Sight = { here: (chat) => client.ask('work.here', { sessionId: chat }), take: (url) => pages.picture(url), wait: (ms) => new Promise((r) => setTimeout(r, ms)) }
  useApp.subscribe((now, before) => {
    if (before.connected && !now.connected) dropCaptures()
    follow(now, before, sight)
  })
}

/** Goes to the tab that shows the page, or opens one. */
async function show(url: string): Promise<void> {
  const side = window.bridge.side
  if (!side) return
  const tab = (await side.pages()).tabs.find((t) => localPlace(t.url) === localPlace(url))
  if (tab) side.press('choose', tab.id); else await side.open(url)
}

/** What the last answer changed on the page of this work, as pictures. Nothing without a pair. */
export function Changing({ chat }: { chat: string }): ReactNode {
  const pair = useChanging((s) => s[chat]?.at(-1))
  if (!pair) return null
  return (
    <div className="changing">
      <Compare before={pair.before} after={pair.after} name="The page" />
      <p>Before and after the last change</p>
      <button type="button" className="link" onClick={() => void show(pair.url)}>Open the page</button>
    </div>
  )
}
