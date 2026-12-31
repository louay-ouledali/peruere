import { dayOf, LOOK_KINDS, type LookFact, type LookKind, type Lookback } from '../../shared/src/index.ts'

/** A made-up week, to look at the report. */
export function sample(end = new Date('2026-12-28T12:00:00')): Lookback {
  const day = (back: number, time = '10:00'): string => { const d = new Date(end); d.setDate(d.getDate() - back); return new Date(`${dayOf(d)}T${time}:00`).toISOString() }
  const shop = 'C:\\Users\\sam\\Projects\\bakery-page', app = 'C:\\Users\\sam\\Projects\\price-list'
  const of: Partial<Record<LookKind, LookFact[]>> = {
    followed: [
      { at: day(3, '16:20'), title: 'Tax papers for 2026', text: 'Finished', points: ['Collect the bills of the car', 'Ask the bank for the yearly statement', 'Send everything to the adviser'], numbers: { points: 3 } },
      { at: day(0, '17:05'), title: 'Presentation for Thursday', text: 'Worked on', points: ['Explain how the new prices were found', 'Not longer than ten minutes'], numbers: { points: 2 } },
    ],
    commits: [['Show the opening hours at the top', 6], ['Bread of the day comes from a small table', 5], ['The map only loads when somebody asks for it', 5], ['Fix the menu on small phones', 4], ['Pictures are half as large and look the same', 1]].map(([title, n]) => ({ at: day(n as number, '14:10'), title: title as string, folder: shop, path: shop })).concat([{ at: day(2, '09:40'), title: 'Read the prices of last year from the Excel file', folder: app, path: app }, { at: day(1, '11:15'), title: 'Compare both years and mark what went up by more than five percent', folder: app, path: app }]),
    files: [['index.html', shop, 1], ['style.css', shop, 1], ['hours.json', shop, 5], ['compare.py', app, 1]].map(([title, folder, n]) => ({ at: day(n as number, '15:00'), title: title as string, folder: folder as string, text: 'Changed in “A page for the bakery”' })).concat([{ at: day(1, '18:00'), title: 'prices-2027.pptx', text: 'Made in “Slides about the prices”' } as never, { at: day(4, '12:30'), title: 'Letter to the landlord.docx', text: 'Made in “Letter to the landlord”' } as never]),
    chats: [['A page for the bakery', 'Make a page for our bakery with the opening hours at the top', 6, shop], ['Letter to the landlord', 'The heating in the bathroom has been cold for two weeks, help me write to the landlord', 4], ['Why does my bread not rise', 'Why does my bread not rise', 3], ['A weekend in Strasbourg', 'We have two days in January, what should we see with a child of six', 2], ['Summary of the biology chapter', 'Explain cell division to me like for the exam', 2], ['Slides about the prices', 'Five slides about our prices for 2027', 1]].map(([title, text, n, folder]) => ({ at: day(n as number, '19:30'), title: title as string, text: text as string, ...(folder ? { folder: folder as string } : {}) })),
    research: [{ at: day(2, '20:10'), title: 'Which heat pumps are quiet enough for a terraced house' }],
    dates: [{ at: day(4, '09:00'), title: 'Talk with Clara about the prices', text: 'Google Calendar' }, { at: day(1, '08:30'), title: 'Dentist', text: 'Google Calendar' }],
    notes: [{ at: day(3, '21:00'), title: 'Packing list for the weekend' }, { at: day(0, '08:15'), title: 'Questions for Thursday' }],
    pictures: [{ at: day(3), title: 'bread.png', text: 'A loaf of bread on a wooden table in the morning light', fileId: 'a' }, { at: day(3), title: 'night.png', text: 'The bakery at night', fileId: 'b' }, { at: day(2), title: 'logo.png', text: 'A simple drawing of an ear of wheat', fileId: 'c' }],
    jobs: [6, 5, 4, 3, 2, 1, 0].map((n) => ({ at: day(n, '07:30'), title: 'Morning overview', text: n === 4 ? 'Failed' : 'Two things are planned today' })).concat([{ at: day(3, '18:00'), title: 'Look for cheaper trains to Strasbourg', text: 'Done' }]),
    models: [{ at: day(0), title: 'Qwen3.5 9B', numbers: { tokens: 412_300, seconds: 5_820 } }],
  }
  const days: Lookback['days'] = {}
  for (let n = 6; n >= 0; n--) days[dayOf(new Date(day(n)))] = {}
  for (const [k, all] of Object.entries(of)) if (k !== 'models') for (const f of all) { const by = days[dayOf(new Date(f.at))]!; by[k as LookKind] = (by[k as LookKind] ?? 0) + 1 }
  const n = (k: LookKind): number => of[k]?.length ?? 0
  return { from: dayOf(new Date(day(6))), to: dayOf(new Date(day(0))), days, problems: ['3 changes in bakery-page by others are not counted.'], numbers: { chats: n('chats'), messages: 48, seconds: 5_820, files: n('files'), commits: n('commits'), notes: n('notes'), research: 1, pictures: 3, dates: 2, finished: 1, runs: 8, tokens: 412_300 }, groups: LOOK_KINDS.flatMap((kind) => (of[kind] ? [{ kind, entries: of[kind]!.sort((a, b) => (a.at < b.at ? -1 : 1)), more: 0 }] : [])) }
}
