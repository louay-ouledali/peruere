import { useEffect, useState, type ReactNode } from 'react'
import { attempt } from '../lib/store.ts'
import { Button } from '../ui/basics.tsx'

/** Sends a bot out onto the screen, and calls it back. Not on the phone. */
export function PerchButton({ botId }: { botId: string }): ReactNode {
  const perch = window.bridge.perch, [out, setOut] = useState<string | null>(null)
  useEffect(() => { if (!perch) return; void perch.state().then(setOut, () => {}); return perch.onState(setOut) }, [perch])
  if (!perch) return null
  return <Button onClick={() => void attempt(() => (out === botId ? perch.back() : perch.out(botId)))}>{out === botId ? 'Back into the app' : 'Put it on the screen'}</Button>
}
