import type { ReactNode } from 'react'
import type { Live, LiveValue } from '@app/shared'
import { CURVE, curveOf, figureOf, limitOf, liveName, readingText, timerOf, useHistory, useLeft, useReading } from '../lib/live.ts'
import type { Thing } from '../lib/shelf.ts'
import { Ring } from './Ring.tsx'

/** One value: the figure, and the last ten minutes as a line, so one sees at once whether it climbs. */
function Value({ of, live, named }: { of: LiveValue; live: Extract<Live, { kind: 'values' }>; named: boolean }): ReactNode {
  const reading = useReading(of), points = useHistory(of), figure = figureOf(of, reading), limit = live.show[0] === of ? limitOf(live, reading, points) : null
  const name = named && <small>{liveName({ kind: 'values', show: [of] })}</small>
  if (!figure) return <div className="live-value">{name}<p>{readingText(of, reading)}</p>{limit && <small>{limit.says}</small>}</div>
  return (
    <div className="live-value">
      {name}
      <div className={`live-num ${limit?.now ? 'now' : ''}`}><b>{figure.number}</b><em>{figure.unit}</em></div>
      <svg className="live-curve" viewBox={`0 0 ${CURVE.wide} ${CURVE.high}`} preserveAspectRatio="none" aria-hidden><path d={curveOf(of, points)} /></svg>
      {figure.of && <small>{figure.of}</small>}
      {limit && <small className={limit.now ? 'now' : ''}>{limit.says}</small>}
    </div>
  )
}

/** The ring closes with the time that is left. */
function Countdown({ live }: { live: Extract<Live, { kind: 'countdown' }> }): ReactNode {
  const { big, says, part, now } = timerOf(live, useLeft(live))
  return (
    <div className="live-value">
      <div className={`live-num ${now ? 'now' : ''}`} role="timer">{part !== null && <Ring part={part} state="waits" size={38} />}<b>{big}</b></div>
      <small className={now ? 'now' : ''}>{says}</small>
    </div>
  )
}

/** What stays in view beside the chat: values of this computer, and timers. */
export function LiveView({ t }: { t: Thing }): ReactNode {
  if (t.is.kind !== 'live') return null
  const { live } = t.is
  return <div className="live-part">{live.kind === 'countdown' ? <Countdown live={live} /> : live.show.map((of) => <Value key={of} of={of} live={live} named={live.show.length > 1} />)}</div>
}
