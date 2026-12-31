import { memo, useId, type ReactNode } from 'react'
import { AnimatePresence, motion, type MotionStyle } from 'motion/react'
import type { ArtId, Wall as WallType } from '@app/shared'
import { usePicture } from '../lib/pictures.ts'
import { SIZES, wallDrawing } from '../lib/walls.ts'

/** How much of a drawing shows, from faint to clear. A picture is stronger by nature, so less of it does. */
const DRAWN = [0.4, 0.7, 1], TAKEN = [0.22, 0.42, 0.68]
/** One of the drawings, in the colours of whatever stands around it. */
export const Art = memo(function Art({ art, size = 'wide' }: { art: ArtId; size?: keyof typeof SIZES }): ReactNode {
  const id = `w${useId().replace(/[^a-z0-9]/gi, '')}`, [w, h] = SIZES[size]
  return <svg className="art" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true" dangerouslySetInnerHTML={{ __html: wallDrawing(art, size, id) }} />
})
/** What stands behind the messages of a chat. Nothing at all when there is no background. */
export function Wall({ wall }: { wall: WallType }): ReactNode {
  const picture = usePicture(wall.art === 'picture' ? wall.picture : undefined)
  const taken = wall.art === 'picture', key = taken ? picture && wall.picture : wall.art
  // Another one comes softly over the one before. What stands there from the start simply stands there.
  return (
    <AnimatePresence initial={false}>{key && key !== 'none' && <motion.div key={key} initial={{ opacity: 0 }} animate={{ opacity: (taken ? TAKEN : DRAWN)[wall.clear - 1]! }} exit={{ opacity: 0 }} transition={{ duration: 0.45 }} className={`wall ${taken && wall.soft ? 'soft' : ''} ${wall.moves ? 'moves' : ''}`} aria-hidden="true" {...(taken ? { style: { '--picture': `url("${picture}")` } as MotionStyle } : {})}>
      {taken ? <i /> : <Art art={wall.art} size={innerWidth < innerHeight ? 'tall' : 'wide'} />}
    </motion.div>}</AnimatePresence>
  )
}
