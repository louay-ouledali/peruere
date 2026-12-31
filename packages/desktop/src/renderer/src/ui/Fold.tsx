import { useState, type ReactNode } from 'react'
import { isHit, useSeek } from '../lib/seek.ts'
import { Icon } from './Icons.tsx'
import './fold.css'

const open = (): string[] => { try { return JSON.parse(localStorage.getItem('folds') ?? '[]') as string[] } catch { return [] } }

/** Settings that belong together, in one block: its title stands out, one line says how things are, and the whole head opens and closes it. Which are open is kept. */
export function Fold({ id, title, line, act, finds = [], children }: { id: string; title: string; line: ReactNode; /** The one thing that should not wait until somebody opens it. */ act?: ReactNode; /** The titles of the rows inside, so the search of the settings opens it. */ finds?: string[]; children: ReactNode }): ReactNode {
  const [kept, setKept] = useState(() => open().includes(id)), words = useSeek((s) => s.words)
  const found = !!words && [title, ...finds].some((t) => isHit(words, t)), shown = kept || found
  const turn = (): void => { setKept(!shown); localStorage.setItem('folds', JSON.stringify([...open().filter((x) => x !== id), ...(shown ? [] : [id])])) }
  return (
    <section className={`folded ${shown ? 'open' : ''}`}>
      <header>
        <button type="button" className="fold-head" aria-expanded={shown} aria-controls={`fold-${id}`} onClick={turn}><span><b>{title}</b><small>{line}</small></span></button>
        {act}
        <Icon name="right" />
      </header>
      <div id={`fold-${id}`} className="fold-body" inert={!shown}><div><div>{children}</div></div></div>
    </section>
  )
}
