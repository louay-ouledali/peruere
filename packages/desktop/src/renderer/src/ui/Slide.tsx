import type { CSSProperties, ReactNode } from 'react'
import './slide.css'

/** The slider of the app: its name, what is set in words, and a line with the star of the logo on it. */
export function Slide({ name, value, min, max, step, say, tip, onChange }: { name: string; value: number; min: number; max: number; step: number; say: string; /** What it does, while the mouse is on it. */ tip?: string; onChange: (n: number) => void }): ReactNode {
  // The star is as wide as its thumb, so the line ends in the middle of it.
  const at = max > min ? (value - min) / (max - min) : 0
  return <label className="slide" title={tip}><span>{name}<em>{say}</em></span><input type="range" min={min} max={max} step={step} value={value} aria-valuetext={say} style={{ '--at': `calc(${at * 100}% + ${((0.5 - at) * 18).toFixed(1)}px)` } as CSSProperties} onChange={(e) => onChange(Number(e.target.value))} /></label>
}
/** How much of the chat a model keeps in mind, from the least to the most that goes with this effort. */
export function Memory({ sizes, value, words, onPick }: { sizes: { contextTokens: number; reason?: string | null; state: string }[]; value: number; words: (tokens: number) => string; onPick: (tokens: number) => void }): ReactNode {
  const open = sizes.filter((c) => c.state === 'open' || c.contextTokens === value), at = open.findIndex((c) => c.contextTokens === value)
  return open.length < 2 || at < 0 ? null : <Slide name="Keeps in mind" value={at} min={0} max={open.length - 1} step={1} say={words(value)} tip="How much it reads at once. More takes more memory of this computer." onChange={(n) => onPick(open[n]!.contextTokens)} />
}
