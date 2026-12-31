import { memo, useRef, useState, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { arriving } from '../lib/arrive.ts'
import { blocks } from '../lib/blocks.ts'
import { copyText } from '../lib/copy.ts'
import { isFormula, withFormulas } from '../lib/formula.ts'
import { pulled, put, tableOf, type Is } from '../lib/shelf.ts'
import { atDesk, hasSide, openFile, openSide } from '../lib/side.ts'
import { attempt, useApp } from '../lib/store.ts'
import { citeNumbers } from '../lib/web.ts'
import { useWhere } from '../lib/where.ts'
import { Drawing, Unfinished } from './Drawing.tsx'
import { Formula } from './Formula.tsx'
import { titleOf } from '../lib/paint.ts'
import { Painted } from './Painted.tsx'
import { Safe } from './Safe.tsx'
import { Cite } from './Web.tsx'

function Code({ children }: { children?: ReactNode }): ReactNode {
  const [copied, setCopied] = useState(false)
  const node = children as { props?: { className?: string; children?: ReactNode } } | undefined
  const text = String(node?.props?.children ?? '')
  const language = /language-([\w+#-]+)/.exec(node?.props?.className ?? '')?.[1]
  if (language === 'math') return <Formula tex={text} large />
  const block = (
    <div className="code">
      <div className="code-top"><span>{language ? titleOf(language) : 'Text'}</span><Beside is={() => ({ kind: 'text', text: `\`\`\`${language ?? ''}\n${text.replace(/\n$/, '')}\n\`\`\`` })} /><button type="button" onClick={() => { void attempt(async () => { await copyText(text.replace(/\n$/, '')); setCopied(true); setTimeout(() => setCopied(false), 1_500) }) }}>{copied ? 'Copied' : 'Copy'}</button></div>
      <pre>{language ? <code><Painted text={text.replace(/\n$/, '')} of={language} /></code> : children}</pre>
    </div>
  )
  return language === 'mermaid' ? <Drawing text={text}>{block}</Drawing> : block
}
/** Keeps a table or some code in view beside the chat: with a click, or by pulling the word there. */
function Beside({ is }: { is: () => Is }): ReactNode {
  if (!hasSide() || !atDesk()) return null
  return <button type="button" title="Keeps it in view beside the chat. It can be pulled there too" draggable onDragStart={(e) => pulled(is()).onDragStart(e)} onClick={() => { if (put(useApp.getState().open, is())) openSide(null) }}>Beside</button>
}
/** A table, with a quiet word above it that copies it so that a spreadsheet takes it cell by cell. */
function Table({ children }: { children?: ReactNode }): ReactNode {
  const box = useRef<HTMLTableElement>(null), [copied, setCopied] = useState(false)
  const copy = (): void => { void attempt(async () => { await copyText([...box.current!.rows].map((r) => [...r.cells].map((c) => c.innerText.replace(/\s+/g, ' ').trim()).join('\t')).join('\n')); setCopied(true); setTimeout(() => setCopied(false), 1_400) }) }
  return <div className="table"><div className="table-acts"><Beside is={() => ({ kind: 'text', text: tableOf([...box.current!.rows].map((r) => [...r.cells].map((c) => c.innerText))) })} /><button type="button" title="Copies it for a spreadsheet" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button></div><table ref={box}>{children}</table></div>
}
/** A name in the text. When it is a file of the project, a click opens it at that line beside the chat. */
function Name({ text }: { text: string }): ReactNode {
  const is = useWhere(text)
  return is ? <button type="button" className="to-file" title={is.path} onClick={() => openFile(is.sessionId, { path: is.path, from: is.from, to: is.to })}><code>{text}</code></button> : <code>{text}</code>
}
const PLUGINS = [remarkGfm, citeNumbers]
export const PARTS: Components = { pre: Code, input: ({ checked }) => <input type="checkbox" checked={!!checked} readOnly disabled aria-label={checked ? 'Done' : 'Open'} />, table: ({ children }) => <Table>{children}</Table>, code: ({ className, children }) => { const f = typeof children === 'string' && !className ? isFormula(children) : null; return f ? <Formula {...f} /> : typeof children === 'string' && !className ? <Name text={children} /> : <code className={className}>{children}</code> }, a: ({ href, children }) => href?.startsWith('#cite-') ? <Cite n={Number(href.slice(6))} /> : <a href={href} target="_blank" rel="noreferrer">{children}</a>, img: ({ src, alt }) => <a href={typeof src === 'string' ? src : undefined} target="_blank" rel="noreferrer">{alt || 'Picture'}</a> }
const NONE: [] = []
const Block = memo(function Block({ text, grows }: { text: string; grows: boolean }): ReactNode { const born = useRef<number[]>([]); return <ReactMarkdown remarkPlugins={PLUGINS} rehypePlugins={grows ? [arriving(born.current)] : NONE} components={PARTS}>{text}</ReactMarkdown> })

/** Model text is untrusted: no raw HTML, and pictures from the web are shown as links, so an answer can't call out by itself. */
export const Markdown = memo(function Markdown({ text, grows = false }: { text: string; /** It is being written right now. */ grows?: boolean }): ReactNode {
  return <div className="prose">{blocks(withFormulas(text)).map((b, i, all) => <Unfinished key={i} value={i === all.length - 1 && /^ {0,3}(```+|~~~+) *mermaid[^\n]*\n(?![^]*^ {0,3}\1)/m.test(b)}><Safe of={b} instead={<p className="as-written">{b}</p>}><Block text={b} grows={grows && i === all.length - 1} /></Safe></Unfinished>)}</div>
})
