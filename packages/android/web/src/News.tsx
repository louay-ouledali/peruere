import type { ReactNode } from 'react'
import type { NewsItem } from '@app/shared'
import { client } from '@desk/lib/client.ts'
import { openNews, putAway, useTold } from '@desk/lib/tell.ts'
import { attempt, useApp } from '@desk/lib/store.ts'
import { Button } from '@desk/ui/basics.tsx'
import { Entries, Quiet, useSeen } from '@desk/ui/Tell.tsx'
import { openChat } from './link.ts'
import { Head } from './ui.tsx'

/** Everything that came, as a page of the phone. */
export function News(): ReactNode {
  const items = useTold((s) => s.items), connected = useApp((s) => s.connected), was = useSeen(true)
  // A chat opens in the way of the phone. Every other place is opened as the window names it.
  const open = (n: NewsItem): void => {
    const { to, id } = n.go
    if ((to !== 'chat' && to !== 'research') || !id) return openNews(n)
    putAway(n.id)
    void client.ask('news.seen', { ids: [n.id] }).catch(() => {})
    void attempt(() => openChat(id))
  }
  return (
    <div className="screen inside">
      <Head title="What came" back />
      <div className="scroll">
        {!connected ? <p className="soft empty">Your computer has to answer first.</p> : <>
          <Entries was={was} open={open} acts />
          <h2 className="quiet-head">Quiet time</h2>
          <Quiet />
          {!!items?.length && <Button small look="quiet" onClick={() => void attempt(() => client.ask('news.remove', { ids: items.map((n) => n.id) }))}>Clear the list</Button>}
        </>}
      </div>
    </div>
  )
}
