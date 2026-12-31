import type { ReactNode } from 'react'
import type { ChatFile } from '@app/shared'

/** A message that hasn't reached the model yet. */
export function Later({ text, files, note, onSend, onDrop }: { text: string; files?: Pick<ChatFile, 'name'>[]; note: string; onSend?: () => void; onDrop?: () => void }): ReactNode {
  return <div className="later"><div className="mine">{[text, ...(files ?? []).map((f) => f.name)].filter(Boolean).join('\n')}</div><p><span>{note}</span>{onSend && <button type="button" onClick={onSend}>Send now</button>}{onDrop && <button type="button" onClick={onDrop}>Remove</button>}</p></div>
}
