import { useState, type ReactNode } from 'react'
import { client } from '@desk/lib/client.ts'
import { bytes } from '@desk/lib/format.ts'
import { plainName, useModels } from '@desk/lib/models.ts'
import { attempt, useParts } from '@desk/lib/store.ts'
import { Button } from '@desk/ui/basics.tsx'
import { DownloadRow } from '@desk/ui/DownloadRow.tsx'
import { Away } from './Chats.tsx'
import { openChat } from './link.ts'
import { nav } from './nav.ts'
import { Head, Item } from './ui.tsx'

const STATE = { stopped: 'No model is loaded', starting: 'Loading', ready: 'Ready', answering: 'Answering', failed: 'The model stopped' }
/** How the computer is doing right now, and what can be done about it. */
export function Computer(): ReactNode {
  const { engine, meter, downloads, control, sessions, connected } = useParts('engine', 'meter', 'downloads', 'control', 'sessions', 'connected'), models = useModels()
  const name = engine.modelId ? models.find((m) => m.id === engine.modelId)?.name ?? plainName(engine.modelId) : null
  const active = Object.values(downloads).filter((d) => d.state !== 'done'), doing = sessions.find((s) => s.id === control?.sessionId)
  const [busy, setBusy] = useState(false)
  const run = (what: () => Promise<unknown>): void => { setBusy(true); void attempt(what).finally(() => setBusy(false)) }
  const used = meter ? meter.ramTotal - meter.ramFree : 0
  return (
    <div className="screen">
      <Head title="Computer" />
      <div className="scroll">
        <Away />
        {connected && <>
          <section className="now">
            <p className="soft">{STATE[engine.state]}</p>
            <h2>{name ?? 'It is resting'}</h2>
            {engine.error && <p className="failed">{engine.error}</p>}
            {engine.low && <p className="failed">The memory of the computer is almost full.</p>}
            {engine.heat?.hot && <p className="failed">The graphics card is above {engine.heat.limit} °C.</p>}
            {(engine.state === 'ready' || engine.state === 'starting' || engine.state === 'answering') && <Button disabled={busy} onClick={() => run(() => client.ask('engine.stop'))}>Unload the model</Button>}
          </section>
          {meter && <section className="gauges">
            <div><p><span>Memory</span><b>{bytes(used)} of {bytes(meter.ramTotal)}</b></p><i><em style={{ width: `${((used - meter.engineRam) / meter.ramTotal) * 100}%` }} /><em className="ai" style={{ width: `${(meter.engineRam / meter.ramTotal) * 100}%` }} /></i>{meter.engineRam > 0 && <small>The model takes {bytes(meter.engineRam)}, the part in red.</small>}</div>
            {meter.vramUsed !== null && <p><span>On the graphics card</span><b>{bytes(meter.vramUsed)}</b></p>}
            {meter.cardHeat != null && <p><span>Card temperature</span><b>{Math.round(meter.cardHeat)} °C</b></p>}
          </section>}
          {doing && control?.state !== 'idle' && <Item title="The AI uses the computer" text={control?.doing || doing.title} onClick={() => void attempt(() => openChat(doing.id))} />}
          {active.map((d) => <DownloadRow key={d.id} d={d} />)}
          <Item leads title="Terminal" text="Type commands yourself" onClick={() => nav.go({ kind: 'terminal', folder: null })} />
          <Item leads title="What it can run" text="Hardware, waiting times and optimizations" onClick={() => nav.go({ kind: 'machine' })} />
        </>}
      </div>
    </div>
  )
}
