import { useEffect, type ReactNode } from 'react'
import type { ToolCall } from '@app/shared'
import { client } from '../lib/client.ts'
import { loadDraw, tellDraw, useDraw } from '../lib/draw.ts'
import { atDesk } from '../lib/side.ts'
import { useAlive } from '../lib/alive.ts'
import { Button } from './basics.tsx'
import { Filling } from './Figure.tsx'
import { Ring } from './Ring.tsx'
import './pictures.css'

/** The AI has asked for pictures and has stepped aside for it. One sees the picture come, and can call the AI back. */
export function Draws({ call }: { call: ToolCall }): ReactNode {
  const now = useDraw((s) => s.state?.now), all = (call.input as { pictures?: { title?: string }[] } | null)?.pictures ?? [], many = all.length || 1
  useEffect(() => { if (atDesk() && !useDraw.getState().state) void loadDraw() }, [])
  const alive = useAlive((s) => s.figures), part = now ? (now.step ? now.step / now.of : 0) : 1
  const at = now ? many - now.left : many, title = all[at - 1]?.title ?? 'The picture', shape = now ? `${now.wish.width} / ${now.wish.height}` : '1 / 1'
  return (
    <section className={`draws ${alive ? 'alive' : ''}`} aria-label="Pictures are being made">
      <div className="draws-look" style={{ aspectRatio: shape }}>{alive && <Filling part={part} />}{now?.look ? <img src={now.look} alt="" style={alive ? { opacity: Math.max(0, part * 1.25 - 0.25) } : undefined} /> : !alive && <Ring size={30} />}</div>
      <div role="status">
        <b>{title}</b>
        <p>{many > 1 ? `Picture ${Math.max(1, at)} of ${many}. ` : ''}{!now ? (atDesk() ? 'The model for words comes back.' : 'Your computer is drawing.') : now.step ? `Step ${now.step} of ${now.of}.` : `${now.doing}.`}</p>
        <p className="soft">The model for words has left the memory of this computer so there is room to draw. It comes back by itself.</p>
        {now && <Button small onClick={() => tellDraw(() => client.ask('draw.stop'))}>Stop, and call it back</Button>}
      </div>
    </section>
  )
}
