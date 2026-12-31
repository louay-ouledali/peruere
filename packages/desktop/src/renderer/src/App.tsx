import type { ReactNode } from 'react'
import { AnimatePresence, motion, MotionConfig } from 'motion/react'
import { BRAND } from '@app/shared'
import { useParts } from './lib/store.ts'
import { Logo } from './ui/Logo.tsx'
import { Whisper } from './ui/Tell.tsx'
import { Setup } from './setup/Setup.tsx'
import { Shell } from './screens/Shell.tsx'
import { useAsks, WhoPage } from './screens/Who.tsx'

export function App(): ReactNode {
  const { ready, problem, settings } = useParts('ready', 'problem', 'settings'), [asks, chosen] = useAsks()
  return (
    <MotionConfig reducedMotion="user">
      <div className="titlebar" aria-hidden="true" />
      <AnimatePresence mode="wait">
        {!ready || !settings ? (
          <motion.div key="wait" className="center" exit={{ opacity: 0, transition: { duration: 0.12 } }}>
            <Logo size={220} loading={!problem} />
            <h1>{BRAND.name}</h1>
            <p>{problem ?? 'Starting the background service'}</p>
          </motion.div>
        ) : settings.level === null ? <Setup key="first" /> : asks ? <WhoPage key="who" onDone={chosen} /> : <Shell key="shell" />}
      </AnimatePresence>
      <Whisper />
    </MotionConfig>
  )
}
