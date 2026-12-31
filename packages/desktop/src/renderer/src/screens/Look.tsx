import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ACCENTS, accentOf, ARTS, colours, GROUNDS, isWorn, LETTERS, LOOK_LIMITS, lookOf, mixTheme, nameFor, THEMES, WORDS, worldOf, type AccentId, type ArtId, type GroundId, type Letters, type Theme, type Wall, type WallPicture, type Words } from '@app/shared'
import { client } from '../lib/client.ts'
import { isDay, wear } from '../lib/look.ts'
import { addPicture, coloursOf, usePicture } from '../lib/pictures.ts'
import { attempt, notify, saveSettings, useApp, useParts } from '../lib/store.ts'
import { Button, Choice, Page, Row, Switch } from '../ui/basics.tsx'
import { Themes, wears } from '../ui/Themes.tsx'
import { Art } from '../ui/Wall.tsx'

const keysOf = <T extends object>(all: T): (keyof T)[] => Object.keys(all) as (keyof T)[]
const SIZE: Record<Words, string> = { small: 'Small', usual: 'Usual', large: 'Large', largest: 'Largest' }
/** How many ready themes and backgrounds stand there before somebody asks for all. */
const FEW = 8, SOME = 10

function Taken({ picture }: { picture: WallPicture }): ReactNode { const src = usePicture(picture.id); return <span className="small-art">{src && <img src={src} alt="" />}</span> }

/** Colours, the ground, what stands behind the chats, and how large the words are. Everything changes at once, so there is nothing to confirm. */
export function LookPage(): ReactNode {
  const { settings, sessions, open } = useParts('settings', 'sessions', 'open'), /* A chat that isn't kept has no look of its own, because that would be written down. */ session = sessions.find((s) => s.id === open && !s.unkept)
  const [all, setAll] = useState(false), [arts, setArts] = useState(false), [one, setOne] = useState(false), [own, setOwn] = useState<WallPicture[]>([]), [busy, setBusy] = useState(false), [light, setLight] = useState<'all' | 'dark' | 'light'>('all')
  const [name, setName] = useState<string | null>(null), file = useRef<HTMLInputElement>(null), later = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => { void client.ask('wall.list').then(setOwn, () => {}) }, [])
  useEffect(() => () => clearTimeout(later.current), [])
  if (!settings) return null
  const theme = settings.theme, only = one && !!session, wall: Wall = only ? session.wall ?? theme.wall : theme.wall
  const put = (change: Partial<Theme>): void => void attempt(() => saveSettings({ theme: { ...theme, ...change } }))
  const setWall = (w: Wall): void => (only ? void attempt(() => client.ask('sessions.update', { id: session.id, wall: w })) : put({ wall: w }))
  const setArt = (art: ArtId): void => setWall({ art, clear: wall.clear, ...(wall.moves ? { moves: true } : {}), ...(wall.calm ? { calm: true } : {}) })
  /** The own colour is worn while it is being chosen, and kept when the hand rests. */
  const mix = (accent: `#${string}`): void => { const next = { ...theme, accent }; wear(next); clearTimeout(later.current); later.current = setTimeout(() => put({ accent }), 350) }
  const add = (f: File | undefined): void => { if (!f) return; setBusy(true); void attempt(async () => { const p = await addPicture(f); setOwn(await client.ask('wall.list')); setWall({ art: 'picture', clear: wall.clear, picture: p.id }) }).finally(() => setBusy(false)) }
  const remove = (id: string): void => void attempt(async () => { setOwn(await client.ask('wall.remove', { id })); if (session?.wall?.picture === id) await client.ask('sessions.update', { id: session.id, wall: null }); if (theme.wall.picture === id) put({ wall: { art: 'none', clear: theme.wall.clear } }) })
  const at = THEMES.findIndex((t) => wears(theme, t)), shown = all || at >= FEW ? THEMES : THEMES.slice(0, FEW), drawn = keysOf(ARTS).filter((a): a is Exclude<ArtId, 'picture'> => a !== 'picture'), some = arts || drawn.findIndex((a) => a === wall.art) >= SOME ? drawn : drawn.slice(0, SOME)
  const looks = settings.looks, mine = looks.find((l) => isWorn(theme, l)), ready = at >= 0 && theme.wall.clear === 2 && !theme.day && !theme.everywhere && !theme.wall.moves, called = name?.trim() ?? '', same = looks.some((l) => l.name === called), full = looks.length >= LOOK_LIMITS.most && !same
  const keep = (): void => { if (!called || full) return; setName(null); void attempt(() => saveSettings({ looks: [lookOf(called, theme), ...looks.filter((l) => l.name !== called)] })) }
  const forget = (): void => void attempt(async () => {
    const gone = mine!
    await saveSettings({ looks: looks.filter((l) => l !== gone) })
    notify(`“${gone.name}” is no longer kept.`, { name: 'Put it back', run: () => void attempt(() => saveSettings({ looks: [gone, ...useApp.getState().settings!.looks.filter((l) => l.name !== gone.name)].slice(0, LOOK_LIMITS.most) })) })
  })
  /** The shade of a colour as the logo wears it on the ground in use. */
  const worn = (accent: Theme['accent']): CSSProperties => ({ '--it': colours({ ...theme, accent }, isDay())['--flame'] } as CSSProperties)
  const fits = (g: GroundId): boolean => light === 'all' || GROUNDS[g].light === (light === 'light')
  return (
    <Page lead="The colour goes through the whole app, the logo and its ring too.">
      <Row title="Theme" text="Ready ones. You can change each part of them below." below={<>
        <Themes own={looks.filter((l) => fits(l.ground))} list={light === 'all' ? shown : THEMES.filter((t) => fits(t.ground))} />
        <div className="under-list">{light === 'all' && shown.length < THEMES.length && <Button small look="quiet" onClick={() => setAll(true)}>Show all {THEMES.length}</Button>}<Button small look="quiet" title="A colour, a ground and a background that nobody put together yet" onClick={() => put(mixTheme())}>Mix a new one</Button>
          {mine ? <Button small look="quiet" onClick={forget}>Forget “{mine.name}”</Button> : !ready && name === null && <Button small look="quiet" title="It then stands first in this list" onClick={() => setName(nameFor(theme, looks.map((l) => l.name)))}>Keep this look</Button>}
        </div>
        {name !== null && !mine && <form className="keep-look" onSubmit={(e) => { e.preventDefault(); keep() }}><input className="field" autoFocus aria-label="Name of this look" maxLength={LOOK_LIMITS.name} value={name} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setName(null) } }} /><Button type="submit" small disabled={!called || full} title={full ? `${LOOK_LIMITS.most} are kept already. Forget one first.` : undefined}>{same ? 'Replace it' : full ? 'No room' : 'Keep'}</Button><Button small look="quiet" onClick={() => setName(null)}>Cancel</Button></form>}
      </>}><Choice name="light" value={light} onChange={setLight} options={[{ value: 'all', label: 'All' }, { value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]} /></Row>
      <Row title="Colour" text="For what you chose, what runs and what needs you." below={<div className="swatches" role="radiogroup" aria-label="Colour">
        {keysOf(ACCENTS).map((a: AccentId) => <button key={a} type="button" role="radio" aria-checked={theme.accent === a} style={worn(a)} onClick={() => put({ accent: a })}><i />{ACCENTS[a].name}</button>)}
        <label className={theme.accent.startsWith('#') ? 'on' : ''} style={worn(theme.accent)}><i className="own" /><input type="color" aria-label="Your own colour" value={theme.accent.startsWith('#') ? theme.accent : accentOf(theme.accent).area} onChange={(e) => mix(e.target.value as `#${string}`)} />Your own</label>
      </div>} />
      <Row title="Ground" text="What everything stands on." below={<div className="swatches" role="radiogroup" aria-label="Ground">{keysOf(GROUNDS).map((g: GroundId) => <button key={g} type="button" role="radio" aria-checked={theme.ground === g} style={{ '--it': GROUNDS[g].ground } as CSSProperties} onClick={() => put({ ground: g })}><i />{GROUNDS[g].name}</button>)}</div>} />
      {!GROUNDS[theme.ground].light && <Row title="By day" text="While your computer is set to light, the ground can be a light one."><select className="field" aria-label="By day" value={theme.day ?? ''} onChange={(e) => put({ day: (e.target.value || null) as GroundId | null })}><option value="">The same</option>{keysOf(GROUNDS).filter((g) => GROUNDS[g].light).map((g) => <option key={g} value={g}>{GROUNDS[g].name}</option>)}</select></Row>}
      <Row title="Background of the chats" text={only ? `Only behind “${session.title}”.` : 'Behind every chat that has none of its own.'} below={<>
        <div className="small-arts" role="radiogroup" aria-label="Background of the chats">
          <button type="button" className="add-own" disabled={busy} onClick={() => file.current?.click()}><span className="small-art">{busy ? 'One moment' : 'Choose'}</span>Your picture</button>
          {own.map((p) => <button key={p.id} type="button" role="radio" aria-checked={wall.picture === p.id} onClick={() => setWall({ art: 'picture', clear: wall.clear, picture: p.id, ...(wall.soft ? { soft: true } : {}) })}><Taken picture={p} />Yours</button>)}
          {some.map((a) => <button key={a} type="button" role="radio" aria-checked={wall.art === a} onClick={() => setArt(a)}><span className="small-art">{a !== 'none' && <Art art={a} size="small" />}</span>{ARTS[a]}</button>)}
        </div>
        <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { add(e.target.files?.[0]); e.target.value = '' }} />
        {some.length < drawn.length && <Button small look="quiet" onClick={() => setArts(true)}>Show all {drawn.length}</Button>}
      </>}>
        {session && <Choice name="whose" value={only ? 'one' : 'all'} onChange={(v) => setOne(v === 'one')} options={[{ value: 'all', label: 'Every chat' }, { value: 'one', label: 'Only the open one' }]} />}
      </Row>
      {only && session.wall && <Row title="Like all the others" text="This chat then has no background of its own."><Button small onClick={() => void attempt(() => client.ask('sessions.update', { id: session.id, wall: null }))}>Take it back</Button></Row>}
      {wall.art !== 'none' && <Row title="How clearly it shows"><Choice name="clear" value={String(wall.clear)} onChange={(v) => setWall({ ...wall, clear: Number(v) as Wall['clear'] })} options={[{ value: '1', label: 'Faint' }, { value: '2', label: 'Medium' }, { value: '3', label: 'Clear' }]} /></Row>}
      {wall.art === 'picture' && <Row title="Out of focus" text="Words then stand out better."><Switch label="Out of focus" on={!!wall.soft} onChange={(soft) => { const { soft: _, ...rest } = wall; setWall(soft ? { ...rest, soft } : rest) }} /></Row>}
      {wall.art === 'picture' && wall.picture && <Row title="This picture" text="It is kept only on this computer."><Button small onClick={() => void attempt(async () => { const { accent, ground } = await coloursOf(wall.picture!); await saveSettings({ theme: { ...theme, accent, ground } }) })}>Take its colours</Button><Button small look="quiet" onClick={() => remove(wall.picture!)}>Remove</Button></Row>}
      {worldOf(wall.art) && <Row title="Sparks in the chat" text="The logo beside an answer, the words you send and pictures in the making are made of sparks." more="Without it only the background moves, and slowly. It rests while you use another window, and after three minutes in which you touch nothing."><Switch label="Sparks in the chat" on={!wall.calm} onChange={(on) => { const { calm: _, ...rest } = wall; setWall(on ? rest : { ...rest, calm: true }) }} /></Row>}
      {wall.art !== 'none' && !worldOf(wall.art) && <Row title="It moves" text="Very slowly, and only while you use the window."><Switch label="It moves" on={!!wall.moves} onChange={(moves) => { const { moves: _, ...rest } = wall; setWall(moves ? { ...rest, moves } : rest) }} /></Row>}
      {theme.wall.art !== 'none' && !worldOf(theme.wall.art) && <Row title="Behind the whole window" text="Behind the list and the settings too, not only behind your messages."><Switch label="Behind the whole window" on={theme.everywhere} onChange={(everywhere) => put({ everywhere })} /></Row>}
      <Row title="Size of the words" text="In your chats."><Choice name="words" value={theme.words} onChange={(words) => put({ words })} options={keysOf(WORDS).map((w) => ({ value: w, label: SIZE[w] }))} /></Row>
      <Row title="Letters" text="In your chats."><Choice name="letters" value={theme.letters} onChange={(letters) => put({ letters })} options={keysOf(LETTERS).map((l: Letters) => ({ value: l, label: LETTERS[l].name }))} /></Row>
      <Row title="New words fade in" text="While an answer is being written."><Switch label="New words fade in" on={theme.fades} onChange={(fades) => put({ fades })} /></Row>
    </Page>
  )
}
