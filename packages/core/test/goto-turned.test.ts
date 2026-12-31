import { describe, expect, it } from 'vitest'
import { placeIn, type AppPage } from '@app/shared'

// A wish said again after being misunderstood: what only turns something down, and "I asked you to", stand in front of it.
const OPENS: [string, AppPage][] = [
  ['No, not that one. Open the store.', 'store'], ['No. Open the settings.', 'settings'], ['Not that one. Open the models.', 'models'], ['Wrong page. Go to the settings.', 'settings'], ['That’s not what I meant. Open the store.', 'store'],
  ['That is not what I wanted. Show me the settings.', 'settings'], ['That’s the wrong one. Open the bots.', 'bots'], ['I don’t want that. Open the permissions.', 'permissions'], ['I didn’t mean that one. Take me to the store.', 'store'],
  ['I didn’t ask you to start the Microsoft Store. Open the built-in store.', 'store'], ['Um, no. Uh, open the store, please.', 'store'], ['No, sorry. Open the memory.', 'memory'], ['Nope. Open the voice settings.', 'voice'],
  ['I asked you to open the store.', 'store'], ['I told you to open the settings.', 'settings'], ['I said open the bots.', 'bots'], ['No, I asked you to open the store.', 'store'], ['Um, I asked you to go to the settings.', 'settings'],
  ['No, not that. I asked you to open the store.', 'store'], ['Uh no. Um, show me my models.', 'models'], ['No. Um, can you, uh, open the connectors?', 'services'],
  ['Nein, nicht das. Öffne den Store.', 'store'], ['Das meinte ich nicht. Zeig mir die Einstellungen.', 'settings'], ['Ich wollte das nicht. Öffne die Modelle.', 'models'], ['Nein. Mach den Laden auf.', 'store'], ['Das ist es nicht. Geh zu den Bots.', 'bots'],
  ['Falsche Seite. Öffne die Einstellungen.', 'settings'], ['Das habe ich nicht gemeint. Zeig mir das Gedächtnis.', 'memory'], ['Ähm, nein. Äh, öffne bitte den Store.', 'store'], ['Ich habe gesagt, öffne den Laden.', 'store'], ['Nein, ich habe gesagt, öffne die Einstellungen.', 'settings'], ['Nicht den. Öffne die Berechtigungen.', 'permissions'],
  ['Non, pas ça. Ouvre la boutique.', 'store'], ['Pas celui-là. Ouvre les réglages.', 'settings'], ['Ce n’est pas ça. Montre-moi les modèles.', 'models'], ['Je ne voulais pas ça. Ouvre la mémoire.', 'memory'], ['Euh, non. Euh, ouvre le magasin.', 'store'],
  ['Je t’ai demandé d’ouvrir la boutique.', 'store'], ['Je t’ai dit d’ouvrir les réglages.', 'settings'], ['Non, je t’ai demandé de montrer la boutique.', 'store'], ['Mauvaise page. Ouvre les autorisations.', 'permissions'], ['Je n’ai pas demandé ça. Va dans les paramètres.', 'settings'], ['C’est pas ça. Ouvre les connecteurs.', 'services'],
]
const STAYS = [
  // A second real request in front.
  'Buy me a model. Open the store.', 'Open the door. Open the store.', 'Tell me a joke. Open the settings.', 'Write a mail to Ben. Open the store.', 'No, tell me the weather. Open the store.', 'Delete that chat. Open the settings.',
  'I didn’t ask for that and I want a model. Open the store.', 'Nicht das Licht. Öffne den Store.', 'Rappelle-moi à midi. Ouvre la boutique.', 'Mach das Licht aus. Öffne den Store.', 'Call my mother. Open the phone settings.', 'What’s the weather? Open the store.', 'Open the store. Then buy a model.', 'No. Open the store and download Qwen.', 'No. Buy the model.',
  // Only sounds like a page.
  'No. Open the store’s website.', 'No, not that. Open the Microsoft Store.', 'Wrong one. Open the Play Store.', 'I asked you to open the door.', 'I said open the shop window.', 'I asked you to open Spotify.', 'No. Open Windows settings.', 'Not that. Open my computer.', 'I told you to open the file.',
  'Open the store room.', 'Open the settings file.', 'Nein, nicht das. Öffne die Tür.', 'Das meinte ich nicht. Öffne die Datei.', 'Ich habe gesagt, mach das Fenster auf.', 'Öffne die Ladentür.', 'Non, pas ça. Ouvre la porte.', 'Je t’ai demandé d’ouvrir la fenêtre.', 'Ouvre la boutique en ligne d’Amazon.',
  // A question about the store.
  'How do I open the store?', 'No. How do I open the store?', 'Did you open the store?', 'Why did you open the store?', 'Is the store open?', 'What is in the store?', 'No, not that. What is in the store?', 'Um, can you tell me about the store?',
  'Ist der Store offen?', 'Hast du den Laden aufgemacht?', 'Warum hast du den Store geöffnet?', 'Äh, wie öffne ich den Laden?', 'Was gibt es im Laden?', 'Est-ce que la boutique est ouverte ?', 'Euh, comment ouvrir la boutique ?', 'Qu’est-ce qu’il y a dans la boutique ?', 'Pourquoi as-tu ouvert le magasin ?',
  // Turned down, and nothing else wished for.
  'Don’t open the store.', 'I didn’t ask you to open the store.', 'I did not ask you to open the store!', 'No, not that one.', 'Um, uh, no, not that one.', 'That’s not what I meant.', 'Öffne den Store nicht.', 'N’ouvre pas la boutique.', 'I said don’t open the store.', 'I told you not to open the store.', 'No. I meant the settings.',
]

describe('a wish said again', () => {
  it('opens the page', () => {
    expect(OPENS.length).toBeGreaterThanOrEqual(40)
    for (const [said, page] of OPENS) expect([said, placeIn(said)]).toEqual([said, page])
  })
  it('is left to the model when unsure', () => {
    expect(STAYS.length).toBeGreaterThanOrEqual(60)
    for (const said of STAYS) expect([said, placeIn(said)]).toEqual([said, null])
  })
})
