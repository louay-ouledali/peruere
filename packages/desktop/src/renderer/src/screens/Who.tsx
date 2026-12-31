import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { client } from '../lib/client.ts'
import { atDesk } from '../lib/side.ts'
import { attempt, saveSettings, useApp, useParts } from '../lib/store.ts'
import { Switch } from '../ui/basics.tsx'
import { Face } from '../ui/Face.tsx'

/** Asked once each time the window begins, and only where there is something to choose. */
let asked = false
export function useAsks(): [boolean, () => void] {
  const [over, setOver] = useState(asked), known = useApp((s) => s.profiles), ask = useApp((s) => s.settings?.beginWith === 'ask')
  // One that was made meanwhile is no reason to ask in the middle of the work.
  useEffect(() => { if (known && !over && !(atDesk() && ask && known.all.length > 1)) { asked = true; setOver(true) } }, [known, over, ask])
  return [!over && !!known && ask && known.all.length > 1 && atDesk(), () => { asked = true; setOver(true) }]
}
/** Which profile the program goes on with. */
export function WhoPage({ onDone }: { onDone: () => void }): ReactNode {
  const { profiles } = useParts('profiles'), [always, setAlways] = useState(false), [busy, setBusy] = useState(false), box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.querySelector('button')?.focus() }, [])
  const choose = (id: string): void => { setBusy(true); void attempt(async () => { const now = await client.ask('profiles.use', { id }); useApp.setState({ profiles: now }); if (always) await saveSettings({ beginWith: id }); onDone() }).finally(() => setBusy(false)) }
  const keys = (e: KeyboardEvent): void => { const by = /Right|Down/.test(e.key) ? 1 : /Left|Up/.test(e.key) ? -1 : 0, all = [...box.current!.querySelectorAll('button')]; if (by) { e.preventDefault(); all[(all.indexOf(document.activeElement as HTMLButtonElement) + by + all.length) % all.length]?.focus() } }
  return (
    <motion.main className="who-page" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.12 } }}>
      <h1>Which profile?</h1>
      <div className="who-all" ref={box} role="group" aria-label="Profiles" onKeyDown={keys}>{profiles?.all.map((p) => <button key={p.id} type="button" disabled={busy} onClick={() => choose(p.id)}><Face of={p.picture} size={104} /><b>{p.name}</b>{p.inUse && <small>Used last</small>}</button>)}</div>
      <label className="who-always"><Switch label="Always begin with the one I choose now" on={always} onChange={setAlways} /><span>Always begin with the one I choose now</span></label>
      <p>You can change this under Improve, Profiles.</p>
    </motion.main>
  )
}
