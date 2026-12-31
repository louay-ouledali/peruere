import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { copyText } from '../lib/copy.ts'
import { canCopyPictures, copyPicture } from '../lib/snap.ts'
import { lay, LINE_HEIGHT, readDrawing, type Drawing as Is, type Sheet, type Words } from '../lib/drawing.ts'
import { attempt } from '../lib/store.ts'
import { Safe } from './Safe.tsx'

/** The text is still being written. A drawing that grows with each word would jump all the time. */
export const Unfinished = createContext(false)
let pen: CanvasRenderingContext2D | null = null
const FONT = '13.5px "Inter Variable", "Segoe UI", sans-serif'
function measure(line: string): number { pen ??= document.createElement('canvas').getContext('2d'); if (!pen) return line.length * 7; pen.font = FONT; return pen.measureText(line).width }

const Text = ({ b, inset }: { b: Words; /** From the left edge. Missing: in the middle. */ inset?: number }): ReactNode => { const at = inset === undefined ? 'middle' : 'start'; return <text textAnchor={at}>{b.lines.map((l, i) => <tspan key={i} x={at === 'middle' ? b.x + b.w / 2 : b.x + inset!} y={(at === 'middle' ? b.y + b.h / 2 - ((b.lines.length - 1) * LINE_HEIGHT) / 2 : b.y + 17) + i * LINE_HEIGHT} dominantBaseline={at === 'middle' ? 'central' : undefined}>{l}</tspan>)}</text> }
function Shape({ b }: { b: Sheet['boxes'][number] }): ReactNode {
  const { x, y, w, h, shape } = b
  if (shape === 'question') return <path className="sketch-box" d={`M${x + w / 2} ${y}L${x + w} ${y + h / 2}L${x + w / 2} ${y + h}L${x} ${y + h / 2}Z`} strokeLinejoin="round" />
  if (shape === 'circle') return <ellipse className="sketch-box" cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} />
  if (shape === 'begin') return <circle className="sketch-point" cx={x + w / 2} cy={y + h / 2} r={6} />
  if (shape === 'end') return <><circle className="sketch-ring" cx={x + w / 2} cy={y + h / 2} r={7} /><circle className="sketch-point" cx={x + w / 2} cy={y + h / 2} r={3.5} /></>
  if (shape === 'store') return <><path className="sketch-box" d={`M${x} ${y + 6}a${w / 2} 6 0 0 1 ${w} 0v${h - 12}a${w / 2} 6 0 0 1 ${-w} 0z`} /><path className="sketch-line" d={`M${x} ${y + 6}a${w / 2} 6 0 0 0 ${w} 0`} /></>
  return <rect className="sketch-box" x={x} y={y} width={w} height={h} rx={shape === 'pill' ? h / 2 : shape === 'round' ? 12 : 6} />
}
function Sheets({ is, name }: { is: Is; name: string }): ReactNode {
  const box = useRef<HTMLDivElement>(null), [room, setRoom] = useState(640)
  useLayoutEffect(() => { const sizes = new ResizeObserver(([e]) => setRoom(Math.round(e!.contentRect.width / 40) * 40)); sizes.observe(box.current!); return () => sizes.disconnect() }, [])
  const s = useMemo(() => lay(is, measure, room), [is, room])
  return (
    <div className="sketch-sheet" ref={box}>
      <svg role="img" aria-label={name} width={Math.ceil(s.w)} height={Math.ceil(s.h)} viewBox={`0 0 ${Math.ceil(s.w)} ${Math.ceil(s.h)}`} style={{ minWidth: Math.min(s.w, Math.max(room, s.w * 0.72)) }}>
        {s.plates.map((p, i) => <g key={i} className="sketch-plate"><rect x={p.x} y={p.y} width={p.w} height={p.h} rx={10} /><Text b={p} inset={p.inset} /></g>)}
        {s.rails.map((r, i) => <line key={i} className="sketch-rail" {...r} />)}
        {s.paths.map((p, i) => <g key={i}><path className={`sketch-line ${p.look}`} d={p.d} />{p.heads.map((h, k) => <path key={k} className="sketch-head" d="M0 0L-8 -4.2L-6 0L-8 4.2Z" transform={`translate(${h.x} ${h.y}) rotate(${h.turn})`} />)}</g>)}
        {s.boxes.map((b, i) => <g key={i}><Shape b={b} />{b.lines.length > 0 && <Text b={b} />}</g>)}
        <g className="sketch-labels">{s.labels.map((l, i) => <Text key={i} b={l} />)}</g>
      </svg>
    </div>
  )
}

/** A drawing the model wrote as text. `children`: the text itself, for when it can't be drawn or somebody wants to read it. */
export function Drawing({ text, children }: { text: string; children: ReactNode }): ReactNode {
  const unfinished = useContext(Unfinished), is = useMemo(() => (unfinished ? null : readDrawing(text)), [text, unfinished]), [plain, setPlain] = useState(false), [copied, setCopied] = useState(false), box = useRef<HTMLDivElement>(null)
  if (!is) return children
  const name = is.kind === 'talk' ? `Who says what: ${is.people.map((p) => p.name).join(', ')}` : `Drawing: ${is.nodes.map((n) => n.text).filter(Boolean).slice(0, 12).join(', ')}`
  return (
    <div className="sketch" ref={box}>
      {plain ? children : <Safe of={is} instead={children}><Sheets is={is} name={name} /></Safe>}
      <div className="sketch-foot"><button type="button" onClick={() => { setPlain(!plain); setCopied(false) }}>{plain ? 'Show the drawing' : 'Show the text'}</button>{(plain || canCopyPictures()) && <button type="button" onClick={() => void attempt(async () => { await (plain ? copyText(text) : copyPicture(box.current!.querySelector('svg')!)); setCopied(true); setTimeout(() => setCopied(false), 1_500) })}>{copied ? 'Copied' : plain ? 'Copy the text' : 'Copy the picture'}</button>}</div>
    </div>
  )
}
