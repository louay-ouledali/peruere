import { createElement, memo, type ReactNode } from 'react'
import { formula, type Node } from '../lib/formula.ts'

const drawn = (x: Node | string, i: number): ReactNode => {
  if (typeof x === 'string') return x
  const { class: className, ...how } = x.how ?? {}
  return createElement(x.is, { key: i, ...Object.fromEntries(Object.entries(how).filter(([k]) => !k.startsWith('data-'))), ...(className ? { className } : {}) }, ...x.in.map(drawn))
}
/** A formula of an answer. The browser of the app draws it, and a screen reader reads it. `large`: on a line of its own. */
export const Formula = memo(function Formula({ tex, large }: { tex: string; large: boolean }): ReactNode {
  return createElement('math', { className: large ? 'formula' : undefined, display: large ? 'block' : 'inline', title: tex }, createElement('mrow', null, ...formula(tex).map(drawn)))
})
