import type { ReactNode } from 'react'
import { useApp } from '../lib/store.ts'
import { bytes, installed } from '../lib/format.ts'

/** What fills the memory at this moment, drawn to size: the model, everything else, and what is free. */
export function InUse(): ReactNode {
  const m = useApp((s) => s.meter)
  if (!m) return null
  const others = Math.max(0, m.ramTotal - m.ramFree - m.engineRam)
  const lanes = [
    { name: 'RAM', total: m.ramTotal, parts: [{ k: 'model', v: m.engineRam }, { k: 'rest', v: others }], free: m.ramFree },
  ]
  return (
    <div className="map in-use" role="img" aria-label={lanes.map((l) => `${l.name}: ${bytes(l.free)} of ${installed(l.total)} free`).join('. ')}>
      {lanes.map((l) => <div key={l.name} className="lane"><span className="lane-name">{l.name}</span><div className="lane-bar">{l.parts.filter((p) => p.v > 0).map((p) => <i key={p.k} className={p.k} style={{ width: `${(p.v / l.total) * 100}%` }} />)}</div><span className="lane-size">{bytes(l.free)} free</span></div>)}
      <div className="map-key">{m.engineRam > 0 && <span><i className="model" />The model</span>}<span><i className="rest" />{m.engineRam > 0 ? 'Other programs' : 'In use'}</span><span><i className="free" />Free</span></div>
    </div>
  )
}
