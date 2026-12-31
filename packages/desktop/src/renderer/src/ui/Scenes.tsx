import type { ReactNode } from 'react'
import type { Level } from '@app/shared'

/** Small drawings of what a choice does. One hand drew them all: words are bars, what matters is filled, and only the chosen one takes the colour of the theme (shown.css). */
const Scene = ({ children, box = '0 0 200 104' }: { children: ReactNode; box?: string }): ReactNode => <svg className="scene" viewBox={box} aria-hidden="true">{children}</svg>
const Words = ({ x, y, w, k = 'w' }: { x: number; y: number; w: number; k?: string }): ReactNode => <rect x={x} y={y} width={w} height="5" rx="2.5" className={k} />

/** An answer with nothing else, with what was done, or with every step and switch. */
export function Shows({ level }: { level: Level }): ReactNode {
  const steps = level === 'vibe' ? [] : level === 'between' ? [74] : [62, 84, 48], from = level === 'vibe' ? 46 : level === 'between' ? 56 : 74, lines = level === 'advanced' ? [118, 88] : [130, 150, 92]
  return (
    <Scene>
      <rect x="120" y="14" width="62" height="15" rx="7.5" className="q" />
      {steps.map((w, i) => <g key={w}><circle cx="21" cy={42 + i * 11} r="3" className="a" /><Words x={30} y={39.5 + i * 11} w={w} k="q" /></g>)}
      {lines.map((w, i) => <Words key={w} x={18} y={from + i * 12} w={level === 'advanced' ? w * 0.8 : w} />)}
      {level === 'advanced' && [42, 58, 74].map((y, i) => <g key={y}><rect x="156" y={y - 4} width="26" height="11" rx="5.5" className="q" /><circle cx={i === 1 ? 162 : 176} cy={y + 1.5} r="3.6" className={i === 1 ? 'w' : 'a'} /></g>)}
    </Scene>
  )
}
/** How much of an hour. 0 is no end at all. */
export function Hour({ minutes }: { minutes: number }): ReactNode {
  const r = 21, all = 2 * Math.PI * r, part = Math.min(1, minutes / 60)
  return (
    <Scene box="0 0 100 72">
      <circle cx="50" cy="36" r={r} className="line faint" />
      {minutes ? <><circle cx="50" cy="36" r={r} className="line lit" strokeDasharray={`${all * part} ${all}`} transform="rotate(-90 50 36)" /><path d={`M50 36V22.5M50 36l${(9 * Math.sin(part * 2 * Math.PI)).toFixed(1)} ${(-9 * Math.cos(part * 2 * Math.PI)).toFixed(1)}`} className="line thin" /></> : <path d="M50 36c-3-4.6-5.4-6.6-8.4-6.6a6.6 6.6 0 0 0 0 13.2c3 0 5.4-2 8.4-6.6s5.4-6.6 8.4-6.6a6.6 6.6 0 0 1 0 13.2c-3 0-5.4-2-8.4-6.6z" className="line lit thin" />}
    </Scene>
  )
}
const HIGH = [10, 24, 38, 20, 44, 30, 16, 40, 26, 46, 18, 34, 22, 42, 14, 36, 28, 12]
const bars = (from: number, n: number, step: number, k: string, shift = 0): ReactNode => Array.from({ length: n }, (_, i) => { const h = HIGH[(i + shift) % HIGH.length]!; return <rect key={`${k}${i}`} x={from + i * step} y={36 - h / 2} width="3.6" height={h} rx="1.8" className={k} /> })
/** A voice: the quicker it speaks, the closer the waves. */
export const Speaks = ({ step }: { step: number }): ReactNode => { const n = Math.floor(140 / step); return <Scene box="0 0 200 72">{bars(100 - ((n - 1) * step) / 2 - 1.8, n, step, 'a')}</Scene> }
/** Somebody speaks, it is quiet for a while, then the answer comes. */
export const Waits = ({ gap }: { gap: number }): ReactNode => { const step = 7, side = 6 * step, from = 100 - (side * 2 + gap) / 2; return <Scene box="0 0 200 72">{bars(from, 6, step, 'q', 1)}<path d={`M${from + side + 3} 36h${gap - 9}`} className="line faint dots" />{bars(from + side + gap, 6, step, 'a', 6)}</Scene> }
/** A laptop with its screen on or off, at the plug or not. */
export const Laptop = ({ on, plug }: { on: boolean; plug?: boolean }): ReactNode => (
  <Scene>
    <rect x="62" y="20" width="76" height="48" rx="5" className={`line ${on ? '' : 'faint'}`} />
    {on && <><rect x="67" y="25" width="66" height="38" rx="2.5" className="a dim" /><Words x={75} y={34} w={36} /><Words x={75} y={44} w={48} /><Words x={75} y={54} w={26} /></>}
    <path d="M52 76h96" className={`line ${on ? '' : 'faint'}`} />
    {plug && <><path d="M148 76h14a8 8 0 0 0 8-8V56" className="line thin" /><path d="M164 46h12v5a6 6 0 0 1-12 0zM167.5 46v-6M172.5 46v-6" className="line thin" /></>}
  </Scene>
)
/** A line of a talk becomes a note: by itself, after a yes, or not at all. */
export const Notes = ({ how }: { how: 'self' | 'ask' | 'off' }): ReactNode => (
  <Scene>
    <rect x="20" y="34" width="66" height="36" rx="12" className="q" /><Words x={32} y={45} w={42} /><Words x={32} y={55} w={26} />
    {how !== 'off' && <path d={how === 'self' ? 'M96 52h20' : 'M96 52h4M112 52h4'} className="line faint" />}
    {how === 'ask' && <text x="106" y="57.5" textAnchor="middle" className="ink">?</text>}
    <path d="M126 22h42a5 5 0 0 1 5 5v50a5 5 0 0 1-5 5h-42a5 5 0 0 1-5-5V27a5 5 0 0 1 5-5z" className={`line thin ${how === 'off' ? 'faint' : ''}`} />
    {how !== 'off' && <><Words x={131} y={34} w={32} k="q" /><Words x={131} y={45} w={24} k="q" /><rect x="131" y="56" width="30" height="5" rx="2.5" className={how === 'self' ? 'a' : 'line thin lit dashed'} /></>}
  </Scene>
)
/** The way between the computer and a phone: shut, open, or with somebody on it. */
export const Reach = ({ open, here }: { open: boolean; here: boolean }): ReactNode => (
  <Scene box="0 0 420 120">
    <rect x="62" y="20" width="108" height="66" rx="6" className={`line ${open ? '' : 'faint'}`} /><path d="M48 96h136" className={`line ${open ? '' : 'faint'}`} />
    {open && <><Words x={76} y={36} w={48} /><Words x={76} y={48} w={72} /><Words x={76} y={60} w={34} /></>}
    <path d="M200 58h110" className={`line dots ${here ? 'lit' : 'faint'}`} />
    <rect x="236" y="38" width="38" height="40" rx="12" className="on-way" /><rect x="245" y="55" width="20" height="15" rx="4" className={open ? 'a' : 'q'} /><path d={open ? 'M249 55v-4a6 6 0 0 1 12 0v4' : 'M249 55v-4a6 6 0 0 1 12 0v1'} className={`line thin ${open ? 'lit' : 'faint'}`} />
    <rect x="326" y="16" width="46" height="84" rx="9" className={`line ${here ? '' : 'faint'}`} />{here && <><Words x={336} y={34} w={26} /><Words x={336} y={46} w={20} /><Words x={336} y={58} w={24} /></>}
  </Scene>
)
