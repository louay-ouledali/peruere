import { useState, type ReactNode } from 'react'
import { Button, Page } from '../ui/basics.tsx'
import { ReadySchedules } from '../work/index.ts'
import { beginWith } from './Schedules.tsx'

/** Assistants somebody can take as they are. */
export function Ready(): ReactNode {
  const [typed, setTyped] = useState(''), [words, setWords] = useState('')
  return (
    <Page>
      <form className="shop-search" role="search" onSubmit={(e) => { e.preventDefault(); setWords(typed.trim()) }}>
        <input type="search" className="field" aria-label="Search the ready bots" placeholder="Search the ready bots" maxLength={100} value={typed} onChange={(e) => { setTyped(e.target.value); if (!e.target.value) setWords('') }} />
        <Button type="submit" disabled={!typed.trim()}>Search</Button>
      </form>
      <ReadySchedules onPick={beginWith} shelves={words} />
      <p className="soft">Take one as it is, or change it first. It sleeps until its moment comes.</p>
    </Page>
  )
}
