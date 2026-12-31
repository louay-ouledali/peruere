import { useEffect, useRef, useState, type ReactNode } from 'react'
import { lossOf, type Effort, type LockGrid as Grid, type ShopOption, type ShopPage } from '@app/shared'
import { client } from '../lib/client.ts'
import { wantedOf } from '../lib/shopwords.ts'
import { bytes, pages, size, words, wrong } from '../lib/format.ts'
import { attempt, useApp, useParts } from '../lib/store.ts'
import { Button, Page } from '../ui/basics.tsx'
import { DownloadRow } from '../ui/DownloadRow.tsx'
import { LockGrid } from '../ui/LockGrid.tsx'
import { Maker, MakerSign } from '../ui/Maker.tsx'
import { Able, Facts, InOut } from '../ui/Specs.tsx'
import { MemoryMap } from '../ui/MemoryMap.tsx'
import { Ring } from '../ui/Ring.tsx'

const PLACE = { card: 'On the graphics card', split: 'Card and RAM together', processor: 'On the processor', none: 'Too big' } as const
const fromDisk = (o: ShopOption): boolean => { const l = o.facts?.layout; return !!l && !!o.fit && o.fit.placement !== 'none' && o.fit.memory.onDisk - l.lookupBytes > l.expertBytes * 0.1 }
const runs = (o: ShopOption): string => (o.problem ? 'Not usable' : !o.fit ? 'Unknown' : fromDisk(o) ? 'Mostly from the disk' : PLACE[o.fit.placement])
const speed = (o: ShopOption): string => (o.problem || !o.fit || o.fit.placement === 'none' ? 'None' : words(o.fit.speed.write))
const FEW = 6

/** Everything about one model from Hugging Face: what it is, how each size would run here, and what its maker writes. */
export function ModelPage({ repo }: { repo: string }): ReactNode {
  const [d, setD] = useState<ShopPage | null>(null), [problem, setProblem] = useState<string | null>(null), [chosen, setChosen] = useState<string | null>(null)
  const [all, setAll] = useState(false), [again, setAgain] = useState(0), [reads, setReads] = useState(false)
  const settings = useApp((s) => s.settings), installed = useApp((s) => s.models), first = useRef(true)
  // Looked at again when the wish for speed changes or a model arrives. The app remembers it, so that costs nothing.
  useEffect(() => {
    let current = true
    setProblem(null)
    client.ask('shop.page', { repo }).then((r) => {
      if (!current) return
      setD(r)
      if (first.current) setChosen(r.best ?? (r.options.find((o) => !o.problem) ?? r.options[0])?.id ?? null)
      first.current = false
    }, (e: unknown) => { if (current) setProblem(wrong(e)) })
    return () => { current = false }
  }, [repo, settings?.patience, installed.length, again])
  const name = d?.card.name ?? repo.split('/').pop()!
  if (!d) return <Page title={name} sign={<Maker name={name} maker={repo} size={44} />}>{problem ? <div className="shop-state"><p>{problem}</p><Button small onClick={() => setAgain(again + 1)}>Try again</Button></div> : <p className="shop-state soft with-ring" role="status"><Ring size={22} />Working out how each size would run on this computer</p>}</Page>
  const o = d.options.find((x) => x.id === chosen)
  // The sizes around the suggested one say the most.
  const usable = d.options.filter((x) => !x.problem)
  const middle = Math.max(0, usable.findIndex((x) => x.id === (d.best ?? chosen)))
  const from = Math.max(0, Math.min(middle - FEW / 2, usable.length - FEW))
  const near = usable.length ? usable.slice(from, from + FEW) : d.options.slice(0, FEW)
  const shown = all ? d.options : [...near, ...(o && !near.includes(o) ? [o] : [])]
  const sameProblem = d.options.every((x) => x.problem === d.options[0]?.problem) ? d.options[0]?.problem : undefined
  const twice = (x: ShopOption): boolean => !x.quant || d.options.some((y) => y !== x && y.quant === x.quant)
  return (
    <Page title={name} sign={<Maker name={name} maker={d.card.maker} size={44} />} lead={d.card.clash}>
      {d.card.good.length > 0 && <Able of={d.card.good} />}
      <InOut pictures={d.pictures || d.parts.eyes || d.card.good.includes('pictures')} />
      <Facts all={[
        { name: 'Maker', is: <><MakerSign maker={d.card.maker} />{d.card.maker}</> },
        { name: 'Files from', is: d.by, note: d.known ? 'The app’s own list takes files from them too' : 'The app doesn’t know them. The files are checked for being complete, not for being good' },
        !!d.card.paramsB && { name: 'Size of the model', is: `${d.card.paramsB} billion values`, note: 'More values know more and need more memory of this computer' },
        !!d.card.contextMax && { name: 'Remembers', is: pages(d.card.contextMax), note: `${size(d.card.contextMax)} tokens at most` },
        { name: 'Licence', is: d.license ? <a href={d.license.url} target="_blank" rel="noreferrer">{d.license.name}</a> : 'None given', note: !d.license ? 'Ask the maker before you use it for work' : d.license.commercialUse === null ? 'Read it before you use the model for work' : d.license.commercialUse ? 'Free for commercial use too' : 'Not for commercial use' },
        d.card.changed && { name: 'Changed copy', is: d.card.changed, note: 'Somebody took it from others and changed it' },
        d.card.languages.length > 0 && { name: 'Languages', is: d.card.languages.length > 4 ? `${d.card.languages.length} languages` : d.card.languages.join(', '), note: d.card.languages.join(', ') },
        d.downloads > 0 && { name: 'Downloads', is: d.downloads.toLocaleString() },
        { name: 'From', is: <a href={d.url} target="_blank" rel="noreferrer">Hugging Face</a> },
      ]} />
      {d.tested.map((t) => <p key={t.text} className="soft">{t.text} <span>({t.source})</span></p>)}
      <div className="shop-more">
      {d.options.length === 0 ? <p>There is no model file here that the app can use.</p> : sameProblem ? <p className="shop-problem">{sameProblem}</p> : (
        <>
          <div className="shop-size shop-columns" aria-hidden="true"><span>Size</span><span>Runs</span><span>Expected speed</span></div>
          <div className={`shop-sizes ${all ? 'all' : ''}`} role="group" aria-label="Sizes">
            {shown.map((x) => (
              <button key={x.id} type="button" className="shop-size" aria-pressed={x.id === chosen} aria-label={`${bytes(x.bytes)}, ${x.quant || x.id}. ${runs(x)}. Expected speed: ${speed(x)}${x.id === d.best ? '. Suggested' : ''}`} onClick={() => setChosen(x.id)}>
                <span><b>{bytes(x.bytes)}</b>{x.id === d.best && <em>Suggested</em>}{x.installed && <em>On this computer</em>}<small>{twice(x) ? x.id.split('/').pop() : <>{lossOf(x.quant)}{lossOf(x.quant) && ', '}<i>{x.quant}</i></>}</small></span>
                <span>{runs(x)}</span><span>{speed(x)}</span>
              </button>
            ))}
          </div>
          {(all || shown.length < d.options.length) && d.options.length > FEW && <button type="button" className="link" onClick={() => setAll(!all)}>{all ? 'Show fewer sizes' : `Show all ${d.options.length} sizes`}</button>}
          {!d.best && usable.length > 0 && <p>No size of this model runs well on this computer.</p>}
          {o && <Size key={o.id} of={d} o={o} />}
        </>
      )}
      </div>
      {d.words && <section className="maker-words"><button type="button" className="link" aria-expanded={reads} onClick={() => setReads(!reads)}>{reads ? 'Hide what the maker writes' : 'What the maker writes'}</button>{reads && <p>{d.words}</p>}</section>}
    </Page>
  )
}

function Size({ of, o }: { of: ShopPage; o: ShopOption }): ReactNode {
  const repo = of.repo, newer = o.compatibility?.state === 'newer' ? o.compatibility : null
  const { hardware, settings, downloads } = useParts('hardware', 'settings', 'downloads')
  const download = downloads[o.downloadId]
  const [grid, setGrid] = useState<Grid | null>(null)
  const [pick, setPick] = useState<{ effort: Effort; contextTokens: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const works = !o.problem && !!o.fit && o.fit.placement !== 'none'
  useEffect(() => {
    if (!works) return
    let current = true
    void attempt(async () => { const g = await client.ask('shop.locks', { repo, option: o.id }); if (current) setGrid(g) })
    return () => { current = false }
  }, [repo, o.id, works, settings?.patience, settings?.overload])
  const start = async (): Promise<void> => {
    setBusy(true)
    await attempt(() => client.ask('downloads.start', { shop: wantedOf(of, o) }))
    setBusy(false)
  }
  if (o.problem) return <p className="shop-problem">{o.problem}</p>
  const moving = download && download.state !== 'done'
  return (
    <div className="shop-chosen">
      {o.fit && <p>{fromDisk(o) ? 'Large parts of it don\'t fit in the memory of this computer and are read from the disk for every word, so the speed is hard to foresee.' : o.fit.summary}{works && ' Speeds are expected, not measured.'}</p>}
      {newer && <p>Needs a newer engine. It is fetched first.</p>}
      {o.compatibility?.state === 'maybe' && <p>It is tried with a short chat before your chats offer it.</p>}
      {works && hardware && <MemoryMap fit={o.fit!} hardware={hardware} />}
      {moving ? <DownloadRow d={download} /> : (
        <div className="model-actions">
          {o.installed ? <p>This size is on this computer.</p> : <Button look="main" disabled={busy} onClick={() => void start()}>{newer ? `Get both: model ${bytes(o.bytes)}, engine ${bytes(newer.bytes)}` : `Download ${bytes(o.bytes)}`}</Button>}
        </div>
      )}
      {grid && <LockGrid grid={grid} effort={pick?.effort ?? 'off'} contextTokens={pick?.contextTokens ?? o.fit!.tuning.contextTokens} plain={settings?.level === 'vibe'} onPick={(effort, contextTokens) => setPick({ effort, contextTokens })} />}
    </div>
  )
}
