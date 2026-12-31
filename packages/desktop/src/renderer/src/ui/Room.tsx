import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type { ContextUse, Message, Session } from '@app/shared'
import { useAway } from '../lib/away.ts'
import { client } from '../lib/client.ts'
import { guess, pageCount } from '../lib/format.ts'
import { attempt, openSession, refreshGrid, useApp } from '../lib/store.ts'
import { Picks } from './Picks.tsx'
import { Memory } from './Slide.tsx'
import './room.css'

const PARTS: [keyof ContextUse['parts'], string][] = [['chat', 'Your chat'], ['files', 'Files'], ['commands', 'Commands'], ['screens', 'Pages and windows'], ['notes', 'Summary'], ['memory', 'Other chats'], ['instructions', 'Instructions']]
const NONE: Message[] = [], /** As wide as it is in styles.css. */ WIDE = 244

/** How much of this chat the model has in mind: drawn as one bar, with what fills it. Below it the size, and two ways to make room. */
export function Room({ session }: { session: Session }): ReactNode {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), box = useRef<HTMLDivElement>(null)
  const use = useApp((s) => s.context[session.id]), grid = useApp((s) => (session.modelId ? s.grids[session.modelId] : undefined))
  const used = useApp((s) => s.context[session.id]?.used ?? guess(s.messages[session.id] ?? NONE, session.contextTokens)), total = session.contextTokens
  const share = Math.min(1, used / total), percent = share > 0 && share < 0.01 ? 1 : Math.round(share * 100), idle = session.state === 'idle'
  const [left, setLeft] = useState(0)
  useAway(box, open, () => setOpen(false))
  // It begins under its button, and moves only as far as it must to stay inside the chat.
  useLayoutEffect(() => { const at = box.current?.getBoundingClientRect(), stage = box.current?.closest('main')?.getBoundingClientRect(); if (open && at && stage) setLeft(Math.max(stage.left + 12 - at.left, Math.min(0, stage.right - 12 - WIDE - at.left))) }, [open])
  useEffect(() => { if (open && !grid && session.modelId) void attempt(() => refreshGrid(session.modelId!)) }, [open, grid, session.modelId])
  const run = (what: () => Promise<unknown>): void => { setBusy(true); void attempt(what).finally(() => { setBusy(false); setOpen(false) }) }
  const parts = PARTS.map(([k, name], i) => ({ name, i, share: (use?.parts[k] ?? 0) / total })).filter((x) => x.share >= 0.004), sizes = grid?.cells.filter((c) => c.effort === session.effort) ?? []
  return (
    <div className="memory" ref={box}>
      <button type="button" className="memory-button" aria-expanded={open} aria-label={`How much it has in mind: ${percent}% full`} title={`${used.toLocaleString()} of ${total.toLocaleString()} tokens`} onClick={() => setOpen(!open)}>
        <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" opacity="0.28" /><circle className={share > 0.8 ? 'high' : ''} cx="12" cy="12" r="8.5" pathLength="100" strokeDasharray={`${percent} 100`} transform="rotate(-90 12 12)" /></svg>
        {percent}% full
      </button>
      <AnimatePresence>
        {open && (
          <motion.div className="memory-pop room-pop" style={{ left, right: 'auto' }} role="dialog" aria-label="What it has in mind" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.16 }}>
            <header><span>In mind</span><b>{pageCount(used) < 1 ? 'Under 1' : pageCount(used)} of {pageCount(total)} pages</b></header>
            <div className="room-bar" role="img" title={parts.map((p) => `${p.name} ${p.share < 0.01 ? 'under 1' : Math.round(p.share * 100)}%`).join(', ')} aria-label={parts.map((p) => `${p.name} ${Math.max(1, Math.round(p.share * 100))}%`).join(', ') || `${percent}% full`}>{parts.length ? parts.map((p) => <i key={p.name} data-part={p.i} style={{ width: `${p.share * 100}%` }} />) : <i data-part={0} style={{ width: `${share * 100}%` }} />}</div>
            <Memory sizes={sizes} value={total} words={(t) => `${pageCount(t)} pages`} onPick={(contextTokens) => void attempt(() => client.ask('sessions.update', { id: session.id, contextTokens }))} />
            <Picks name="Make room" kind="do" all={[
              { id: 'short', name: 'Shorten', icon: 'layers', say: 'Keeps the important points of this chat. When it gets full, the oldest part is shortened by itself.', off: !idle || busy, act: () => run(() => client.ask('sessions.shorten', { id: session.id })) },
              ...(session.unkept ? [] : [{ id: 'fresh', name: 'Start fresh', icon: 'write' as const, say: 'A new chat that knows the summary of this one.', off: !idle || busy, act: () => run(async () => openSession((await client.ask('sessions.fresh', { id: session.id })).id)) }]),
            ]} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
