import { describe, expect, it } from 'vitest'
import { saysDid, unproven } from '../../src/agent/deeds.ts'

const CAUGHT = [
  'I have opened the store for you again.', "I will open the app's internal store for you now.", 'I opened the settings.', "I've installed the model.", 'I just started the download.',
  'I have switched to dark mode.', "I've changed the theme for you.", 'I set a timer for ten minutes.', 'I created a new chat.', "I've saved it.",
  'I reminded you.', 'I searched the web and found nothing.', 'I closed the window.', 'Done, I have opened it. Anything else?', 'I turned on the light theme.',
  "I'll open the store now.", 'I will now switch the model.', "I'm going to set the reminder right away.", 'Sure. I will start the download immediately.', "I'll save that now.",
  'Ich habe den Store für dich geöffnet.', 'Ich habe das Modell installiert.', 'Ich habe die Erinnerung eingestellt.', 'Ich habe im Netz gesucht.', 'Ich öffne jetzt den Store.',
  'Ich werde das sofort ändern.', 'Ich starte den Download gleich.', "J'ai ouvert le magasin.", "J'ai changé le thème.", "J'ai bien enregistré le réglage.",
  'Je vais ouvrir le magasin maintenant.', "J'ouvre la page tout de suite.", 'Je lance le téléchargement maintenant.',
]
const NOT = [
  'I opened with the numbers.', 'I have set out three reasons.', 'I can open it for you.', 'Shall I open it?', 'I could install it if you like.',
  'I will open it once you confirm.', "I'll start the download when you say so.", 'I have not opened anything.', "I haven't installed it.", 'I opened it earlier today.',
  'I started the list yesterday.', 'You opened the store.', 'The store has opened a new section.', 'He said "I have opened the store".', '> I will open the store now.',
  'I will open the store now. Is that right?', "I'll explain how it works.", 'I will be brief.', 'I started by reading your question.', 'I have created a short list below.',
  "I've made a plan for your week.", 'I created a table of the prices.', 'I changed my mind about the answer.', 'I set the answer out in two parts.', 'Would you like me to close it?',
  'If I opened it, you would see the page.', 'To open the store, press Menu.', 'You can switch the model at the bottom.', 'I am not able to open programs here.', 'I never save anything without asking.',
  'Ich kann den Store für dich öffnen.', 'Soll ich den Store öffnen?', 'Ich habe den Store nicht geöffnet.', 'Ich habe eine Liste erstellt.', 'Ich öffne den Store, wenn du willst.',
  'Ich habe mit den Zahlen angefangen.', 'Je peux ouvrir le magasin.', "Je n'ai pas ouvert le magasin.", "J'ai créé une liste ci-dessous.", "Je vais ouvrir le magasin si tu veux.",
  'Voulez-vous que je lance le téléchargement ?', "I've opened the question to a second look before, last time.",
]

describe('words about something done or promised, with no call behind them', () => {
  it('are caught', () => { expect(CAUGHT.length).toBeGreaterThanOrEqual(30); expect(CAUGHT.filter((s) => !saysDid(s))).toEqual([]) })
  it('are left alone', () => { expect(NOT.length).toBeGreaterThanOrEqual(40); expect(NOT.filter(saysDid)).toEqual([]) })
  it('send the model back only when no call worked', () => {
    const said = 'I have opened the store for you again.'
    expect(unproven(said, ['open'], [])).toContain('No tool was called, so nothing happened. Call the right tool now.')
    expect(unproven(said, ['open'], [{ tool: 'open', risk: 'read', state: 'done' }])).toBeNull()
    expect(unproven(said, ['open'], [{ tool: 'open', risk: 'read', state: 'failed' }])).not.toBeNull()
    expect(unproven(said, [], [])).toBeNull()
  })
  it.each([
    'I will try a different look for you. I am switching the background to a soft Mist and the accent to a deep Aegean.',
    'I understand that Mist is too bright for you. I will switch the background to a dark Slate and use a Rose accent for a more balanced look.',
    'I will set your background color to Pine and your accent color to Verdigris. I am also changing the drawing behind your chats to Aurora.',
    'I can adjust the word size to make the text more prominent. I will set the word size to large for you.',
  ])('asks for the change behind the spoken promise: %s', (answer) => {
    expect(saysDid(answer)).toBe(true)
    expect(unproven(answer, ['change_app'], [])).toContain('No tool was called, so nothing happened. Call the right tool now.')
    expect(unproven(answer, ['change_app'], [{ tool: 'change_app', risk: 'change', state: 'done' }])).toBeNull()
  })
  it.each([
    'I’ll apply the theme.', 'I am going to update the accent.', 'I am now adjusting the word size.',
    'I will open Settings.', 'I will turn on dark mode.', 'I am turning dark mode off.', "I'll make it darker.",
  ])('hears the app action without a timing cue: %s', (answer) => { expect(saysDid(answer)).toBe(true) })
  it.each([
    'I can switch the background to Pine.', 'How about a darker background?', 'Would you like me to switch the background?',
    'I will switch it if you like.', "I'll explain.", 'I will help you with that.', 'I will keep that in mind.',
    'Here is the plan you asked for. I will switch the background first. I will apply a new accent second.',
    '1. I will open Settings.\n2. I will set the word size to large.',
    'The program will change the background.', 'You will open Settings and adjust the word size.',
    'I will change the background. What color do you want?', 'I am going to open the store once you confirm.',
    'I will switch.', 'I will switch now.', 'I will make a list.', 'I will update the draft.',
    'a restricted setting', 'not listed',
  ])('leaves these words alone: %s', (answer) => { expect(saysDid(answer)).toBe(false) })
})
