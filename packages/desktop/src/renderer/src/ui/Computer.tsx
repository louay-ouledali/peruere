import type { ReactNode } from 'react'
import { motion } from 'motion/react'
import type { Hardware } from '@app/shared'
import { bytes, installed } from '../lib/format.ts'
import { useApp } from '../lib/store.ts'

export interface Fact { is: 'card' | 'chip' | 'memory' | 'disk'; name: string; value: string; more: string }
/** What this computer is made of, in words anybody knows. */
export function factsOf(hw: Hardware, free?: string | null): Fact[] {
  const card = hw.gpus.find((g) => !g.shared) ?? hw.gpus[0]
  const disk = [...hw.disks].filter((d) => !d.removable).sort((a, b) => b.freeBytes - a.freeBytes)[0]
  return [
    { is: 'card', name: 'Graphics card', value: card ? card.name : 'None found', more: card ? (card.shared ? 'Uses the computer\u2019s RAM' : card.vramBytes ? `${bytes(card.vramBytes)} of its own memory` : 'Memory unknown') : 'Models will run on the processor' },
    { is: 'chip', name: 'Processor', value: hw.cpu.name, more: `${hw.cpu.physicalCores} cores${hw.cpu.performanceCores ? `, ${hw.cpu.performanceCores} of them fast` : ''}` },
    { is: 'memory', name: 'RAM', value: installed(hw.memory.totalBytes), more: free ? `${free} free` : `${bytes(hw.memory.freeBytes)} free when last checked` },
    { is: 'disk', name: 'Disk', value: disk ? `${bytes(disk.freeBytes)} free` : 'Unknown', more: disk ? `${disk.kind === 'nvme' ? 'Fast SSD' : disk.kind === 'ssd' ? 'SSD' : disk.kind === 'hdd' ? 'Hard drive, models will load slowly' : 'Drive'} ${disk.mount}` : '' },
  ]
}

export function Computer(): ReactNode {
  const hw = useApp((s) => s.hardware), free = useApp((s) => s.meter && bytes(s.meter.ramFree))
  if (!hw) return <p className="soft">Reading your hardware. This takes a few seconds.</p>
  return (
    <>
      <dl className="facts">{factsOf(hw, free).map((f, i) => <motion.div key={f.name} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: i * 0.09 }}><dt>{f.name}</dt><dd>{f.value}</dd><dd className="soft">{f.more}</dd></motion.div>)}</dl>
      {hw.notes.length > 0 && <p className="soft">{hw.notes.join(' ')}</p>}
    </>
  )
}
