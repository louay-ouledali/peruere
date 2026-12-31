import { describe, expect, it } from 'vitest'
import { ALSO_FOUND_BY, GUIDE, guideFor } from '../../src/app/guide.ts'

/** Each question as somebody asks it who doesn't know the names in the app, with words of the line that answers it. Written before the code. */
const ASKED: [string, string][] = [
  ['Where do I change the colour?', 'Look (themes, colours'],
  ['How do I make the letters bigger?', 'the size of the words'],
  ['Can I put my own picture behind the chats?', 'an own picture'],
  ['How do I make a private chat?', 'Private chat:'],
  ['Where are my schedules?', 'There are reminders too'],
  ['How do I get a reminder every morning?', 'There are reminders too'],
  ['How do I use a second model on a plan?', 'Two models can work together'],
  ['Where can I download a new model?', 'Store: everything to get'],
  ['Which models do I already have on this computer?', 'the models on this computer'],
  ['How do I connect my email?', 'Services are mail'],
  ['Where do I put my key for an online model?', 'Cloud models are models elsewhere'],
  ['How much money did the cloud cost me this month?', 'what they cost this month'],
  ['How do I turn off searching the internet?', 'Web turns searching the web'],
  ['Can you speak your answers out loud?', 'The loudspeaker under an answer'],
  ['How can I talk to you with my voice?', 'Talk is a spoken conversation'],
  ['Where can I see what you remember about me?', 'Memory: what you keep'],
  ['How do I delete something you learned about me?', 'forget it'],
  ['Is there an app for my phone?', 'Phone: the app for Android'],
  ['Can my colleagues work on the same project with me?', 'Team: several people'],
  ['How do I import my old conversations from ChatGPT?', 'bringing in chats of ChatGPT'],
  ['What keyboard shortcuts are there?', 'F1 shows all keys'],
  ['How do I search through my old chats?', 'Ctrl K finds everything'],
  ['The conversation is getting too long, what can I do?', 'The ring in the head of the chat'],
  ['How do I attach a file to my message?', 'The plus beside the message box has Files'],
  ['How can I stop notifications while I work?', 'Be quiet for a while'],
  ['Where is the list of things you changed in my project?', 'the changed files with Save'],
  ['How do I stop you from doing things without asking me?', 'Permissions (what the AI may do'],
  ['Can you check my code for bugs?', 'Look for faults'],
  ['How do I run my program and see the page?', 'Start beside the chat runs the project'],
  ['Where can I get a ready assistant?', 'Ready, in the Store'],
]

/** Written after the first 30 and before the table of extra words existed. */
const NEW: [string, string][] = [
  ['Is there a way to have a conversation that leaves no trace?', 'Private chat:'],
  ['Can the program wake me up tomorrow with a message?', 'There are reminders too'],
  ['Is there a quick way to jump to anything?', 'Ctrl K finds everything'],
  ['The text is too small for my eyes, what now?', 'the size of the words'],
  ['Can it read its reply to me?', 'reads it aloud'],
  ['I don’t want to be bothered for the next hour', 'Be quiet for a while'],
  ['How do I see what it did while I was away?', 'What came while the user was away'],
  ['Where can I find that discussion we had about holidays?', 'finds everything'],
  ['Is there a way to make it plan before doing anything?', 'Plan first'],
  ['Can I take back a change it made to a file?', 'taken back'],
  ['How do I let two AIs answer the same question?', 'Both answer'],
  ['Can I leave jobs running while I sleep?', 'For the night'],
  ['Where do I see how much my online AI costs?', 'what they cost this month'],
  ['How can I group chats that belong together?', 'put into a collection'],
  ['Can it look things up on the internet?', 'looking things up'],
]

/** A third set, written after those five were mended and without a look at the table. Nothing is tuned for them. */
const MORE_NEW: [string, string][] = [
  ['How do I make it stop talking to me out loud?', 'reads it aloud'],
  ['Can I keep a copy of everything we have said?', 'saving all chats'],
  ['Where do I pick which AI answers me?', 'Who does what'],
  ['Can it remind me about the dentist?', 'There are reminders too'],
  ['I want it to ask before it touches my files', 'Permissions (what the AI may do'],
  ['How can I use it from my mobile?', 'Phone: the app for Android'],
  ['Can it make me a picture?', 'LoRAs for pictures'],
  ['Where are the programs it built for me?', 'Programs: small pages'],
  ['How do I start the chat over with a clean head?', 'Start fresh'],
  ['Can I change how it talks to me, more friendly?', 'a way of speaking'],
  ['Where do I add my calendar?', 'Services are mail'],
  ['How can I compare two answers side by side?', 'Both answer'],
  ['Is there a summary of my week?', 'What you did'],
  ['Can it watch a website and tell me when it changes?', 'wait for a web page to change'],
  ['How do I get the files it made?', 'what was made for the user'],
]

/** The first 30 and the 15 after them helped to choose the extra words, so they only say that nothing got lost. These are the ones of the third set that are not found. */
const MORE_WRONG = [
  'Can I keep a copy of everything we have said?', 'Can it remind me about the dentist?', 'I want it to ask before it touches my files', 'Can I change how it talks to me, more friendly?', 'Can it watch a website and tell me when it changes?',
]
const MORE_WHOLE = ['How can I use it from my mobile?']
/** The answer is short and holds the line. */
const found = (q: string, line: string): boolean => guideFor(q) !== GUIDE && guideFor(q).includes(line)

describe('the part of the guide that answers a question', () => {
  it.each(['hey Peruere', 'wake word', 'wake phrase'])('finds the wake-word switch for %s', (words) => {
    const answer = guideFor(words)
    expect(answer.split('\n')[1]).toBe('- Open it by its name begins a talk when the user says "Hey Peruere". It is under Settings, Voice, and you can turn it on with change_app (voice.by_name). That needs a yes of the user, because the microphone then stays open.')
    expect(answer).not.toBe(GUIDE)
  })
  it('holds the line that answers it', () => {
    expect(ASKED.filter(([q, line]) => !found(q, line)).map(([q]) => q)).toEqual([])
    expect(ASKED.length).toBe(30)
  })
  it('still holds it for the second set', () => {
    expect(NEW.filter(([q, line]) => !found(q, line)).map(([q]) => q)).toEqual([])
    expect(NEW.length).toBe(15)
  })
  it('holds it for most questions that the table has not seen', () => {
    expect(MORE_NEW.filter(([q]) => guideFor(q) === GUIDE).map(([q]) => q)).toEqual(MORE_WHOLE)
    expect(MORE_NEW.filter(([q, line]) => guideFor(q) !== GUIDE && !found(q, line)).map(([q]) => q)).toEqual(MORE_WRONG)
    expect(MORE_NEW.length).toBe(15)
  })
  it('has no extra words for a line that is not there', () => {
    for (const [start] of ALSO_FOUND_BY) expect([start, GUIDE.split('\n').filter((l) => l.startsWith(start)).length]).toEqual([start, 1])
  })
  it('is short, begins like the guide and says that there is more', () => {
    for (const [q] of [...ASKED, ...NEW, ...MORE_NEW]) {
      const got = guideFor(q), lines = got.split('\n')
      if (got === GUIDE) continue
      expect([q, lines[0]]).toEqual([q, GUIDE.split('\n')[0]])
      expect(lines.at(-1)).toBe('There is more. For something else call it again with other words.')
      expect(lines.length).toBeLessThanOrEqual(8); expect(got.length).toBeLessThanOrEqual(2_300)
      for (const l of lines.slice(1, -1)) expect(GUIDE).toContain(l)
    }
  })
  it('gives the whole guide when no word that counts is shared', () => {
    for (const q of ['', 'how is it', 'where can you', 'zebra giraffe', 'Wie geht das?']) expect([q, guideFor(q) === GUIDE]).toEqual([q, true])
  })
})
