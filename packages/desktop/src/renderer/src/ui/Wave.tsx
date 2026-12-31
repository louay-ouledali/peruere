import type { ReactNode } from 'react'
import { waveOf } from '../lib/voices.ts'

/** The picture of a voice: its own wave. `level` is how loud it speaks right now, 0 to 1; without it the wave rests. */
export function Wave({ id, level }: { id: string; level?: number | undefined }): ReactNode {
  return (
    <span className="wave" aria-hidden="true"><svg viewBox="0 0 42 42">{waveOf(id).map((v, i) => {
      const half = (2 + v * 13) * (level === undefined ? 1 : 0.35 + level * (0.8 + ((i * 3) % 5) / 6))
      return <line key={i} x1={6 + i * 6} x2={6 + i * 6} y1={21 - Math.min(half, 16)} y2={21 + Math.min(half, 16)} />
    })}</svg></span>
  )
}
