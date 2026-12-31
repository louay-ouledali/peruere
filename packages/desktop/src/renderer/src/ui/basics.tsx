import { useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { isHit, pieces, toView, useSeek } from '../lib/seek.ts'
import { up } from '../lib/store.ts'
import { Icon, IconButton, type IconName } from './Icons.tsx'
import './clear.css'

type Look = 'main' | 'plain' | 'quiet' | 'danger'
export function Button({ look = 'plain', small, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { look?: Look; small?: boolean }): ReactNode {
  return <button type="button" className={`button ${look} ${small ? 'small' : ''} ${className}`} {...rest} />
}

/** Something that can't be taken back. It asks once more in its own place, everywhere in the same way: what it does, then the one that keeps it. Escape or going somewhere else keeps it too, so nothing stays armed. */
export function Sure({ label, icon, yes, say, keep = 'Keep it', quiet, link, disabled, title, onYes, onAsk }: { /** Before it asks. */ label: ReactNode; /** Only a sign, with the label as its tip. */ icon?: IconName; /** What the second click does. */ yes: ReactNode; say?: ReactNode; keep?: string; quiet?: boolean; link?: boolean; disabled?: boolean; title?: string; onYes: () => void; /** For a row that says more while it asks. */ onAsk?: (open: boolean) => void }): ReactNode {
  const [open, show] = useState(false), setOpen = (o: boolean): void => { show(o); onAsk?.(o) }
  if (!open && icon) return <IconButton icon={icon} look="small" tip={String(label)} disabled={disabled} onClick={() => setOpen(true)} />
  if (!open) return link ? <button type="button" className="link" disabled={disabled} onClick={() => setOpen(true)}>{label}</button> : <Button small look={quiet ? 'quiet' : 'plain'} disabled={disabled} onClick={() => setOpen(true)}>{label}</Button>
  return (
    <span className="sure" role="group" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
      {say && <span className="soft">{say}</span>}
      <Button small look="danger" disabled={disabled} title={title} onClick={() => { setOpen(false); onYes() }}>{yes}</Button>
      <Button small look="quiet" autoFocus onClick={() => setOpen(false)}>{keep}</Button>
    </span>
  )
}

/** A choice between a few words. The plate slides to the chosen one. */
export function Choice<T extends string>({ value, options, onChange, name }: { value: T; options: { value: T; label: string; icon?: ReactNode; locked?: boolean; title?: string }[]; onChange: (v: T) => void; name: string }): ReactNode {
  return (
    <div className="choice" role="radiogroup" aria-label={name}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} title={o.title} className={o.locked ? 'locked' : ''} onClick={() => onChange(o.value)}>
          {o.value === value && <motion.span layoutId={`choice-${name}`} className="plate" transition={{ type: 'spring', stiffness: 520, damping: 40 }} />}
          <span>{o.icon}{o.label}</span>
        </button>
      ))}
    </div>
  )
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }): ReactNode {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)}>
      <motion.span layout transition={{ type: 'spring', stiffness: 600, damping: 36 }} />
    </button>
  )
}

/** One setting. While somebody looks for something, those that fit stand out and the others step back. `more` is what only some want to know, behind one word. `below` is for what needs the whole width. `open`: the whole row leads to another page. */
export function Row({ title, text, more, children, below, open, sign: own }: { open?: () => void; /** The logo of a model. Nothing else has a picture here. */ sign?: ReactNode; title: string; text?: ReactNode; more?: string; children?: ReactNode; below?: ReactNode }): ReactNode {
  const [all, setAll] = useState(false), words = useSeek((s) => s.words), hit = !!words && isHit(words, title, `${typeof text === 'string' ? text : ''} ${more ?? ''}`)
  const name = hit ? pieces(words, title).map((x, i) => (i % 2 ? <mark key={i}>{x}</mark> : x)) : title
  const row = (
    <div ref={hit ? toView : undefined} className={`row ${hit ? 'hit' : ''} ${own ? 'signed' : ''} ${open ? 'leads' : ''}`}>
      {own}
      <div><h3>{open ? <button type="button" className="row-open" onClick={open}>{name}</button> : name}</h3>{text && <p>{text}{more && <> {all ? more : <button type="button" className="more-words" aria-label={`More about: ${title}`} onClick={() => setAll(true)}>More</button>}</>}</p>}</div>
      {children && <div className="row-side">{children}</div>}
      {open && <Icon name="right" />}
    </div>
  )
  return below ? <div className="row-tall">{row}<div className="row-below">{below}</div></div> : row
}

/** One topic of the settings: a sentence about it, and a few rows. With a title it is a page below a topic, with a way back. */
export function Page({ title, lead, sign, children }: { /** A picture before the title. */ sign?: ReactNode; title?: string; lead?: ReactNode; children: ReactNode }): ReactNode {
  return (
    <section className={`page ${title ? 'below' : ''}`}>
      {title && <header><button type="button" className="way-back" aria-label="Back" title="Back (Esc)" onClick={up}><Icon name="left" /></button>{sign}<h2>{title}</h2></header>}
      {lead && <p className="lead">{lead}</p>}
      {children}
    </section>
  )
}
