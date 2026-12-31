import type { ReactNode } from 'react'
import { FIRST_BOT, type Bot } from '@app/shared'
import { Face } from './Face.tsx'
import { Logo } from './Logo.tsx'
import './bots.css'

/** Whom one talks to, at a glance: the logo for the one of the app, a picture of their own for all others. */
export const BotFace = ({ of, size = 40 }: { of: Pick<Bot, 'id'>; size?: number }): ReactNode => <span className="bot-face" style={{ width: size, height: size }} aria-hidden="true">{of.id === FIRST_BOT ? <Logo size={Math.round(size * 0.88)} /> : <Face of={of.id} size={size} />}</span>
