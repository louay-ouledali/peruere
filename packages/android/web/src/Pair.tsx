import { useEffect, useState, type ReactNode } from 'react'
import { client } from '@desk/lib/client.ts'
import { wrong } from '@desk/lib/format.ts'
import { Button } from '@desk/ui/basics.tsx'
import { Logo } from '@desk/ui/Logo.tsx'
import { usePocket } from './link.ts'
import { native, type Found } from './native.ts'

/** The first screen: scan, give the phone a name, and say yes at the computer. */
export function Pair(): ReactNode {
  const hello = usePocket((s) => s.hello)!
  const [found, setFound] = useState<Found | null>(null), [name, setName] = useState(hello.device), [number, setNumber] = useState(''), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => native.on('number', (n) => setNumber(n.number)), [])
  const run = (what: () => Promise<void>): void => { setBusy(true); setProblem(''); what().catch((e: unknown) => setProblem(wrong(e))).finally(() => { setBusy(false); setNumber('') }) }
  const scan = (): void => run(async () => { const f = await native.ask('scan'); if (f && 'code' in f) setFound(f) })
  const pair = (): void => run(async () => {
    const yes = await native.ask('pair', { ...found!, name: name.trim() })
    setFound(null)
    if (!yes) throw new Error('The computer said no, or nobody answered there in time.')
    usePocket.setState({ hello: await native.ask('hello') }); void client.connect().catch(() => {})
  })
  const trouble = problem && <p className="failed" role="alert">{problem}</p>
  if (number) return <main className="middle"><Logo size={128} loading /><h1>Say yes on your computer</h1><p className="soft">It asks whether to let this phone in, and shows this number.</p><p className="big-number">{number}</p></main>
  if (found) return (
    <main className="middle">
      <h1>Your computer was found</h1>
      <p className="soft">Next, your phone asks for your finger or your screen lock. It makes a key with it that later confirms risky things.</p>
      <label>Name of this phone<input className="field" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label>
      {trouble}
      <div className="stack"><Button look="main" disabled={busy || !name.trim()} onClick={pair}>{busy ? 'Pairing' : 'Pair this phone'}</Button><Button look="quiet" disabled={busy} onClick={() => setFound(null)}>Scan again</Button></div>
    </main>
  )
  return (
    <main className="middle">
      <Logo size={128} />
      <h1>Your computer’s AI, in your hand</h1>
      <ol><li>On your computer, open the app and choose Phone.</li><li>Let phones in, then choose Pair a phone.</li><li>Scan the code it shows.</li></ol>
      <p className="soft">Both have to be in the same Wi-Fi. Nothing goes over the internet.</p>
      {trouble}
      <div className="stack"><Button look="main" disabled={busy} onClick={scan}>Scan the code</Button></div>
    </main>
  )
}
