import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useAway } from '../lib/away.ts'
import { Icon, IconButton, type IconName } from './Icons.tsx'
import { Picks } from './Picks.tsx'

export interface Extra { name: string; /** With one for each, the menu shows them as pictures. */ icon?: IconName; /** A few words about it, where the name alone is not enough. */ note?: string; /** The keys that do the same. */ keys?: string; /** Whether it is on. Missing: it is something to do, not something to switch. */ on?: boolean; act: () => void }

/** One button for everything one needs now and then, so the place itself stays empty: beside the message box, and under an answer (`under`). */
export function More({ items, under, what = 'More with this answer' }: { items: Extra[]; under?: boolean; what?: string }): ReactNode {
  const box = useRef<HTMLDivElement>(null), [open, setOpen] = useState(false)
  useAway(box, open, () => setOpen(false))
  const walk = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault(); const all = [...e.currentTarget.querySelectorAll('button')], at = all.indexOf(document.activeElement as HTMLButtonElement)
    all[(at + (e.key === 'ArrowDown' ? 1 : all.length - 1) + (at < 0 && e.key === 'ArrowUp' ? 1 : 0)) % all.length]?.focus()
  }
  if (!items.length) return null
  return (
    <div className={`more ${under ? 'low' : ''}`} ref={box}>
      <IconButton icon={under ? 'more' : 'plus'} {...(under ? { look: 'small' as const } : {})} tip={under ? what : 'Add'} tipAt="above" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} />
      <AnimatePresence>
        {open && (
          <motion.div className={`more-list ${!under && items.every((x) => x.icon) ? 'pictured' : ''}`} role="menu" aria-label={under ? what : 'Add'} onKeyDown={walk} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 4 }} transition={{ duration: 0.13 }}>
            {!under && items.every((x) => x.icon) ? <Picks name="Add" kind="do" all={items.map((x) => ({ id: x.name, name: x.name, icon: x.icon!, say: x.note ?? '', ...(x.keys ? { note: x.keys } : {}), act: () => { x.act(); setOpen(false) } }))} /> : items.map((x, i) => (
              <button key={x.name} type="button" autoFocus={i === 0} role={x.on === undefined ? 'menuitem' : 'menuitemcheckbox'} {...(x.on === undefined ? {} : { 'aria-checked': x.on })} onClick={() => { x.act(); setOpen(false) }}>
                <span>{x.name}{x.note && <small>{x.note}</small>}</span>{x.on && <Icon name="done" />}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
