import type { ReactNode } from 'react'
import { VOICE_LANGUAGES, type Session } from '@app/shared'
import { closeTranslation, translate, useTranslated } from '../lib/translate.ts'
import { Icon, IconButton } from './Icons.tsx'
import { Markdown } from './Markdown.tsx'
import { Ring } from './Ring.tsx'
import { Copy } from './Under.tsx'
import './translated.css'

const ALL = Object.entries(VOICE_LANGUAGES).sort((a, b) => a[1].localeCompare(b[1]))
/** The same answer in another language, right below it. Nothing until somebody asks for it. */
export function Translation({ session, id }: { session: Session; id: string }): ReactNode {
  const t = useTranslated((s) => s.all[id])
  if (!t) return null
  const text = t.texts.join('\n\n')
  return (
    <section className="translated" aria-label="Translation" aria-busy={t.busy}>
      <div className="translated-head">
        <span className="translated-to"><select aria-label="Language of the translation" autoFocus={!t.to} value={t.to ?? ''} onChange={(e) => void translate(session.id, id, e.target.value)}><option value="" disabled>Into which language?</option>{ALL.map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select><Icon name="down" /></span>
        {t.busy ? <Ring size={18} /> : text && <Copy text={text} />}
        <IconButton icon="close" look="small" tip="Close the translation" tipAt="above" onClick={() => closeTranslation(id)} />
      </div>
      {text && <Markdown text={text} />}
      {!t.busy && t.to && (t.of === null || t.texts.length < t.of) && <button type="button" className="link" onClick={() => void translate(session.id, id, t.to, t.texts)}>{text ? 'Go on with it' : 'Try again'}</button>}
    </section>
  )
}
