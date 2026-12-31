import { useMemo, type CSSProperties, type ReactNode } from 'react'
import { colours, isWorn, type ArtId, type OwnLook, type Theme, THEMES } from '@app/shared'
import { usePicture } from '../lib/pictures.ts'
import { attempt, saveSettings, useApp } from '../lib/store.ts'
import { Art } from './Wall.tsx'

type Ready = (typeof THEMES)[number]
export const wears = (theme: Theme, t: Ready): boolean => t.accent === theme.accent && t.ground === theme.ground && t.art === theme.wall.art

/** The app in small, in the colours of a theme: the chats at the left, a question, an answer, the box to write in. */
function Small({ theme, art, picture }: { theme: Pick<Theme, 'accent' | 'ground'>; art: ArtId; picture?: string }): ReactNode {
  const all = useMemo(() => colours({ ...theme, day: null, words: 'usual' }) as CSSProperties, [theme.accent, theme.ground]), taken = usePicture(art === 'picture' ? picture : undefined)
  return <span className="small-window" style={all} aria-hidden="true"><i className="sw-list"><i /><i /><i /></i><i className="sw-talk">{art === 'picture' ? taken && <img className="art" src={taken} alt="" /> : art !== 'none' && <Art art={art} size="small" />}<i className="sw-ask" /><i className="sw-say" /><i className="sw-say" /><i className="sw-box"><i /></i></i></span>
}
/** Themes to choose from, the user's own ones first. One is worn as soon as it is chosen. */
export function Themes({ list, own = [] }: { list: readonly Ready[]; own?: readonly OwnLook[] }): ReactNode {
  const theme = useApp((s) => s.settings?.theme)
  if (!theme) return null
  const wear = (t: Ready): void => void attempt(() => saveSettings({ theme: { ...theme, accent: t.accent, ground: t.ground, day: null, wall: { art: t.art, clear: theme.wall.clear, ...(theme.wall.moves ? { moves: true } : {}), ...(theme.wall.calm ? { calm: true } : {}) } } }))
  const mine = own.find((l) => isWorn(theme, l)), take = ({ name: _, ...look }: OwnLook): void => void attempt(() => saveSettings({ theme: { ...theme, ...look } }))
  return <div className="small-windows" role="radiogroup" aria-label="Theme">{own.map((l) => <button key={`own ${l.name}`} type="button" role="radio" aria-checked={l === mine} onClick={() => take(l)}><Small theme={l} art={l.wall.art} picture={l.wall.picture} />{l.name}</button>)}{list.map((t) => <button key={t.name} type="button" role="radio" aria-checked={!mine && wears(theme, t)} onClick={() => wear(t)}><Small theme={t} art={t.art} />{t.name}</button>)}</div>
}
