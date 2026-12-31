import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from './basics.tsx'
import { Logo } from './Logo.tsx'

/** After so long the ring turns, and after so long there is a way to ask again. */
const RING = 450, AGAIN = 5_000
/** Around a page. As long as it has nothing to show, because its answer is on the way or never came, it isn't just an empty place. */
export function Waits({ children }: { children: ReactNode }): ReactNode {
  const mark = useRef<HTMLDivElement>(null), [late, setLate] = useState<'ring' | 'again' | null>(null), [turn, setTurn] = useState(0)
  useEffect(() => {
    const me = mark.current!, box = me.parentElement!, timers: ReturnType<typeof setTimeout>[] = []
    const calm = (): void => { for (const t of timers.splice(0)) clearTimeout(t) }
    const look = (): void => {
      const before = me.previousElementSibling
      if (before && !before.matches('.head')) { calm(); setLate(null) }
      else if (!timers.length) timers.push(setTimeout(() => setLate('ring'), RING), setTimeout(() => setLate('again'), AGAIN))
    }
    const watch = new MutationObserver(look)
    watch.observe(box, { childList: true }); look()
    return () => { watch.disconnect(); calm() }
  }, [turn])
  return (
    <>
      <Fragment key={turn}>{children}</Fragment>
      <div ref={mark} className="page-waits" role="status" hidden={!late}>
        {late === 'ring' ? <Logo size={96} loading /> : late === 'again' && <><p>This takes longer than usual, or it did not work.</p><Button small onClick={() => { setLate(null); setTurn(turn + 1) }}>Try again</Button></>}
      </div>
    </>
  )
}
