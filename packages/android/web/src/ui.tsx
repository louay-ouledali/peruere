import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useDragControls } from 'motion/react'
import { Icon, type IconName } from '@desk/ui/Icons.tsx'
import { nav } from './nav.ts'

/** A sheet from below, over everything, also over the bar at the bottom. It closes with back, with a touch beside it, or by pulling it down. */
export function Sheet({ open, title, onClose, children, tall }: { open: boolean; title: string; onClose: () => void; children: ReactNode; tall?: boolean }): ReactNode {
  return createPortal(<AnimatePresence>{open && <Open title={title} onClose={onClose} tall={tall}>{children}</Open>}</AnimatePresence>, document.body)
}
function Open({ title, onClose, children, tall }: { title: string; onClose: () => void; children: ReactNode; tall?: boolean }): ReactNode {
  const close = useRef(onClose), box = useRef<HTMLDivElement>(null), pull = useDragControls()
  close.current = onClose
  useEffect(() => { const was = document.activeElement as HTMLElement | null, done = nav.sheet(() => close.current()); was?.blur(); box.current?.focus(); return () => { done(); was?.isConnected && was.tagName === 'BUTTON' && was.focus() } }, [])
  return (
    <motion.div className="veil" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, pointerEvents: 'none' }} transition={{ duration: 0.18 }} onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <motion.div ref={box} className={`up ${tall ? 'tall' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', stiffness: 520, damping: 46 }}
        drag="y" dragListener={false} dragControls={pull} dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 1 }} onDragEnd={(_, i) => { if (i.offset.y > 110 || i.velocity.y > 600) onClose() }}>
        <header onPointerDown={(e) => { if (!(e.target as HTMLElement).closest('button')) pull.start(e) }}><i aria-hidden="true" /><h2>{title}</h2><button type="button" onClick={onClose}>Close</button></header>
        <div className="up-body">{children}</div>
      </motion.div>
    </motion.div>
  )
}

/** One line of a list that leads somewhere or does something. */
export function Item({ title, text, icon, on, bad, side, disabled, leads, onClick, onHold }: { title: string; /** Another page or a choice stands behind it. */ leads?: boolean; text?: ReactNode; icon?: IconName; on?: boolean; bad?: boolean; side?: ReactNode; disabled?: boolean; onClick: () => void; /** A long press. */ onHold?: () => void }): ReactNode {
  return <button type="button" className={`item ${on ? 'on' : ''}`} aria-pressed={on} disabled={disabled} onClick={onClick} onContextMenu={onHold && ((e) => { e.preventDefault(); onHold() })}>{icon && <Icon name={icon} />}<span><b className={bad ? 'failed' : ''}>{title}</b>{text && <small>{text}</small>}</span>{side}{on && <Icon name="done" />}{leads && <Icon name="right" />}</button>
}
export function Head({ title, children, onTitle, back }: { title: string; children?: ReactNode; onTitle?: () => void; back?: boolean }): ReactNode {
  return (
    <header className="head">
      {back && <button type="button" className="head-back" aria-label="Back" onClick={() => nav.back()}><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button>}
      {onTitle ? <button type="button" className="head-title" onClick={onTitle}><h1>{title}</h1></button> : <h1>{title}</h1>}
      {children}
    </header>
  )
}
