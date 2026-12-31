import { useEffect, useRef, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { closePaper, useSide } from '../lib/side.ts'
import { useApp } from '../lib/store.ts'
import { DrawHere } from './DrawHere.tsx'
import { IconButton } from './Icons.tsx'
import { MyNotes } from './MyNotes.tsx'
import './paper.css'

/** Where one writes a note or draws: over the chat, in the middle. What comes of it stands on the right, which only shows things. */
export function Paper(): ReactNode {
  const paper = useSide((s) => s.paper), box = useRef<HTMLElement>(null), before = useRef<HTMLElement | null>(null)
  useEffect(() => { if (!paper) return; before.current = document.activeElement as HTMLElement | null; if (!box.current?.contains(document.activeElement)) box.current?.focus(); return () => { if (before.current?.isConnected) before.current.focus() } }, [paper])
  // Another chat is another place. What was written is saved already.
  const open = useApp((s) => s.open), was = useRef(open)
  useEffect(() => { if (was.current !== open) { was.current = open; closePaper() } }, [open])
  if (!paper) return null
  return (
    <motion.section ref={box} tabIndex={-1} className="paper" role="dialog" aria-label={paper === 'notes' ? 'Notes' : 'Drawing'} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }} onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); closePaper() } }}>
      <header><IconButton icon="left" look="small" tip="Back to the chat" tipAt="right" onClick={closePaper} /><h2>{paper === 'notes' ? 'Notes' : 'Drawing'}</h2></header>
      {paper === 'notes' ? <MyNotes /> : <DrawHere />}
    </motion.section>
  )
}
