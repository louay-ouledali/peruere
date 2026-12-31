import type { ReactNode } from 'react'
import { motion } from 'motion/react'
import type { Fit, Hardware } from '@app/shared'
import { bytes, installed } from '../lib/format.ts'

/** Where the model will live: the card, the RAM and the disk, each drawn to its real size. */
export function MemoryMap({ fit, hardware }: { fit: Fit; hardware: Hardware }): ReactNode {
  const m = fit.memory
  const card = hardware.gpus.find((g) => !g.shared && (g.vramBytes ?? 0) >= 2e9) ?? hardware.gpus.find((g) => g.vendor === 'apple')
  const total = hardware.memory.totalBytes
  const lanes = [
    ...(card ? [{ name: card.shared ? 'Shared memory' : 'Graphics card', total: card.shared ? total : (card.vramBytes ?? 0), parts: [{ k: 'model', v: m.modelOnCard }, { k: 'context', v: m.contextOnCard }, { k: 'work', v: m.workOnCard }] }] : []),
    ...(card?.shared ? [] : [{ name: 'RAM', total, parts: [{ k: 'model', v: m.modelInRam }, { k: 'context', v: m.contextInRam }] }]),
  ]
  const widest = Math.max(...lanes.map((l) => l.total), 1)
  return (
    <div className="map">
      {lanes.map((l) => {
        const used = l.parts.reduce((n, p) => n + p.v, 0)
        return (
          <div key={l.name} className="lane">
            <span className="lane-name">{l.name}</span>
            <div className="lane-bar" style={{ width: `${(l.total / widest) * 100}%` }}>
              {l.parts.filter((p) => p.v > 0).map((p) => <motion.i key={p.k} className={p.k} initial={{ width: 0 }} animate={{ width: `${(p.v / l.total) * 100}%` }} transition={{ type: 'spring', stiffness: 160, damping: 26 }} />)}
            </div>
            <span className="lane-size">{bytes(used)} of {installed(l.total)}</span>
          </div>
        )
      })}
      <div className="map-key">
        <span><i className="model" />Model</span><span><i className="context" />Conversation</span>{m.workOnCard > 0 && <span><i className="work" />Working space</span>}
        {m.onDisk > 1e8 && <span className="map-disk">{bytes(m.onDisk)} stays on the disk and is read when needed</span>}
      </div>
    </div>
  )
}
