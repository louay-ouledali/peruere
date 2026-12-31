import type { ReactNode } from 'react'
import { fillBlanks, blanksIn, PROMPT_LIMITS, type ScheduleInput } from '@app/shared'
import { usePrompts } from './Suggest.tsx'
import './begins.css'

type Part = Pick<ScheduleInput, 'title' | 'task' | 'prompt'>
/** The task of a schedule out of a prompt. Without one it is only a quiet choice below the field for the task. With one it stands in place of that field: its name, and its blanks to fill in once. */
export function PromptTask({ value, title, kind, onChange }: { value: ScheduleInput['prompt']; title: string; kind: ScheduleInput['kind']; onChange: (change: Partial<Part>) => void }): ReactNode {
  const all = usePrompts().filter((p) => p.from !== 'project' && (!p.work || kind === 'work' || p.id === value?.id)), one = value ? all.find((p) => p.id === value.id) : undefined
  const choose = (id: string): void => { const p = all.find((x) => x.id === id); if (p) onChange({ prompt: { id, fills: {} }, task: p.text, ...(title.trim() ? {} : { title: p.name }) }) }
  const names = one ? [...new Set(blanksIn(one.text).map((b) => b.name))] : []
  if (!value) return all.length ? <select className="field prompt-pick" aria-label="Use a prompt" value="" onChange={(e) => choose(e.target.value)}><option value="" disabled>Or use a prompt</option>{all.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select> : null
  return (
    <div className="prompt-task">
      <p>{one ? <><b>{one.name}</b> When you change this prompt, the bot follows.</> : 'The prompt is gone. Its last words are still used.'}</p>
      {one && names.map((name) => <label key={name}>{name}<textarea className="field" rows={2} maxLength={PROMPT_LIMITS.text} value={value.fills[name] ?? ''} onChange={(e) => { const fills = { ...value.fills, [name]: e.target.value }; onChange({ prompt: { id: value.id, fills }, task: fillBlanks(one.text, fills) }) }} /></label>)}
      <button type="button" className="link" onClick={() => onChange({ prompt: null })}>Write it yourself</button>
    </div>
  )
}
