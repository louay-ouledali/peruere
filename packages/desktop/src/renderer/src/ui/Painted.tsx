import { memo, type ReactNode } from 'react'
import { paint } from '../lib/paint.ts'

/** Code with a calm tone for its parts. `of`: the language, as it stands above a block or at the end of a file name. */
export const Painted = memo(function Painted({ text, of }: { text: string; of: string }): ReactNode {
  return paint(text, of).map(([kind, words], i) => (kind ? <span key={i} className={`is-${kind}`}>{words}</span> : words))
})
