import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useAway } from '../lib/away.ts'

/** A button of the message box with its own small window. That opens right at the button, on the side where there is more room, and never leaves the window of the app. */
export function Pop({ name, says, className = '', on, wide = 340, sign, children, onOpen }: { /** What it is, for the title of the window. */ name: string; /** What stands on the button, and what it says to a screen reader. */ says: { show: ReactNode; read: string }; className?: string; /** Something in it is turned on. */ on?: boolean; wide?: number; sign?: ReactNode; children: (close: () => void) => ReactNode; onOpen?: () => void }): ReactNode {
  const box = useRef<HTMLDivElement>(null), panel = useRef<HTMLDivElement>(null), [open, setOpen] = useState(false), [at, setAt] = useState({ up: true, most: 400, left: 0, wide })
  const close = (): void => { setOpen(false); box.current?.querySelector<HTMLElement>(':scope > button')?.focus() }
  useAway(box, open, () => setOpen(false))
  useLayoutEffect(() => {
    if (!open) return
    const place = (): void => {
      const b = box.current!.getBoundingClientRect(), room = (box.current!.closest('.room') ?? document.body).getBoundingClientRect(), above = b.top - 60, below = innerHeight - b.bottom - 20, wants = panel.current ? panel.current.scrollHeight : 420
      const w = Math.min(wide, room.width - 24), left = Math.max(room.left + 12 - b.left, Math.min(0, room.right - 12 - w - b.left))
      const up = wants <= above || above >= below, next = { up, most: Math.round(up ? above : below), left: Math.round(left), wide: Math.round(w) }
      setAt((was) => (was.up === next.up && was.most === next.most && was.left === next.left && was.wide === next.wide ? was : next))
    }
    place()
    const sizes = new ResizeObserver(place)
    sizes.observe(box.current!); if (panel.current) sizes.observe(panel.current.firstElementChild!)
    addEventListener('resize', place)
    return () => { sizes.disconnect(); removeEventListener('resize', place) }
  }, [open, wide])
  return (
    <div className="pop" ref={box}>
      <button type="button" className={`pop-button ${className} ${on ? 'on' : ''}`} aria-haspopup="dialog" aria-expanded={open} aria-label={says.read} title={says.read} onClick={() => { if (!open) onOpen?.(); setOpen(!open) }}>{sign}{says.show}</button>
      <AnimatePresence>
        {open && <motion.div ref={panel} className={`pop-panel ${className ? `${className}-sheet` : ''}`} role="dialog" aria-label={name} style={{ left: at.left, width: at.wide, maxHeight: at.most, transformOrigin: at.up ? '24px 100%' : '24px 0', ...(at.up ? { bottom: 'calc(100% + 8px)' } : { top: 'calc(100% + 8px)' }) }} initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ duration: 0.14, ease: [0.2, 0.8, 0.2, 1] }}><div>{children(close)}</div></motion.div>}
      </AnimatePresence>
    </div>
  )
}
