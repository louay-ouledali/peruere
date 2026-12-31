import { useEffect, useRef, type ReactNode } from 'react'
import { KEYS, useKeyList } from '../lib/keys.ts'
import { tried } from '../lib/used.ts'

const close = (): void => useKeyList.setState({ open: false })
/** All keys on one plate. F1 opens and closes it. */
export function Keys(): ReactNode {
  const open = useKeyList((s) => s.open)
  useEffect(() => { if (open) tried('keys') }, [open])
  return open ? <Open /> : null
}
function Open(): ReactNode {
  const box = useRef<HTMLDialogElement>(null), before = useRef(document.activeElement as HTMLElement | null)
  useEffect(() => { box.current?.showModal(); const was = before.current; return () => { if (was?.isConnected) was.focus({ preventScroll: true }) } }, [])
  return (
    <dialog ref={box} className="find keys" aria-label="Keys" onCancel={(e) => { e.preventDefault(); close() }} onClick={(e) => { if (e.target === e.currentTarget) close() }} onKeyDown={(e) => { if (e.key === 'F1') { e.preventDefault(); e.stopPropagation(); close() } }}>
      <div tabIndex={-1} autoFocus>{KEYS.map((g) => <section key={g.name} aria-label={g.name}><h3>{g.name}</h3><dl>{g.keys.map((k) => <div key={k.keys}><dt>{k.says}</dt><dd>{k.keys.split(' ').map((x) => <kbd key={x}>{x}</kbd>)}</dd></div>)}</dl></section>)}</div>
    </dialog>
  )
}
