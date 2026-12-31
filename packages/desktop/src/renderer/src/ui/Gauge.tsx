import { type ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { client } from '../lib/client.ts'
import { bytes } from '../lib/format.ts'
import { stateText, STROKES, strokes } from '../lib/gauge.ts'
import { plainName } from '../lib/models.ts'
import { attempt, go, useApp, useParts } from '../lib/store.ts'

/** Bottom left, always there: whether a model is loaded, and what it and everything else take of the RAM. */
export function Gauge(): ReactNode {
  const { engine, models, settings } = useParts('engine', 'models', 'settings')
  // Measured every two seconds. Only what can be seen here counts, so most of the time nothing has to be drawn.
  const m = useApp(useShallow(({ meter }) => meter && { ...strokes(meter), free: bytes(meter.ramFree), taken: bytes(meter.ramTotal - meter.ramFree), total: bytes(meter.ramTotal), mine: meter.engineRam > 0 ? bytes(meter.engineRam) : '', heat: meter.cardHeat ?? null }))
  const name = engine.modelId ? models.find((x) => x.id === engine.modelId)?.name ?? plainName(engine.modelId) : 'the model', text = stateText(engine.state, name)
  const heat = m?.heat != null && settings?.level === 'advanced' ? `, card at ${m.heat} °C` : ''
  return (
    <section className={`gauge ${engine.state}`} aria-label="Model and RAM">
      <button type="button" className="gauge-open" title={`${text}${m ? `\n${m.taken} of ${m.total} RAM in use` : ''}`} onClick={() => go('computer')}>
        <b>{text}</b>
        {m && <span className="gauge-ram" aria-hidden="true">{Array.from({ length: STROKES }, (_, i) => <i key={i} className={i < m.own ? 'own' : i < m.own + m.other ? 'other' : ''} />)}</span>}
        {m && <small>{m.mine && <span>{m.mine} for the model, </span>}{m.free}<span>{m.mine ? ` free${heat}` : ' of RAM free'}</span></small>}
      </button>
      {engine.state === 'ready' && <button type="button" className="gauge-off" title={`Take ${name} out of the RAM`} onClick={() => void attempt(() => client.ask('engine.stop'))}>Unload</button>}
    </section>
  )
}
