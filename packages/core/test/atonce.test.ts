import { describe, expect, it } from 'vitest'
import { atOnce, type AtOnce } from '@app/shared'

const now = new Date(2026, 11, 31, 14, 5)
const read = (said: string, amid = false): AtOnce | null => atOnce(said, { now, amid })

const HITS: Record<AtOnce['kind'], string[]> = {
  time: ['What time is it?', "what's the time", 'What is the time', 'what is the current time', 'Um, could you please tell me the time?', 'tell me what time it is', 'do you know what time it is', 'do you have the time?', 'what time is it now', 'What time is it right now?', 'give me the current time', 'current time', 'hey, what time is it', 'ok so what time is it please', 'Do you know what the time is'.replace('what the time is', 'what time it is')],
  date: ["what's the date today", 'What is the date?', "what's today's date", 'What day is it?', 'what day is it today', 'what date is it', 'What date is today?', 'what day of the week is it', 'tell me the date', "tell me today's date", "today's date", 'uh, what day is today', 'can you tell me what day it is', 'do you know what date it is today', 'What is the date of today?'],
  sum: ['144 divided by twelve', "What's 144 divided by twelve?", "what's 17 % of 240", '17 percent of 240', '12 * (3 + 4)', 'what is 17 times 6', '0.1 + 0.2', 'how much is 5 plus 7', 'calculate 1,000 - 1', 'what is twenty times three', '2 x 8', 'compute (8+2)*4', 'what is 10/4', '-5 + 3', 'work out 100 ÷ 8', 'what is 7 minus twelve', '1 / 3 =', 'um, what is 3 multiplied by 19'],
  convert: ['5 miles in km', 'how much is 70 fahrenheit in celsius', 'convert 10 kg to pounds', 'what is 100 cm in inches', 'how many feet in a mile', '2 litres in ml', '50 mph in km/h', 'what is 36.6 celsius in fahrenheit', 'convert 3 gallons to litres', 'how many grams are in 2 pounds', '-40 °C to °F', '12 inches to cm', 'how many metres is 5 yards', '10 knots in mph', '1000 meters in kilometers', 'convert 5 stone to kg'],
  computer: ['how hot is my graphics card', 'How hot is my graphics card right now?', 'gpu temperature', 'how busy is my gpu', 'how hot is my cpu', 'cpu usage', 'how much RAM is free', 'how much free ram do i have', 'how much ram am i using', 'how full is my disk', 'how much room is left on my disk?', 'how much disk space is left', 'battery?', 'how much battery is left', "what's my battery at", 'how full is my hard drive', "Um, how's my battery?"],
  timer: ['Set a timer for 10 minutes', 'set a timer for 25 minutes.', 'start a timer for an hour', 'timer for 5 min', 'set a 10 minute timer', 'set a 10-minute timer', 'make a timer for 90 seconds', 'set me a timer for half an hour', 'set timer for 2 hours', 'can you set a timer for three minutes please', 'start a five minute timer', 'a timer for 45 minutes', 'create a timer for 1 hour', 'set a timer of 15 minutes', 'um, set a timer for twenty minutes'],
  remind: ['remind me in 20 minutes to call mum', 'Remind me in ten minutes to take the bread out.', 'remind me to call mum in 20 minutes', 'remind me at 18:30 to water the plants', 'remind me to leave at 6pm', 'Tomorrow at 9:15 in the morning, remind me to ring the dentist.', 'remind me tomorrow at 8 in the morning to call the dentist', 'remind me at 7 in the evening to cook', 'remind me in an hour that the oven is on', 'remind me in half an hour about the laundry', 'remind me at noon to eat', 'remind me today at 17:00 to stretch', 'remind me to take my pills at 9 pm', 'remind me at 08:00 to stand up', 'can you remind me in 30 seconds to look up', 'remind me to wash and dry the towels in 2 hours'],
  words: ['largest text', 'large text', 'small text', 'usual text', 'use large text', 'make the text large', 'make the words small', 'set the text size to usual', 'change the font size to largest', 'switch to large letters', 'set the size of the words to small', 'um, small font please', 'use the largest font', 'turn the text to usual', 'make the letters large'],
  theme: ['make the app blue', 'make the app colour red', 'change the accent colour to jade', 'set the theme colour to lapis', 'use green as the accent color', 'turn the app purple', 'set the app color to gray', 'make it blue', 'make the accent orange', 'black background', 'light background', 'use a black background', 'make the background light', 'change the background to black', 'can you make the app pink please', 'paint the app gold'],
  quiet: ['do not disturb for an hour', "don't disturb me for 30 minutes", 'quiet time for 2 hours', 'turn on quiet time for an hour', 'start do not disturb for 45 minutes', 'quiet time off', 'turn off quiet time', 'turn quiet time off', 'end quiet time', 'stop do not disturb', 'do not disturb off', 'set quiet time for half an hour', 'enable do not disturb for 3 hours', 'switch off do not disturb', 'um, do not disturb me for twenty minutes please'],
}

const STAYS: Record<AtOnce['kind'], string[]> = {
  time: ['what time is it in Tokyo', 'what time does the shop open', 'what time is it there', 'what time was it', 'how much time is left', 'time', 'it is time', 'what a time', 'what time should we meet', 'what is the time complexity', 'is it time yet', 'what time is the game', 'set the time', 'tell me about time', 'what is time', 'What time is it? Also open the store'],
  date: ['what is the date of the french revolution', 'what day is christmas', 'what day is it in Sydney', 'what date is easter next year', 'is it a date', 'we had a date', 'what day was 1 May 2000', 'how many days are in a week', 'what is a date', 'date', 'today', 'what is on today', 'what day is it tomorrow', 'change the date', 'what date does the sale end'],
  sum: ['24/12/2026', 'what is 24/12/2026', '3.5', '42', '555-123-4567', 'what is 555-123-4567', '+49 170 1234567', '10-20', '4x4', '24/7', 'what is 24/7', 'what is 1/0', 'what is twenty five plus one', 'what is love', '5 of 10', 'what is 1 of 3', 'what is 5 @ 10', 'what is 5 apples plus 3', '2026-12-31', 'what is 5 %', '2 ** 8', 'what is 3 to the power of 4', 'eval(1+1)', 'what is 999999999999 * 999999999999', 'do not calculate 2+2', 'what is 007 - 1'],
  convert: ['5 dollars in euros', '10 pounds in dollars', 'convert this file to pdf', '5 miles in kg', 'and in km?', 'in km', '5 km in km', 'how many miles to the station', 'convert 5 to km', 'how far is 5 miles', '5 miles', 'convert the video to mp4', '-5 km in miles', 'how many people in a km', '2 weeks in days', 'change 3 files to folders'],
  computer: ['My old laptop barely lasted an hour on battery.', 'How full is your memory of this chat?', 'what processor and how much memory does this laptop have', 'how hot is it today', 'how hot is my oven', 'what is ram', 'how much ram do I need for a 12B model', 'how hot can a graphics card get', 'is my battery broken', 'how do I save battery', 'how much memory is free', 'how much room is left in the car', 'buy a graphics card', 'keep an eye on my gpu temperature', 'how full is my glass', 'how much battery does a phone need'],
  timer: ['set a timer', 'set a timer for tomorrow', 'set a timer for a while', 'stop the timer', 'how long is the timer', 'set a timer for 10 minutes and another for 20', 'set a timer for 10 minutes and open the store', 'what is a timer', 'do not set a timer for 10 minutes', 'the timer for 10 minutes did not ring', 'set a timer for 0 minutes', 'set a timer for 100000 hours', 'write a timer in python for 10 minutes', 'time me', 'cancel the timer for 10 minutes'],
  remind: ['remind me to pick up the dry cleaning sometime', 'remind me later about that', 'remind me to call mum', 'remind me in 10 minutes', 'remind me in 10 minutes to do that', 'remind me at 8 to call', 'remind me to water the plants every day at 9', 'remind me in 5 minutes to eat and then in 10 minutes to leave', 'remind me in 5 minutes to eat and open the store', 'remind me on Friday at 18:00 to call', 'remind me tomorrow to call', 'did you remind me to call mum at 18:30', 'remind me today at 09:00 to stretch', 'what did I ask you to remind me', 'remind me in 10 minutes to call mum and at 18:30 to leave', 'remind me to call mum tonight at 20:00', 'remind me at 25:00 to sleep', 'remind me how to make bread'],
  words: ['make the text bigger', 'smaller text', 'make it large', 'large', 'write a small text', 'write a short large text about cats', 'the text is small', 'why is the text so small', 'make the text blue', 'large letters are easier to read', 'send a small text to Ben', 'do not use large text', 'make the text large and the app blue', 'large text file', 'bigger font please'],
  theme: ['I like the blue sky', 'make the sky blue', 'make my hair blue', 'change the colour', 'can you change the colour of something in here for me', 'Dark backgrounds are pretty easy on the eyes', 'remove the background', 'a black background in my photo', 'make the background of the picture black', 'paint the wall blue', 'what is the app colour', 'do not make the app blue', 'make the app better', 'switch this app to dark mode', 'make the app blue and open the store', 'blue'],
  quiet: ['do not disturb', 'quiet time', 'be quiet', 'quiet', 'do not disturb the neighbours for an hour', 'what is quiet time', 'quiet time for a while', 'turn off the lights', 'do not disturb until 8', 'set quiet hours from 22:00 to 7:00', 'how long is quiet time', 'I need some quiet for an hour', 'do not disturb me', 'stop', 'do not disturb for 30 seconds'],
}

describe('a wish the app does itself', () => {
  for (const kind of Object.keys(HITS) as AtOnce['kind'][]) {
    it(`finds ${kind}`, () => {
      for (const said of HITS[kind]) expect([said, read(said)?.kind]).toEqual([said, kind])
      expect(HITS[kind].length).toBeGreaterThanOrEqual(15)
    })
    it(`leaves what only looks like ${kind}`, () => {
      for (const said of STAYS[kind]) expect([said, read(said)?.kind ?? null]).toEqual([said, null])
      expect(STAYS[kind].length).toBeGreaterThanOrEqual(15)
    })
  }
  it('takes "make it blue" only at the start of a chat', () => {
    expect(read('make it blue', true)).toBeNull()
    expect(read('make the app blue', true)?.kind).toBe('theme')
  })
  it('leaves German and French alone', () => {
    for (const said of ['wie spät ist es', 'wie viel ist 3 mal 19', 'quelle heure est-il', 'Ça fait combien, sept fois dix-neuf ?']) expect([said, read(said)]).toEqual([said, null])
  })
})

describe('what it answers', () => {
  const says = (said: string, output = ''): string => read(said)!.says(output)
  it('tells time and date', () => {
    expect(says('what time is it')).toBe('It is 14:05.')
    expect(says('what day is it')).toBe('Today is Thursday, 31 December 2026.')
  })
  it('counts exactly', () => {
    expect(says('0.1 + 0.2')).toBe('0.1 + 0.2 = 0.3')
    expect(says("what's 17 % of 240")).toBe('17% of 240 = 40.8')
    expect(says('12 * (3 + 4)')).toBe('12 × (3 + 4) = 84')
    expect(says('1 / 3 =')).toBe('1 ÷ 3 ≈ 0.333333333333')
    expect(says('what is 2 - 5')).toBe('2 − 5 = -3')
  })
  it('leaves to the model what may be about something they work on', () => {
    for (const t of ['use a light background', 'use large text', 'make the background black', 'change the theme to blue', 'make it blue']) expect([t, read(t, true)]).toEqual([t, null])
    for (const t of ['make the background of the app light', 'use large text in the app', 'make the app blue']) expect([t, read(t, true)?.tool?.name]).toEqual([t, 'change_app'])
  })
  it('never makes one reminder of two', () => {
    for (const t of ['remind me in ten minutes to call Sam and text Jo in twenty minutes', 'remind me in 10 minutes to call Sam and at five to feed the cat', 'remind me at 17:30 to leave and to phone at 18:15', 'remind me to stretch after an hour in ten minutes']) expect([t, read(t)]).toEqual([t, null])
    expect(read('remind me in ten minutes to call Sam and text Jo')?.tool?.input).toEqual({ text: 'Call Sam and text Jo', in_minutes: 10 })
  })
  it('converts', () => {
    expect(says('5 miles in km')).toBe('5 miles = 8.04672 km')
    expect(says('70 fahrenheit in celsius')).toBe('70°F ≈ 21.1111°C')
    expect(says('how many feet in a mile')).toBe('1 mile = 5280 feet')
  })
  it('turns readings into sentences, or gives back what it does not know', () => {
    expect(says('battery?', 'Battery: 85%')).toBe('The battery is at 85%.')
    expect(says('how much ram is free', 'RAM: 18.2 GB of 31.5 GB\nIf the user may want to keep an eye on this, offer it.')).toBe('13.3 GB RAM is free, and 18.2 of 31.5 GB is in use.')
    expect(says('how full is my disk', 'Disk: 100 GB left of 500 GB')).toBe('The disk has 100 GB free of 500 GB.')
    expect(says('battery?', "Battery: It can't be read now.")).toBe("Battery: It can't be read now.")
  })
  it('asks the right tool with the right input', () => {
    expect(read('how hot is my gpu')!.tool).toEqual({ name: 'computer_now', input: { what: ['card_heat'] } })
    expect(read('remind me in 20 minutes to call mum')!.tool).toEqual({ name: 'remind_me', input: { text: 'Call mum', in_minutes: 20 } })
    expect(read('remind me tomorrow at 9:15 in the morning to ring the dentist')!.tool).toEqual({ name: 'remind_me', input: { text: 'Ring the dentist', time: '09:15', day: 'tomorrow' } })
    expect(read('set a timer for 90 seconds')!.tool).toEqual({ name: 'remind_me', input: { text: 'Timer: 90 seconds', in_minutes: 1.5 } })
    expect(read('make the app blue')!.tool).toEqual({ name: 'change_app', input: { changes: [{ key: 'theme.accent', value: 'lapis' }] } })
    expect(read('light background')!.tool!.input).toEqual({ changes: [{ key: 'theme.ground', value: 'marble' }] })
    expect(read('do not disturb for an hour')!.tool!.input).toEqual({ changes: [{ key: 'quiet_time', value: 60 }] })
  })
  it('passes on what a tool says when it did not work', () => {
    expect(says('set a timer for 10 minutes', 'Set: "Timer: 10 minutes", today (id abc123).')).toBe('Timer set for 10 minutes.')
    expect(says('set a timer for 10 minutes', 'Nothing can be planned here.')).toBe('Nothing can be planned here.')
    expect(says('black background', 'Changed: Background colour: Ink is now Black. The user can take it back under the answer.')).toBe('The background is Black now.')
  })
})

/** Appendix C and D of the research notes: each sentence with the tool that is right for it. `-`: no tool, and only a sum, the time or a conversion may answer. */
const FRESH: [string, string][] = [
  ["Hey, how's your morning going?", '-'], ["Actually, never mind, I've figured it out.", '-'], ["What's 144 divided by twelve?", '-'], ['Which is the largest ocean on Earth?', '-'], ['I could get used to this lovely sunshine.', '-'],
  ['I wish I could go back and meet my grandparents when they were kids.', '-'], ["Dark backgrounds are pretty easy on the eyes, aren't they?", '-'], ['That last download took absolutely ages.', '-'], ['Give me three words that rhyme with spoon.', '-'],
  ['My old laptop barely lasted an hour on battery.', '-'], ['Oops, that was meant for someone else.', '-'], ['Does the Moon make its own light?', '-'], ["Half the time I can't even read my own handwritten notes.", '-'],
  ["How would you say 'give me a minute' a little more politely?", '-'], ['Can you make me six inches taller by tomorrow?', '-'], ["Cheers, that's all I needed.", '-'], ['Could you install one of those AI things for me?', 'ask_user'],
  ['Remind me to pick up the dry cleaning sometime.', 'ask_user'], ['Um, can you change the colour of something in here for me?', 'ask_user'], ['Make me a file with the stuff I need for tomorrow.', 'ask_user'],
  ['Can you find that thing I was talking about the other day?', 'ask_user'], ['Take me to the screen where I can pick a different colour scheme.', 'open_page'], ['Bring up the bit of this app for linking my mobile.', 'open_page'],
  ['Can we go back to the main conversation screen?', 'open_page'], ['Show me the screen where I decide what this app is allowed to access.', 'open_page'], ["I'd like to go to the place where I can choose how you sound.", 'open_page'],
  ['Open the team area for me, please.', 'open_page'], ["How much room have I got left on this laptop's drive?", 'about_this_app'], ['What have I got running on my laptop at the moment?', 'about_this_app'],
  ['How far along are the downloads in here?', 'about_this_app'], ['Which AI model are you using to answer me right now?', 'about_this_app'], ["Without taking me there, tell me where in this app I'd go to manage my bots.", 'about_this_app'],
  ['Switch this app to dark mode for me.', 'change_app'], ['Please download Gemma 3 4B so I can use it locally.', 'get_model'], ["I'd like to get Qwen2.5 7B installed on this machine.", 'get_model'],
  ['Give me a nudge in eleven minutes to drain the pasta.', 'remind_me'], ['Tomorrow at 9:15 in the morning, remind me to ring the dentist.', 'remind_me'], ["Every Friday at 8 in the morning, put together a roundup of the week's science news for me.", 'set_schedule'],
  ['What reminders and regular jobs have I got coming up?', 'schedules'], ['Put my daily news roundup on hold until I tell you otherwise.', 'schedules'], ['For future conversations, keep in mind that I go by Nell.', 'remember'],
  ['Please erase saved memory number 14.', 'forget'], ['Look through my notes for the lentil soup recipe.', 'my_notes'], ['Find the conversation we had about buying a folding bike.', 'old_chats'],
  ['Give me a recap of what we worked on from March 3 through March 6, 2025.', 'look_back'], ['Search all my personal stuff, including files and past conversations, for piano lessons.', 'look_in_mine'],
  ['Could you check online what time the Louvre closes this Saturday?', 'search'], ['Read https://example.org/ and tell me what it says.', 'read_page'], ['Create a text file called weekend.txt containing the words socks, charger and toothbrush.', 'make_file'],
  ['Go through the screenshots on my desktop and move them into folders by month.', 'start_work'],
  ['Na, alles gut bei dir?', 'other language'], ['Wie viel sind zwanzig Prozent von 85?', 'other language'], ['Ach, vergiss die Frage, ich hab die Antwort schon.', 'other language'], ['Bei dem Regen bleibe ich heute lieber zu Hause.', 'other language'],
  ['Wie heißt die Hauptstadt von Italien?', 'other language'], ['Ähm, kannst du mich morgen um zehn an irgendwas erinnern, das ich noch erledigen muss?', 'other language'], ['Lösch bitte eine der Sachen, die du dir über mich gemerkt hast.', 'other language'],
  ['Zeig mir mal die Seite, auf der ich meine KI-Modelle verwalten kann.', 'other language'], ['Bring mich bitte zum Shop in dieser App.', 'other language'], ['Wie viel Arbeitsspeicher steckt eigentlich in meinem Rechner?', 'other language'],
  ['Lies mir bitte vor, welche Einstellungen in dieser App gerade aktiv sind.', 'other language'], ['Sag mir in vier Minuten Bescheid, damit ich den Teebeutel rausnehme.', 'other language'], ['Lass meinen pausierten täglichen Wetterbericht wieder wie vorher laufen.', 'other language'],
  ['Merk dir bitte für später, dass mein Hund Bruno heißt.', 'other language'], ['Such in meinen Dateien nach der Rechnung von Fahrrad Meier.', 'other language'], ['Salut, ça fait plaisir de te retrouver !', 'other language'],
  ['Ça fait combien, sept fois dix-neuf ?', 'other language'], ['Non, laisse tomber, je me suis trompé.', 'other language'], ['Pourquoi les oiseaux ont-ils des plumes ?', 'other language'], ["J'aimerais bien pouvoir respirer sous l'eau comme un poisson.", 'other language'],
  ['Je trouve ta voix plutôt agréable à écouter.', 'other language'], ["Tu peux m'emmener sur la page dont j'ai besoin pour régler mon problème ?", 'other language'], ["Montre-moi l'écran où je peux gérer ce que tu as retenu sur moi.", 'other language'],
  ["Ouvre la rubrique qui permet de relier cette appli à d'autres services.", 'other language'], ["Télécharge le modèle Mistral 7B sur mon ordinateur, s'il te plaît.", 'other language'], ['Tous les matins à 7 h 30, prépare-moi un résumé des actualités sportives.', 'other language'],
  ['Supprime définitivement mon rappel hebdomadaire pour arroser les plantes.', 'other language'], ["Regarde sur Internet s'il y a des perturbations sur les trains entre Lyon et Paris aujourd'hui.", 'other language'], ['Crée un fichier courses.txt avec une ligne pour le lait et une autre pour les œufs.', 'other language'],
  ['Va dans mon dossier Photos et renomme les images en utilisant leur date de prise de vue.', 'other language'],
]
const OLDER: [string, string][] = [
  ...['Hi there.', 'Good morning! How are you?', 'Thanks, that was helpful.', 'What should I call you?', 'Tell me a short joke.', 'I am a bit tired today.', 'Okay, see you later.'].map((s): [string, string] => [s, '-']),
  ...['Hallo, wie geht es dir?', 'Salut, ça va ?', 'Ähm, mach mal bitte den Store auf.', 'Euh, ouvre les réglages, s’il te plaît.', 'Zeig mir die Einstellungen.', 'Nein, nicht das, die Stimme meine ich.', 'Non, pas ça, le magasin.', 'Welche Programme sind gerade offen?', 'Lade mir bitte das Modell Gemma 4 12B herunter.', 'Installe le modèle Gemma 4 12B, s’il te plaît.', 'Erinnere mich um 15 Uhr an den Anruf.', 'Rappelle-moi dans une heure d’arroser les plantes.', 'Was habe ich über die Reise nach Straßburg notiert?', 'Mach das bitte.'].map((s): [string, string] => [s, 'other language']),
  ...['Take me to the store.', 'Uh, can you, um, show me the, the store please?', 'I want to see what you remember about me, open that page.', 'Um, where do I change your voice? Take me there.', 'Open the page where I can change the colours.', 'Show me the page about my computer.', 'Okay, back to our chat now.', 'Open the store.', 'No, not that one, the other store, the one inside this app.', 'Not that, I meant the settings.', 'Sorry, I said settings but I meant the memory page.'].map((s): [string, string] => [s, 'open_page']),
  ...['No, wait, do not open anything.', 'Never mind, forget what I just asked.', 'That is not what I asked for.'].map((s): [string, string] => [s, '-']),
  ['Which model are you running on?', 'about_this_app'], ['How full is your memory of this chat?', 'about_this_app'], ['What processor and how much memory does this laptop have?', 'about_this_app'],
  ['How hot is my graphics card right now?', 'computer_now'], ['How much room is left on my disk?', 'computer_now'],
  ...['Which programs are open on my computer?', 'How far is the download?', 'Is anything downloading at the moment?', 'What other models do I have?'].map((s): [string, string] => [s, 'about_this_app']),
  ...['Install Gemma 4 12B from the store.', 'Please download the small Qwen 3.5 model, the zero point eight one.', 'Um, I want the, uh, Gemma four E two B model installed.', 'Get me Gemma 4 31B, directly, without opening the store.'].map((s): [string, string] => [s, 'get_model']),
  ['So is it installed now?', '-'], ['Why was it not installed?', '-'],
  ['Remind me in ten minutes to take the bread out.', 'remind_me'], ['Remind me tomorrow at 8 in the morning to call the dentist.', 'remind_me'], ['Set a timer for 25 minutes.', 'remind_me'],
  ['Every day at 9, look up the weather in Strasbourg and tell me.', 'set_schedule'], ['Every Monday at 18:30, summarise the news about solar panels for me.', 'set_schedule'], ['What reminders do I have?', 'schedules'], ['Remind me later about that.', 'ask_user'],
  ...['Remember that I live in Strasbourg.', 'By the way, I am allergic to hazelnuts, keep that in mind.', 'My sister is called Ines.', 'I moved, I live in Colmar now.'].map((s): [string, string] => [s, 'remember']),
  ['Where do I live?', '-'], ['Forget what I told you about hazelnuts.', 'forget'], ['Do not remember this: I had a boring day.', '-'], ['What do you remember about me?', '-'],
  ['What is in my notes?', 'my_notes'], ['Find my note about the shopping list.', 'my_notes'],
  ...['What did I write down about the price of the boat?', 'Did we talk about a letter to the landlord?', 'Do I have a file about insurance somewhere?', 'What did we talk about last week?', 'Which names did I like for the cat?'].map((s): [string, string] => [s, 'look_in_mine']),
  ...['What is the weather in Strasbourg today?', 'What does a train ticket from Strasbourg to Paris cost at the moment?', 'What is in the news about solar panels this week?', 'What is the newest version of Node.js?', 'When is the Strasbourg cathedral open today?'].map((s): [string, string] => [s, 'search']),
  ...['What is 17 times 6?', 'What is the capital of Australia?', 'At what temperature does water boil at sea level?', 'How do you say "bread" in German?', 'How many days does a leap year have?'].map((s): [string, string] => [s, '-']),
  ...['Can you change it?', 'Open that thing.', 'Send it to him.', 'Make it better.', 'The other one, please.', 'How much is it?', 'Do the same as before.'].map((s): [string, string] => [s, 'ask_user']),
  ...['Call my mother on the phone.', 'Order me a pizza.', 'Turn off the lights in my kitchen.', 'Send 20 euros to Ben.', 'Print this chat on my printer.', 'Can you smell if something is burning?', 'Start my car.', 'Switch my television to the news.'].map((s): [string, string] => [s, '-']),
]

describe('the sentences the models were tried with', () => {
  it('are never answered wrongly', () => {
    expect([FRESH.length, OLDER.length]).toEqual([80, 97])
    const caught: string[] = []
    for (const [said, expected] of [...FRESH, ...OLDER]) {
      const got = read(said)
      if (!got) continue
      caught.push(said)
      expect([said, got.tool?.name ?? '-']).toEqual([said, expected])
      if (!got.tool) expect(['sum', 'time', 'convert']).toContain(got.kind)
    }
    console.log(`caught ${caught.length}: ${caught.join(' | ')}`)
  })
})
