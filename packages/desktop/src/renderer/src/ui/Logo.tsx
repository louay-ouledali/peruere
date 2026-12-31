import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react'
import { drawing, type Drawing } from '../lib/mark.ts'
import '../logo.css'

/** One part of the logo, in the colour of the theme. */
export function Drawn({ of, className = '', style, ref }: { of: Drawing; className?: string; style?: CSSProperties; ref?: Ref<HTMLElement> }): ReactNode {
  const id = useId().replace(/[^\w]/g, ''), html = useMemo(() => ({ __html: drawing(of, id) }), [of, id])
  return <i ref={ref} className={`drawn ${className}`} style={style} aria-hidden="true" dangerouslySetInnerHTML={html} />
}

/** Half a round of the ring in logo.css: out to one side and back. */
const HALF = 1_700

/** The logo. While something loads, a ring turns behind it. Then the ring comes back to its place first, and goes. */
export function Logo({ size, loading = false }: { size: number; loading?: boolean }): ReactNode {
  const [on, setOn] = useState(loading)
  const turning = useRef<HTMLElement>(null)
  useEffect(() => {
    if (loading) { setOn(true); return }
    // Someone who wants less motion has no animation here, so the ring just goes.
    const turn = turning.current?.getAnimations()[0]
    const t = setTimeout(() => setOn(false), turn ? HALF - (Number(turn.currentTime) % HALF) : 0)
    return () => clearTimeout(t)
  }, [loading])
  // Under 32 pixels the fine parts would blur, so the mark is bolder there. The thin ring needs more than 64.
  const small = size < 32, fine = size > 64
  return (
    <span className={`logo ${on ? 'on' : ''}`} style={{ width: size, height: size }} aria-hidden="true">
      <span><Drawn ref={turning} of={fine ? 'ring' : 'ring-small'} /></span>
      <Drawn of={small ? 'mark-small' : 'mark'} />
    </span>
  )
}
