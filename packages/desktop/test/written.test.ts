import { describe, expect, it } from 'vitest'
import { gmail, letterOf, letterText, piecesIn, planOf, planText, unmarked } from '../src/renderer/src/lib/written.ts'

const LETTER = 'Dear Ms Weber,\n\nthe radiator stays cold.\n\nCould you send somebody?\n\nKind regards'
const kinds = (text: string, o?: Parameters<typeof piecesIn>[1]): string[] => piecesIn(text, o).map((p) => p.is)
describe('a letter in an answer', () => {
  it('is found in its block, with whom it is for and what it is about', () => {
    const [a, b, c] = piecesIn(`Here it is.\n\n\`\`\`mail\nTo: weber@example.org\nSubject: Cold radiator\n\n${LETTER}\n\`\`\`\n\nShall it be firmer?`)
    expect([a?.is, b?.is, c?.is]).toEqual(['words', 'letter', 'words']); expect(b).toMatchObject({ letter: { to: 'weber@example.org', subject: 'Cold radiator', text: LETTER }, open: false })
  })
  it('is found without a block too, with the name under it and the subject above it', () => {
    expect(piecesIn(LETTER)).toEqual([{ is: 'letter', letter: { to: '', subject: '', text: LETTER }, open: false }])
    const p = piecesIn(`Sure:\n\n**Subject:** Heating\n\n${LETTER},\n\nAnna Berg\n\nWould you like it shorter?`)
    expect(p.map((x) => x.is)).toEqual(['words', 'letter', 'words']); expect(p[1]).toMatchObject({ letter: { subject: 'Heating', text: `${LETTER},\n\nAnna Berg` } })
    expect(kinds('Sehr geehrte Frau Weber,\n\ndie Heizung bleibt kalt.\n\nMit freundlichen Grüßen\nAnna Berg')).toEqual(['letter'])
  })
  it('is not seen in words that only greet or thank', () => {
    for (const t of ['Hello! How can I help?', 'Hi Sam,\n\nthe answer is 4.', 'Thank you\n\nDear me.', 'A letter begins with “Dear Sir” and ends with “Kind regards”.', '```js\nconst a = 1\n```']) expect(kinds(t), t).toEqual(['words'])
  })
  it('grows while it is written, and comes back the same from its words', () => {
    expect(piecesIn('```mail\nSubject: A\n\nDear', { grows: true })).toEqual([{ is: 'letter', letter: { to: '', subject: 'A', text: 'Dear' }, open: true }]); expect(kinds(LETTER, { grows: true })).toEqual(['words'])
    const l = { to: 'a@b.example', subject: 'S', text: LETTER }; expect(letterOf(letterText(l))).toEqual(l)
  })
  it('opens in Gmail, and one that is too long without its words', () => {
    const l = { to: 'a@b.example', subject: 'Cold & dark', text: 'One\nTwo' }, u = new URL(gmail(l).url); expect([u.host, u.searchParams.get('su'), u.searchParams.get('body')]).toEqual(['mail.google.com', 'Cold & dark', 'One\nTwo'])
    expect(gmail({ ...l, text: 'word '.repeat(600) })).toMatchObject({ whole: false })
  })
})
describe('a plan in an answer', () => {
  const PLAN = 'Two easy days.\n\n## Saturday\n1. Petite France.\n2. **Lunch** at the market.\n   - Book a table\n3. The cathedral.\n\n## Sunday\nThe Neustadt, then the park.'
  it('is found where the user asked for one', () => {
    const [w, p] = piecesIn(PLAN, { asked: 'Plan two days in Strasbourg' }); expect(w).toEqual({ is: 'words', text: 'Two easy days.' })
    expect(p).toMatchObject({ is: 'plan', rows: [{ head: true, text: 'Saturday' }, { text: 'Petite France.' }, { text: 'Lunch at the market.\nBook a table' }, { text: 'The cathedral.' }, { head: true, text: 'Sunday' }, { text: 'The Neustadt, then the park.' }] })
    expect(kinds(PLAN, { asked: 'What is there to see?' })).toEqual(['words']); expect(kinds('- a\n- b', { asked: 'a plan' })).toEqual(['words'])
  })
  it('leaves out what is said after it, and what is no plan', () => {
    expect(kinds('- a\n- b\n- c\n\nShall I book?', { asked: 'plan it' })).toEqual(['plan', 'words']); expect(planOf('| a | b |')).toBeNull(); expect(kinds('```plan\n| a |\n```')).toEqual(['words'])
  })
  it('comes back the same from its words', () => { const r = planOf('## A\n- [x] one\n- two')!; expect(r[1]!.done).toBe(true); expect(planOf(planText(r))).toEqual(r) })
})

describe('a letter that answers a mail', () => {
  const block = '```mail\nAnswers: google-mail 18c2f\nTo: ann@test.test\nSubject: Re: Dinner\n\nYes, at seven.\n```'
  it('knows the mail, and neither shows nor copies the line', () => {
    const [p] = piecesIn(block), letter = p?.is === 'letter' ? p.letter : null
    expect(letter).toEqual({ to: 'ann@test.test', subject: 'Re: Dinner', text: 'Yes, at seven.', answers: { service: 'google-mail', item: '18c2f' } })
    expect(letterText(letter!)).not.toContain('Answers'); expect(unmarked(block)).not.toContain('Answers'); expect(unmarked(block)).toContain('To: ann@test.test')
    expect(letterOf('Answers: outlook-mail AAk+dS/x9w==\nTo: a@b.de\n\nHi').answers).toEqual({ service: 'outlook-mail', item: 'AAk+dS/x9w==' })
  })
  it('drops a wrong line without a word', () => {
    for (const line of ['Answers: fax 12', 'Answers: google-mail', 'Answers: mail a b', 'Answers:']) expect(letterOf(`${line}\nTo: a@b.de\n\nHi there`), line).toEqual({ to: 'a@b.de', subject: '', text: 'Hi there' })
  })
  it('takes the line away only at the head of a letter, and leaves all other words as they were written', () => {
    const line = 'Answers: outlook-mail 42'
    const outside = [line, '```text', line, '```', '```mail', 'Subject: Hello', '', 'Dear Ann,', line, '```', ''].join('\r\n')
    expect(unmarked(outside + block)).toBe(outside + block.replace('Answers: google-mail 18c2f\n', ''))
    expect(unmarked(`\`\`\`mail\nTo: a@b.de\n${line}\n\nHi\n\`\`\``)).toBe('```mail\nTo: a@b.de\n\nHi\n```')
    expect(unmarked('```mail\nAnswers: fax 12\n```')).toBe('```mail\nAnswers: fax 12\n```')
    const [below] = piecesIn(`\`\`\`mail\nTo: a@b.de\n${line}\n\nHi\n\`\`\``)
    expect(below).toMatchObject({ letter: { to: 'a@b.de', text: 'Hi', answers: { service: 'outlook-mail', item: '42' } } })
  })
})
