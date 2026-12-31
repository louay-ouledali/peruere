import { useEffect, useState, type ReactNode } from 'react'
import type { ModelNews, Tip, TipAsk, TipLook } from '@app/shared'
import { client } from '../lib/client.ts'
import { loadDraw } from '../lib/draw.ts'
import { bytes } from '../lib/format.ts'
import { useKeyList } from '../lib/keys.ts'
import { useSeek } from '../lib/seek.ts'
import { soon } from '../lib/soon.ts'
import { hasSide } from '../lib/side.ts'
import { attempt, go, newChat, useApp, type Screen, type Start } from '../lib/store.ts'
import { useTold } from '../lib/tell.ts'
import { usedAll } from '../lib/used.ts'
import { useWords, writeWords } from '../lib/words.ts'
import { Button } from '../ui/basics.tsx'
import { IconButton } from '../ui/Icons.tsx'
import { openRehearsal } from './Rehearse.tsx'
import './hint.css'

/** The news of the last answer, for a day when the next one is slow to come. */
const NEWS = 'hints news', keptNews = (): ModelNews[] => { try { return JSON.parse(localStorage.getItem(NEWS) ?? '[]') as ModelNews[] } catch { return [] } }

/** What only the window knows. */
async function asked(): Promise<TipAsk> {
  const s = useApp.getState(), until = useTold.getState().quiet.until
  // A slow or dead line must not leave this place empty and then push the page.
  const news = await soon(client.ask('shop.news'), 1_500, s.settings?.web ? keptNews() : [], (n) => localStorage.setItem(NEWS, JSON.stringify(n)))
  return {
    used: usedAll(), quiet: !!until && Date.parse(until) > Date.now(),
    keys: { glance: !!window.bridge.glance && !localStorage.getItem('glance-key'), words: !!window.bridge.rewrite && !localStorage.getItem('words-key') },
    news: news.slice(0, 20).map((n) => ({ id: n.id, name: n.name, text: n.says, repo: n.repo })),
  }
}
/** One for each new chat: coming back to the same one shows the same tip. */
const ofStart = new WeakMap<Start, Promise<Tip | null>>()

const say = (words: string): void => { writeWords('new', words); setTimeout(() => document.querySelector<HTMLElement>('.composer textarea')?.focus(), 60) }
const ACTS: Record<NonNullable<TipLook['act']>, () => void> = {
  rehearse: () => openRehearsal(), keys: () => useKeyList.setState({ open: true }), bell: () => useTold.setState({ open: true }),
  who: () => { newChat(); setTimeout(() => document.querySelector<HTMLElement>('.composer button.who')?.click(), 120) },
  'ask-mine': () => say('Look through my own things: '),
}
function look(to: TipLook): void {
  if (to.screen) go(to.screen as Screen, to.deep ?? null)
  else if (to.setting) { go('settings'); setTimeout(() => useSeek.setState({ words: to.setting! }), 60) }
  else if (to.chat) newChat(to.chat === 'work' ? { kind: 'work' } : to.chat === 'research' ? { research: 'normal' } : to.chat === 'unkept' ? { unkept: true } : {})
  else if (to.act) ACTS[to.act]()
}
async function get({ what, id }: NonNullable<Tip['get']>): Promise<void> {
  if (what === 'model') await client.ask('downloads.start', { modelId: id })
  else if (what === 'speech') await client.ask('voice.download', { model: id })
  else { await loadDraw(); await client.ask('draw.fetch', { modelId: id }) }
}

/** Under a new chat, one thing the app can do for this person. Quiet while somebody writes, and off with its switch in the settings. */
export function Tips(): ReactNode {
  const start = useApp((s) => s.start), on = useApp((s) => !!s.settings && s.settings.tips !== false), begun = useApp((s) => s.models.length + s.outside.models.length > 0 || s.sessions.length > 2)
  const writes = useWords((s) => !!s.new?.trim()), [tip, setTip] = useState<Tip | null>(null)
  useEffect(() => {
    if (!on || !begun || !hasSide()) return
    let here = true
    setTip(null)
    let next = ofStart.get(start)
    if (!next) ofStart.set(start, next = asked().then((ask) => client.ask('tips.next', ask)))
    next.then((t) => { if (here) setTip(t) }, () => {})
    return () => { here = false }
  }, [start, on, begun])
  if (!on || !tip || writes) return null
  const gone = (): void => { ofStart.set(start, Promise.resolve(null)); setTip(null) }
  const away = (): void => { gone(); void attempt(() => client.ask('tips.away', { id: tip.id })) }
  return (
    <aside className="hint" aria-label="Something to try">
      <div>
        <p><b>{tip.name}</b>{tip.text}</p>
        <div className="hint-ways">
          {tip.get && <Button small onClick={() => { gone(); void attempt(() => get(tip.get!)) }}>Get it, {bytes(tip.get.bytes)}</Button>}
          <Button small look="quiet" onClick={() => { gone(); look(tip.look) }}>Have a look</Button>
        </div>
      </div>
      <IconButton icon="close" look="small" tip="Don’t show this again" tipAt="to-left" onClick={away} />
    </aside>
  )
}
