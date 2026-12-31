import { type ReactNode } from 'react'
import { Icon } from '../ui/Icons.tsx'
import { useTalk } from './state.ts'
import { stopWaiting, useWait, waitAgain } from './wait.ts'

/** Bottom left while its name is waited for. An open microphone is never without this sign. */
export function Waiting(): ReactNode {
  const status = useTalk((s) => s.status), live = useTalk((s) => s.live), { on, stopped, low } = useWait()
  if (!window.bridge.name || !status?.settings.byName || live || !(on || stopped || low)) return null
  const text = on ? `Say “${status.phrase}”` : low && !stopped ? 'Rests, the battery is low' : 'It isn’t listening'
  return (
    <div className={`listening ${on ? 'on' : ''}`} role="status" title={on ? `The microphone is open and waits for “${status.phrase}”. Nothing is kept, and nothing leaves this computer.` : text}>
      <Icon name="mic" /><span>{text}</span>
      {(on || stopped) && <button type="button" onClick={on ? stopWaiting : waitAgain}>{on ? 'Stop' : 'Listen'}</button>}
    </div>
  )
}
